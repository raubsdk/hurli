import { describe, expect, test, mock } from "bun:test";
import { undo, redo } from "@codemirror/commands";
import { HurlParser } from "../src/app/Editor/HurlParser";

const parser = new HurlParser();

let write: (args: any) => Promise<void> = async () => {};
mock.module("@tauri-apps/api/core", () => ({ invoke: (_command: string, args: any) => write(args) }));
mock.module("@tauri-apps/plugin-fs", () => ({ readFile: async () => new Uint8Array() }));
const { DocumentController } = await import("../src/app/Editor/DocumentController");

const sources: Record<string, string> = {
  success: "GET http://localhost/hello\nHTTP 200\n",
  "unicode-crlf": "# café 🚀\r\nGET http://localhost/ünï?q=é\r\nHTTP 200\r\n",
  "mixed-endings": "# mixed\r\nGET http://localhost/mixed\nHTTP 200\r\n",
  bom: "\uFEFFGET http://localhost/bom\nHTTP 200\n",
  malformed: "GET\nHTTP twohundred\n[Asserts\n",
  "multiple-entries": "GET http://localhost/a\nHTTP 200\n\nGET http://localhost/b\nHTTP 204\n",
};

describe("source preservation with the shipped grammar", () => {
  for (const [name, source] of Object.entries(sources)) {
    test(name, async () => {
      const bytes = Buffer.from(source);
      const document = new DocumentController(name, name, source);
      expect(Buffer.from(document.snapshot())).toEqual(bytes);
      const method = await parser.projectMethod(document.state.doc.toString());
      if (["malformed", "multiple-entries"].includes(name)) {
        expect(method).toBeNull();
        document.edit({ changes: { from: document.state.doc.length, insert: "\n# still editable" } });
        expect(document.snapshot()).toContain("still editable");
        return;
      }
      expect(method).not.toBeNull();
      if (!method) throw new Error("Missing method");
      document.edit({ changes: { from: method.from, to: method.to, insert: "HEAD" }, userEvent: "input.method" });
      expect(document.snapshot()).toBe(source.replace("GET", "HEAD"));
      const target = { get state() { return document.state; }, dispatch: (transaction: any) => document.edit(transaction) };
      expect(undo(target)).toBe(true);
      expect(Buffer.from(document.snapshot())).toEqual(bytes);
      expect(document.changes.get().dirty).toBe(false);
      expect(redo(target)).toBe(true);
      expect(document.snapshot()).toBe(source.replace("GET", "HEAD"));
    });
  }
});

test("save acknowledges only the submitted version and keeps undo", async () => {
  const document = new DocumentController("request.hurl", "request.hurl", "GET http://localhost\n");
  document.edit({ changes: { from: 0, to: 3, insert: "HEAD" } });
  let complete!: () => void;
  let payload: any;
  write = (args) => { payload = args; return new Promise((resolve) => { complete = resolve; }); };
  const pending = document.save();
  expect(payload.source).toBe("HEAD http://localhost\n");
  expect(payload.expectedSource).toBe("GET http://localhost\n");
  document.edit({ changes: { from: document.state.doc.length, insert: "# later\n" } });
  complete();
  await pending;
  expect(document.changes.get().dirty).toBe(true);
  write = async (args) => { expect(args.expectedSource).toBe(payload.source); };
  await document.save();
  expect(document.changes.get().dirty).toBe(false);
  expect(undo({ state: document.state, dispatch: (transaction: any) => document.edit(transaction) })).toBe(true);
  expect(document.changes.get().dirty).toBe(true);
});

test("save failures retain the buffer and dirty state", async () => {
  const document = new DocumentController("request.hurl", "request.hurl", "GET http://localhost\n");
  document.edit({ changes: { from: 0, to: 3, insert: "HEAD" } });
  write = async () => { throw new Error("The file changed on disk."); };
  await document.save();
  expect(document.persistence.get()).toEqual({ saving: false, error: "The file changed on disk." });
  expect(document.changes.get().dirty).toBe(true);
  expect(document.snapshot()).toStartWith("HEAD");
});

test("a disk conflict keeps the buffer until the user chooses to overwrite", async () => {
  const document = new DocumentController("request.hurl", "request.hurl", "GET http://localhost\n");
  document.edit({ changes: { from: 0, to: 3, insert: "HEAD" } });
  write = async () => { throw "CONFLICT: The file changed on disk."; };
  expect(await document.save()).toBe("conflict");
  expect(document.persistence.get().error).toBe("The file changed on disk.");
  expect(document.changes.get().dirty).toBe(true);
  write = async (args) => { expect(args.expectedSource).toBeNull(); };
  expect(await document.save(true)).toBe("saved");
  expect(document.persistence.get()).toEqual({ saving: false, error: null });
  expect(document.changes.get().dirty).toBe(false);
});
