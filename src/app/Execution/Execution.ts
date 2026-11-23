import { Signal } from "@artisansdk/architect";
import { invoke } from "@tauri-apps/api/core";
import { DocumentController } from "../Editor/DocumentController";

export interface HurlResponse {
  status: number;
  headers: { name: string; value: string }[];
  preview: string | null;
  formatted: string | null;
  size: number;
  truncated: boolean;
  binary: boolean;
}

export interface RunResult {
  success: boolean;
  exitCode: number | null;
  diagnostics: string;
  entries: {
    index: number;
    line: number;
    time: number;
    calls: { request: { method: string; url: string }; response: HurlResponse }[];
    asserts: { success: boolean; message: string | null; line: number }[];
  }[];
}

export interface ExecutionState {
  active: { id: string; path: string } | null;
  results: Record<string, { version: number; result: RunResult | null; error: string | null }>;
}

export class Execution {
  public readonly state = new Signal<ExecutionState>({ active: null, results: {} });

  public async send(document: DocumentController): Promise<void> {
    if (document.moving || this.state.get().active) return;
    const id = crypto.randomUUID();
    const version = document.changes.get().version;
    const source = document.snapshot();
    this.state.update((state) => ({ ...state, active: { id, path: document.path }, results: {
      ...state.results, [document.path]: { version, result: null, error: null },
    } }));
    try {
      const result = await invoke<RunResult>("run_hurl", { id, path: document.path, source });
      this.finish(id, document.path, version, result, null);
    } catch (error) {
      this.finish(id, document.path, version, null, error instanceof Error ? error.message : String(error));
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

  public stop(): void {
    void this.cancel();
  }

  protected finish(id: string, path: string, version: number, result: RunResult | null, error: string | null): void {
    if (this.state.get().active?.id !== id) return;
    this.state.update((state) => ({ active: null, results: { ...state.results, [path]: { version, result, error } } }));
  }
}
