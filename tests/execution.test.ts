import { expect, mock, test } from "bun:test";

// run_hurl resolves when the test says so; cancel_run rejects that run as Rust would.
const pending = new Map<string, { resolve: (value: unknown) => void; reject: (error: unknown) => void }>();
const calls: { command: string; args: any }[] = [];
mock.module("@tauri-apps/api/core", () => ({
  invoke: (command: string, args: any) => {
    calls.push({ command, args });
    if (command === "run_hurl") return new Promise((resolve, reject) => pending.set(args.id, { resolve, reject }));
    if (command === "cancel_run") pending.get(args.id)?.reject(new Error("CANCELLED: Run cancelled."));
    return Promise.resolve();
  },
}));
mock.module("@tauri-apps/plugin-fs", () => ({ readFile: async () => new Uint8Array() }));
const { Execution } = await import("../src/app/Execution/Execution");
const { DocumentController } = await import("../src/app/Editor/DocumentController");

const file = (path: string) => new DocumentController(path, path.split("/").pop()!, "GET http://a\n");
const passed = { success: true, exitCode: 0, diagnostics: "", failure: null, entries: [] };
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

test("S6.6: files run at once, each with its own state, cancel and result", async () => {
  const execution = new Execution();
  const [a, b] = [file("/c/a.hurl"), file("/c/b.hurl")];
  const first = execution.send(a);
  const second = execution.send(b, { from: 2, to: 2 });
  expect(execution.state.get().running).toEqual({ "/c/a.hurl": { id: expect.any(String), entries: null }, "/c/b.hurl": { id: expect.any(String), entries: { from: 2, to: 2 } } });
  const { id: aId } = execution.state.get().running["/c/a.hurl"];
  const { id: bId } = execution.state.get().running["/c/b.hurl"];

  // Send on a running file does nothing: no second run, no restart.
  await execution.send(a);
  expect(calls.filter((call) => call.command === "run_hurl")).toHaveLength(2);

  // Cancelling one leaves the other running.
  await execution.cancel("/c/a.hurl");
  await first;
  expect(calls.at(-1)).toEqual({ command: "cancel_run", args: { id: aId } });
  expect(Object.keys(execution.state.get().running)).toEqual(["/c/b.hurl"]);
  expect(execution.state.get().results["/c/a.hurl"]).toMatchObject({ id: aId, stop: "cancelled", result: null });

  // A rename mid-run carries the run along; its result lands on the new path.
  execution.move("/c/b.hurl", "/c/renamed.hurl");
  expect(execution.state.get().running["/c/renamed.hurl"]).toMatchObject({ id: bId });
  pending.get(bId)!.resolve(passed);
  await second;
  await settle();
  expect(execution.state.get().running).toEqual({});
  expect(execution.state.get().results["/c/renamed.hurl"]).toMatchObject({ id: bId, entries: { from: 2, to: 2 }, result: passed, error: null });
  expect(calls.find((call) => call.command === "run_hurl" && call.args.id === bId)!.args).toMatchObject({ fromEntry: 2, toEntry: 2 });
  expect(execution.state.get().results["/c/a.hurl"]).toMatchObject({ stop: "cancelled" });
});

test("stop cancels every run; closing a tab never drops a running file's state", async () => {
  const execution = new Execution();
  calls.length = 0;
  const runs = [execution.send(file("/c/x.hurl")), execution.send(file("/c/y.hurl"))];
  execution.keepOnly([]);
  expect(Object.keys(execution.state.get().running).sort()).toEqual(["/c/x.hurl", "/c/y.hurl"]);
  expect(Object.keys(execution.state.get().results).sort()).toEqual(["/c/x.hurl", "/c/y.hurl"]);
  execution.stop();
  await Promise.all(runs);
  expect(calls.filter((call) => call.command === "cancel_run")).toHaveLength(2);
  expect(execution.state.get().running).toEqual({});
});

test("S6.3: an undefined variable is named in the run's outcome", async () => {
  const { describe: outcome } = await import("../src/app/Execution/Outcome");
  const result = { success: false, exitCode: 3, diagnostics: "error: Undefined variable\n  --> -:1:26\n   |\n 1 | GET http://a/{{token}}\n   |               ^^^^^ you must set the variable token\n", failure: { kind: "variable" as const, line: 1 }, entries: [] };
  expect(outcome({ id: "r", version: 1, entries: null, result, error: null, stop: null })).toMatchObject({
    title: "Missing variable",
    detail: "{{token}} has no value at line 1. Choose an environment that sets it, or capture it in an earlier request.",
  });
});
