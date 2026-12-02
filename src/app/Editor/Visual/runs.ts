import type { RunResult } from "../../Execution/Execution";

/** What this request did in the file's last run (see runsByEntry). */
export interface EntryRun {
  /** The last call's status (after redirects), or null when no response came back. */
  status: number | null;
  time: number;
  captures: { name: string; value: string }[];
  /** Failed assertion messages. */
  failed: string[];
  /** Each assertion's result by its 1-based source line, as the file was when it ran (the status's is its HTTP line). */
  asserts: Map<number, { success: boolean; message: string | null }>;
  /** The run's error, when it stopped at this request for another reason (e.g. a capture that matched nothing). */
  error: string | null;
  ok: boolean;
  /** The file changed since that run. */
  stale: boolean;
}

/**
 * What the last run did at each request (by position: report entry N is card N), for the cards' flow view. A failure
 * Hurl reports by line (a capture that matched nothing, a refused connection) belongs to the last request starting
 * at or above that line, as the file was when it ran.
 */
export function runsByEntry(result: RunResult, stale: boolean): Map<number, EntryRun> {
  const runs = new Map<number, EntryRun>();
  const failureLine = result.failure?.line ?? null;
  const failing = failureLine === null ? null : [...result.entries].reverse().find((entry) => entry.line <= failureLine)?.index ?? null;
  const error = result.diagnostics.split("\n").find((line) => line.startsWith("error:"))?.replace(/^error:\s*/, "") ?? null;
  for (const entry of result.entries) {
    const last = entry.calls[entry.calls.length - 1];
    const failed = entry.asserts.filter((assertion) => !assertion.success).map((assertion) => assertion.message ?? `Line ${assertion.line} failed`);
    const owns = failing === entry.index;
    runs.set(entry.index - 1, {
      status: last?.response.status ?? null, time: entry.time, captures: entry.captures ?? [], failed,
      asserts: new Map(entry.asserts.map((assertion) => [assertion.line, assertion])),
      error: owns && !failed.length ? error : null, ok: !failed.length && !owns, stale,
    });
  }
  return runs;
}
