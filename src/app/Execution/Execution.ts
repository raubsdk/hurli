import { Signal } from "@artisansdk/architect";
import { invoke } from "@tauri-apps/api/core";
import { DocumentController } from "../Editor/DocumentController";

export interface HurlResponse {
  status: number;
  headers: { name: string; value: string }[];
  /** The body file inside the run's kept report folder; read it with `read_body`. */
  body: string | null;
  size: number;
  /** The start of the body isn't UTF-8 text. */
  binary: boolean;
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

export type FailureKind = "syntax" | "assertion" | "timeout" | "tls" | "connection" | "dns" | "runtime" | "engine";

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

export interface ExecutionState {
  /** The run in progress; `toEntry` (1-based) when it stops at that request ("Run to here"). */
  active: { id: string; path: string; toEntry: number | null } | null;
  /** A request card's "View response": the response pane shows that entry (1-based). `seq` repeats a request. */
  focus: { path: string; entry: number; seq: number } | null;
  /** The latest run of each open file. `id` names the run's kept bodies in Rust. */
  results: Record<string, { id: string; version: number; result: RunResult | null; error: string | null; stop: StopKind | null }>;
}

export class Execution {
  public readonly state = new Signal<ExecutionState>({ active: null, focus: null, results: {} });

  /** `environment` gives the chosen environment at send time (see Environments.current). */
  public constructor(protected readonly environment: () => { root: string; environment: string } | null = () => null) {}

  /** Shows `entry` (1-based) of the file's last run in the response pane. */
  public showEntry(path: string, entry: number): void {
    this.state.update((state) => ({ ...state, focus: { path, entry, seq: (state.focus?.seq ?? 0) + 1 } }));
  }

  /** Runs the file, or with `toEntry` (1-based) only its requests up to that one ("Run to here"). */
  public async send(document: DocumentController, toEntry?: number): Promise<void> {
    if (document.moving || document.kind !== "hurl" || this.state.get().active) return;
    const id = crypto.randomUUID();
    const version = document.changes.get().version;
    const source = document.snapshot();
    this.release(this.state.get().results[document.path]?.id);
    this.state.update((state) => ({ ...state, active: { id, path: document.path, toEntry: toEntry ?? null }, results: {
      ...state.results, [document.path]: { id, version, result: null, error: null, stop: null },
    } }));
    try {
      // An untitled request has no file: it runs in its collection root, or a scratch folder without one.
      const environment = this.environment() ?? { root: null, environment: null };
      const result = await invoke<RunResult>("run_hurl", document.untitled
        ? { id, path: null, directory: document.directory, source, ...environment, toEntry: toEntry ?? null }
        : { id, path: document.path, directory: null, source, ...environment, toEntry: toEntry ?? null });
      this.finish(id, version, result, null);
    } catch (error) {
      this.finish(id, version, null, error instanceof Error ? error.message : String(error));
    }
  }

  public async cancel(): Promise<void> {
    const active = this.state.get().active;
    if (!active) return;
    try {
      await invoke("cancel_run", { id: active.id });
    } catch {
      this.state.update((state) => state.active?.id !== active.id ? state : ({ ...state, results: {
        ...state.results, [active.path]: { ...state.results[active.path], error: "Could not cancel the request. The run will stop at its time limit." },
      } }));
    }
  }

  /** Moves a file's result to its new path: a rename, a move, or an untitled request's first save. */
  public move(from: string, to: string): void {
    this.state.update((state) => {
      const record = state.results[from];
      if (from === to || (!record && state.active?.path !== from)) return state;
      const results = { ...state.results };
      if (record) {
        delete results[from];
        results[to] = record;
      }
      return { ...state, active: state.active?.path === from ? { ...state.active, path: to } : state.active, results };
    });
  }

  /** Drops results, and their kept bodies, for files that are no longer open. */
  public keepOnly(paths: string[]): void {
    const { active, results } = this.state.get();
    const stale = Object.keys(results).filter((path) => !paths.includes(path) && path !== active?.path);
    if (!stale.length) return;
    stale.forEach((path) => this.release(results[path].id));
    this.state.update((state) => ({ ...state, results: Object.fromEntries(Object.entries(state.results).filter(([path]) => !stale.includes(path))) }));
  }

  public stop(): void {
    void this.cancel();
  }

  protected release(id: string | undefined): void {
    if (id) void invoke("release_run", { run: id }).catch(() => { /* the folder is deleted at exit anyway */ });
  }

  protected finish(id: string, version: number, result: RunResult | null, error: string | null): void {
    const active = this.state.get().active;
    if (active?.id !== id) return;
    const path = active.path; // follows the document if it was saved or renamed mid-run
    // "CANCELLED: Run cancelled." → kind and sentence. Other errors (authorization, report reading) have no prefix.
    const prefix = error ? /^(CANCELLED|LIMIT|LAUNCH): ([\s\S]*)$/.exec(error) : null;
    const stop = prefix ? prefix[1].toLowerCase() as StopKind : null;
    this.state.update((state) => ({ ...state, active: null, results: { ...state.results, [path]: { id, version, result, error: prefix ? prefix[2] : error, stop } } }));
  }
}
