import { test as base, expect, type Page } from "@playwright/test";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { randomUUID } from "node:crypto";

/** What the stand-in native side serves; see tauri.js. */
export interface Native {
  files?: Record<string, string>;
  bodies?: Record<string, string | number[]>;
  results?: Record<string, unknown>;
}

const tauri = readFileSync(new URL("./tauri.js", import.meta.url), "utf8");

/** Opens the app with `native` standing in for Tauri. */
export async function open(page: Page, native: Native = {}) {
  await page.addInitScript(`window.__HURLI__ = ${JSON.stringify({ files: {}, bodies: {}, results: {}, ...native })};\n${tauri}`);
  await page.goto("/");
}

/** The commands the app has sent so far, with their arguments. */
export const calls = (page: Page) => page.evaluate(() => (window as unknown as { __HURLI__: { calls: [string, Record<string, unknown>][] } }).__HURLI__.calls);

/** A run of one request whose single response is described by `response`; its body is read from `bodies`. */
export function run(url: string, response: { status?: number; headers?: Record<string, string>; body?: string; size: number; binary?: boolean; decoded?: { body: string; encoding: string; size: number; complete: boolean } }) {
  return {
    success: true, exitCode: 0, diagnostics: "", failure: null,
    entries: [{
      index: 1, line: 1, time: 5, asserts: [], captures: [],
      calls: [{
        request: { method: "GET", url },
        response: {
          status: response.status ?? 200, headers: Object.entries(response.headers ?? {}).map(([name, value]) => ({ name, value })),
          body: response.body ?? "store/a", size: response.size, binary: response.binary ?? false, decoded: response.decoded ?? null, undecoded: null,
        },
        timings: null,
      }],
    }],
  };
}

/** With UI_COVERAGE set, each test leaves Istanbul's counts in .nyc_output for `nyc report` (task test:ui:coverage). */
export const test = base.extend<{ coverage: void }>({
  coverage: [async ({ page }, use) => {
    await use();
    if (!process.env.UI_COVERAGE) return;
    const counts = await page.evaluate(() => (window as unknown as { __coverage__?: unknown }).__coverage__).catch(() => null);
    if (!counts) return;
    mkdirSync(".nyc_output", { recursive: true });
    writeFileSync(`.nyc_output/${randomUUID()}.json`, JSON.stringify(counts));
  }, { auto: true }],
});
export { expect };
