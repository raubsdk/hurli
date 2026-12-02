import { expect, test } from "bun:test";
import { runsByEntry } from "../src/app/Editor/Visual/runs";
import type { RunResult } from "../src/app/Execution/Execution";

const call = (status: number) => ({ request: { method: "GET", url: "http://a" }, response: { status, headers: [], body: null, size: 0, binary: false, decoded: null, undecoded: null }, timings: null });

// Shaped like Hurl 8.1's report for a flow whose second request's capture matched nothing (checked against a local server).
test("each card gets its own run: captures, the failure Hurl reported by line, and nothing for requests not reached", () => {
  const result: RunResult = {
    success: false, exitCode: 3, failure: { kind: "runtime", line: 9 },
    diagnostics: "error: Invalid JSON\n  --> -:9:7\n",
    entries: [
      { index: 1, line: 1, time: 5, calls: [call(200)], asserts: [{ success: true, message: null, line: 2 }], captures: [{ name: "csrf", value: "abc123" }] },
      { index: 2, line: 6, time: 2, calls: [call(200)], asserts: [{ success: true, message: null, line: 7 }], captures: [] },
    ],
  };
  const runs = runsByEntry(result, false);
  expect(runs.get(0)).toEqual({ status: 200, time: 5, captures: [{ name: "csrf", value: "abc123" }], failed: [], asserts: new Map([[2, { success: true, message: null, line: 2 }]]), error: null, ok: true, stale: false });
  expect(runs.get(1)).toMatchObject({ ok: false, error: "Invalid JSON" });
  expect(runs.has(2)).toBe(false);
  const asserting: RunResult = { ...result, failure: { kind: "assertion", line: 7 }, entries: [{ ...result.entries[1], index: 1, line: 6, asserts: [{ success: false, message: "status 500", line: 7 }] }] };
  expect(runsByEntry(asserting, true).get(0)).toMatchObject({ ok: false, failed: ["status 500"], error: null, stale: true });
  // Each assertion row finds its own result by source line.
  expect(runsByEntry(asserting, true).get(0)?.asserts.get(7)).toMatchObject({ success: false, message: "status 500" });
});
