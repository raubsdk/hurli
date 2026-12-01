/**
 * Times what the samples exercise without the app: projection, highlighting, Visual and Raw keystrokes, and JSON
 * formatting, against the budgets in docs/Sprint Implementation Plan.md (S6.4). Run with Bun's test runner, which
 * stubs the Tauri modules:
 *
 *   bun examples/samples/generate.ts && bun test ./examples/samples/bench.ts
 *
 * Medians of several runs after a warm-up. Bun's JavaScriptCore is the engine Tauri's WKWebView uses on macOS, but
 * not the same process: treat these as the parser's and editor model's share of a keystroke, not a frame time.
 */
import { mock, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { HurlParser } from "../../src/app/Editor/HurlParser";
import { JsonRenderer } from "../../src/app/Execution/renderers";
import { json, MB } from "./payloads";

mock.module("@tauri-apps/api/core", () => ({ invoke: async () => {} }));
mock.module("@tauri-apps/plugin-fs", () => ({ readFile: async () => new Uint8Array() }));
const { DocumentController } = await import("../../src/app/Editor/DocumentController");

const sample = (name: string) => readFileSync(join(import.meta.dir, "requests", `${name}.hurl`), "utf8");
const parser = new HurlParser();

/** Milliseconds `work` takes. */
async function measure(work: () => unknown): Promise<number> {
  const start = performance.now();
  await work();
  return performance.now() - start;
}

/** The median of `runs` timings after a warm-up; `run` does any setup and returns its own measurement. */
async function timed(runs: number, run: () => Promise<number>): Promise<number> {
  await run();
  const times: number[] = [];
  for (let i = 0; i < runs; i++) times.push(await run());
  return times.sort((a, b) => a - b)[Math.floor(times.length / 2)];
}

const median = (runs: number, work: () => unknown) => timed(runs, () => measure(work));

const rows: string[][] = [];
const record = (what: string, ms: number, budget?: number) => rows.push([what, `${ms.toFixed(1)} ms`, budget === undefined ? "" : `${budget} ms`, budget === undefined ? "" : ms <= budget ? "ok" : "OVER"]);

/** One Visual keystroke as the card sees it: the edit (DocumentController.applyVisual projects before and after) and
 *  the card's own projection of the result (VisualRequestEditor). Types into a header value of request `entry`. */
async function visualKeystrokes(source: string, entry: number): Promise<number> {
  const document = new DocumentController("/c/a.hurl", "a.hurl", source, parser);
  const [projected] = [(await parser.project(source))!];
  const row = projected[entry].headers.findIndex((header) => header.enabled);
  let value = projected[entry].headers[row].value.text;
  return median(7, async () => {
    value += "x";
    await document.applyVisual({ kind: "cell", entry, list: "headers", row, part: "value", value });
    await parser.project(document.snapshot());
  });
}

test("performance samples", async () => {
  // First open: the previous parse was another file, so this one parses in full. After an edit: one more character.
  for (const name of ["small", "medium", "large"]) {
    const text = sample(name);
    let edits = 0;
    record(`Projection, first open, ${name}`, await timed(7, async () => { await parser.project("GET http://one\n"); await parser.project("GET http://two\n"); return measure(() => parser.project(text)); }));
    record(`Projection after an edit, ${name}`, await median(7, () => parser.project(`${text}#${++edits}\n`)));
  }
  for (const name of ["small", "medium", "large"]) record(`Highlight whole file, first open, ${name}`, await timed(5, async () => { await parser.highlight("GET http://other\n"); return measure(() => parser.highlight(sample(name))); }));

  const large = sample("large");
  const count = (await parser.project(large))!.length;
  record("Visual keystroke, large, first request", await visualKeystrokes(large, 0), 50);
  record("Visual keystroke, large, last request", await visualKeystrokes(large, count - 1), 50);
  record("Visual keystroke, medium, last request", await visualKeystrokes(sample("medium"), 49), 50);

  // A Raw keystroke: the document update, then highlighting's incremental re-parse and the captures for CodeMirror's
  // viewport (HurlHighlighting), taken as 8 KB (about 300 lines) around the edit in the middle of the file.
  for (const [name, budget] of [["large", 16], ["huge", 50]] as const) {
    const document = new DocumentController("/c/a.hurl", "a.hurl", sample(name), parser);
    const at = Math.floor(document.snapshot().length / 2);
    record(`Raw keystroke, ${name}`, await median(7, async () => {
      document.edit({ changes: { from: at, insert: "#" } });
      await parser.highlight(document.snapshot(), { from: at - 4096, to: at + 4096 });
    }), budget);
  }

  const body = json(5 * MB);
  record("Pretty JSON, 5 MB", await median(3, () => new JsonRenderer().pretty(body)));

  const width = Math.max(...rows.map((row) => row[0].length));
  console.log(`\n${"What".padEnd(width)}  Median      Budget   \n${rows.map(([what, ms, budget, verdict]) => `${what.padEnd(width)}  ${ms.padStart(10)}  ${budget.padStart(7)}  ${verdict}`).join("\n")}`);
}, 600_000);
