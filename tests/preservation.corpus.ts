/**
 * S7.3 source-preservation gate, over Hurl 8.1.0's own integration test files (`task test:corpus` fetches them
 * into .cache/hurl and runs this). Every file must project; for every request the Visual editor can edit:
 *
 * - turning each header and assertion off and on again gives back the file byte for byte;
 * - changing a header's value and changing it back does too;
 * - adding a header inserts exactly that line and nothing else, and the result still passes hurlfmt when the original
 *   did.
 *
 * Opt-in (not a *.test.ts): `bun test ./tests/preservation.corpus.ts`.
 */
import { expect, mock, test } from "bun:test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { HurlParser } from "../src/app/Editor/HurlParser";
import type { Intent } from "../src/app/Editor/patches";

mock.module("@tauri-apps/api/core", () => ({ invoke: async () => {} }));
mock.module("@tauri-apps/plugin-fs", () => ({ readFile: async () => new Uint8Array() }));
const { DocumentController } = await import("../src/app/Editor/DocumentController");

const root = join(import.meta.dir, "../.cache/hurl/integration/hurl");
const hurlfmt = join(import.meta.dir, "../src-tauri/binaries", `hurlfmt-${process.arch === "arm64" ? "aarch64" : "x86_64"}-apple-darwin`);
const parser = new HurlParser();

function files(directory: string): string[] {
  return readdirSync(directory).flatMap((name) => {
    const path = join(directory, name);
    return statSync(path).isDirectory() ? files(path) : name.endsWith(".hurl") ? [path] : [];
  });
}

const valid = (source: string) => Bun.spawnSync([hurlfmt, "--no-color", "--out", "json"], { stdin: new TextEncoder().encode(source) }).exitCode === 0;

async function edit(source: string, intent: Intent): Promise<string | null> {
  const document = new DocumentController("/c/corpus.hurl", "corpus.hurl", source, parser);
  return (await document.applyVisual(intent)) === "applied" ? document.snapshot() : null;
}

/** `after` is `before` with only `inserted` added somewhere (a line break may come with it at the end of a file). */
function onlyInserted(before: string, after: string, inserted: RegExp): boolean {
  let start = 0;
  while (start < before.length && before[start] === after[start]) start++;
  let end = 0;
  while (end < before.length - start && before[before.length - 1 - end] === after[after.length - 1 - end]) end++;
  return start + end === before.length && inserted.test(after.slice(start, after.length - end));
}

test("source preservation over Hurl's integration corpus", async () => {
  const paths = files(root).sort();
  expect(paths.length).toBeGreaterThan(200);
  const failures: string[] = [];
  const reasons = new Map<string, number>();
  let requests = 0;
  let editable = 0;
  let checks = 0;
  for (const path of paths) {
    const name = relative(root, path);
    let source: string;
    try {
      source = new TextDecoder("utf-8", { fatal: true }).decode(readFileSync(path));
    } catch {
      continue; // not UTF-8: Hurli refuses to open it
    }
    const entries = await parser.project(source);
    if (!entries) continue; // over the Visual cap
    const wasValid = valid(source);
    for (const entry of entries) {
      requests++;
      if (!entry.editable) {
        reasons.set(entry.reason ?? "?", (reasons.get(entry.reason ?? "?") ?? 0) + 1);
        continue;
      }
      editable++;
      const at = `${name} request ${entry.index + 1}`;
      const restores = async (label: string, steps: Intent[]) => {
        checks++;
        let text: string | null = source;
        for (const step of steps) {
          text = await edit(text, step);
          if (text === null) return failures.push(`${at}: ${label} was refused`);
        }
        if (text !== source) failures.push(`${at}: ${label} didn't give back the original`);
      };
      for (const [row, header] of entry.headers.entries()) {
        await restores(`header ${row + 1} off and on`, [{ kind: "toggle", entry: entry.index, list: "headers", row }, { kind: "toggle", entry: entry.index, list: "headers", row }]);
        if (header.enabled && header.value.text) {
          await restores(`header ${row + 1} value changed and back`, [
            { kind: "cell", entry: entry.index, list: "headers", row, part: "value", value: "corpus" },
            { kind: "cell", entry: entry.index, list: "headers", row, part: "value", value: header.value.text },
          ]);
        }
      }
      for (const [row, assertion] of entry.asserts.entries()) {
        if (assertion.enabled && !assertion.text.includes("\n")) await restores(`assertion ${row + 1} off and on`, [{ kind: "toggle", entry: entry.index, list: "asserts", row }, { kind: "toggle", entry: entry.index, list: "asserts", row }]);
      }
      checks++;
      const added = await edit(source, { kind: "add", entry: entry.index, list: "headers", key: "X-Corpus", value: "1" });
      if (added === null) failures.push(`${at}: adding a header was refused`);
      else if (!onlyInserted(source, added, /^\r?\n?X-Corpus: 1\r?\n?$/)) failures.push(`${at}: adding a header changed more than its line`);
      else if (wasValid && !valid(added)) failures.push(`${at}: adding a header made hurlfmt reject the file`);
    }
  }
  console.log(`\n${paths.length} files, ${requests} requests (${editable} editable), ${checks} edit checks, ${failures.length} failures`);
  console.log(`Read-only requests by reason:\n${[...reasons].map(([reason, count]) => `  ${count}  ${reason}`).join("\n") || "  none"}`);
  if (failures.length) console.log(`Failures:\n${failures.map((failure) => `  ${failure}`).join("\n")}`);
  expect(failures).toEqual([]);
}, 600_000);
