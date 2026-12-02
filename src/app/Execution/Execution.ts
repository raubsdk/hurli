import { Signal } from "@artisansdk/architect";
import { invoke } from "@tauri-apps/api/core";
import { DocumentController } from "../Editor/DocumentController";
import { startTiming } from "../Workbench/timing";

export interface HurlResponse {
  status: number;
  headers: { name: string; value: string }[];
  /** The body file inside the run's kept report folder; read it with `read_body`. */
  body: string | null;
  size: number;
  /** The start of the body isn't UTF-8 text (after decoding, when it was decoded). */
  binary: boolean;
  /** The body with its Content-Encoding undone, cut at the viewer limit (`complete` false when there was more). */
  decoded: { body: string; encoding: string; size: number; complete: boolean } | null;
  /** Why the Content-Encoding couldn't be undone. */
  undecoded: string | null;
}

/** libcurl's phase marks for one call: cumulative microseconds from its start. `appConnect` is 0 without TLS. */
export interface Timings {
  nameLookup: number;
  connect: number;
  appConnect: number;
  preTransfer: number;
  startTransfer: number;
  total: number;
}

export type FailureKind = "syntax" | "assertion" | "timeout" | "tls" | "connection" | "dns" | "variable" | "file" | "runtime" | "engine";

export interface RunResult {
  success: boolean;
  exitCode: number | null;
  diagnostics: string;
  /** Why the run failed, classified in Rust; null when it passed. */
  failure: { kind: FailureKind; line: number | null } | null;
  entries: {
    index: number;
    line: number;
    time: number;
    calls: { request: { method: string; url: string }; response: HurlResponse; timings: Timings | null }[];
    asserts: { success: boolean; message: string | null; line: number }[];
    /** Values captured for the requests after this one; `redact` captures read `***`. */
    captures: { name: string; value: string }[];
  }[];
}

/** Ways a run ends before Hurl reports, named by Rust's error prefix. */
export type StopKind = "cancelled" | "limit" | "launch";

/** A run's requests, 1-based and inclusive. */
export interface Entries { from: number; to: number }

export interface ExecutionState {
  /** Runs in progress, by file path (a file has at most one); `entries` (1-based, inclusive) when only those requests
   *  run: 1 to N for "Run to here", N to N for "Run only this request". Different files run at once. */
  running: Record<string, { id: string; entries: Entries | null }>;
  /** A request card's "View response": the response pane shows that entry (1-based). `seq` repeats a request. */
  focus: { path: string; entry: number; seq: number } | null;
  /** The latest run of each open file. `id` names the run's kept bodies in Rust. */
  results: Record<string, { id: string; version: number; entries: Entries | null; result: RunResult | null; error: string | null; stop: StopKind | null }>;
}

export class Execution {
  public readonly state = new Signal<ExecutionState>({ running: {}, focus: null, results: {} });

  /** `environment` gives the chosen environment at send time (see Environments.current). */
  public constructor(protected readonly environment: () => { root: string; environment: string } | null = () => null) {}

  /** Shows `entry` (1-based) of the file's last run in the response pane. */
  public showEntry(path: string, entry: number): void {
    this.state.update((state) => ({ ...state, focus: { path, entry, seq: (state.focus?.seq ?? 0) + 1 } }));
  }

  /** Runs the file, or only `entries` of it ("Run to here", "Run only this request"). A file already running is left
   *  alone: Send doesn't queue or restart it. */
  public async send(document: DocumentController, entries: Entries | null = null): Promise<void> {
    if (document.moving || document.kind !== "hurl" || this.state.get().running[document.path]) return;
    const id = crypto.randomUUID();
    const version = document.changes.get().version;
    const source = document.snapshot();
    this.release(this.state.get().results[document.path]?.id);
    this.state.update((state) => ({ ...state, running: { ...state.running, [document.path]: { id, entries } }, results: {
      ...state.results, [document.path]: { id, version, entries, result: null, error: null, stop: null },
    } }));
    try {
      // An untitled request has no file: it runs in its collection root, or a scratch folder without one.
      const environment = this.environment() ?? { root: null, environment: null };
      const result = await invoke<RunResult>("run_hurl", document.untitled
        ? { id, path: null, directory: document.directory, source, ...environment, toEntry: entries?.to ?? null, fromEntry: entries?.from ?? null }
        : { id, path: document.path, directory: null, source, ...environment, toEntry: entries?.to ?? null, fromEntry: entries?.from ?? null });
      this.finish(id, version, result, null);
    } catch (error) {
      this.finish(id, version, null, error instanceof Error ? error.message : String(error));
    }
  }

  /** Cancels the file's run; other files' runs go on. */
  public async cancel(path: string): Promise<void> {
    const run = this.state.get().running[path];
    if (!run) return;
    try {
      await invoke("cancel_run", { id: run.id });
    } catch {
      this.state.update((state) => {
        const now = this.pathOf(state, run.id);
        return now === null ? state : { ...state, results: { ...state.results, [now]: { ...state.results[now], error: "Could not cancel the request. The run will stop at its time limit." } } };
      });
    }
  }

  /** Moves a file's result to its new path: a rename, a move, or an untitled request's first save. */
  public move(from: string, to: string): void {
    this.state.update((state) => {
      const record = state.results[from];
      const run = state.running[from];
      if (from === to || (!record && !run)) return state;
      const results = { ...state.results };
      const running = { ...state.running };
      if (record) {
        delete results[from];
        results[to] = record;
      }
      if (run) {
        delete running[from];
        running[to] = run;
      }
      return { ...state, running, results };
    });
  }

  /** Drops results, and their kept bodies, for files that are no longer open. */
  public keepOnly(paths: string[]): void {
    const { running, results } = this.state.get();
    const stale = Object.keys(results).filter((path) => !paths.includes(path) && !running[path]);
    if (!stale.length) return;
    stale.forEach((path) => this.release(results[path].id));
    this.state.update((state) => ({ ...state, results: Object.fromEntries(Object.entries(state.results).filter(([path]) => !stale.includes(path))) }));
  }

  public stop(): void {
    Object.keys(this.state.get().running).forEach((path) => void this.cancel(path));
  }

  protected release(id: string | undefined): void {
    if (id) void invoke("release_run", { run: id }).catch(() => { /* the folder is deleted at exit anyway */ });
  }

  /** The path a run belongs to now (it follows its document through a first save or rename), or null when done. */
  protected pathOf(state: ExecutionState, id: string): string | null {
    return Object.entries(state.running).find(([, run]) => run.id === id)?.[0] ?? null;
  }

  protected finish(id: string, version: number, result: RunResult | null, error: string | null): void {
    const path = this.pathOf(this.state.get(), id);
    if (path === null) return;
    // "CANCELLED: Run cancelled." → kind and sentence. Other errors (authorization, report reading) have no prefix.
    const prefix = error ? /^(CANCELLED|LIMIT|LAUNCH): ([\s\S]*)$/.exec(error) : null;
    const stop = prefix ? prefix[1].toLowerCase() as StopKind : null;
    if (result) startTiming("Response shown");
    this.state.update((state) => {
      const running = { ...state.running };
      const entries = running[path]?.entries ?? null;
      delete running[path];
      return { ...state, running, results: { ...state.results, [path]: { id, version, entries, result, error: prefix ? prefix[2] : error, stop } } };
    });
  }
}
