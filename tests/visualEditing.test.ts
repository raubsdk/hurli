import { describe, expect, mock, test } from "bun:test";
import { undo, redo } from "@codemirror/commands";
import { HurlParser } from "../src/app/Editor/HurlParser";
import { completeTemplate, variablesFor } from "../src/app/Editor/variables";
import { composedUrl, hurlFilename, unfinishedTemplate, type Intent } from "../src/app/Editor/patches";

mock.module("@tauri-apps/api/core", () => ({ invoke: async () => {} }));
mock.module("@tauri-apps/plugin-fs", () => ({ readFile: async () => new Uint8Array() }));
const { DocumentController } = await import("../src/app/Editor/DocumentController");

const parser = new HurlParser();
const open = (source: string) => new DocumentController("/c/a.hurl", "a.hurl", source, parser);
const asEditor = (document: ReturnType<typeof open>) => ({ get state() { return document.state; }, dispatch: (transaction: any) => document.edit(transaction) });

// Every expectation below is the whole file, byte for byte: an edit that touched anything outside its span fails.
async function edit(source: string, intent: Intent) {
  const document = open(source);
  const changed = (await document.applyVisual(intent)) === "applied";
  return { document, changed, after: document.snapshot() };
}

const request = "# comment\nGET https://example.com/api/{{id}}?a=1&b=two\nAccept: application/json\nX-Dup: one\nX-Dup: two  # trailing\n[Query]\nq: café 🚀\npage: {{page}}\n[Options]\ninsecure: true\nHTTP 200\n[Asserts]\nstatus == 200\n";

describe("projection", () => {
  test("reads method, URL, rows and inline params with exact spans", async () => {
    const [entry] = (await parser.project(request))!;
    expect(entry.method?.text).toBe("GET");
    expect(entry.url?.text).toBe("https://example.com/api/{{id}}?a=1&b=two");
    expect(entry.headers.map((row) => [row.key.text, row.value.text])).toEqual([["Accept", "application/json"], ["X-Dup", "one"], ["X-Dup", "two"]]);
    expect(entry.params.map((row) => [row.key.text, row.value.text])).toEqual([["q", "café 🚀"], ["page", "{{page}}"]]);
    expect(entry.urlParams.map((param) => [param.key.text, param.value.text])).toEqual([["a", "1"], ["b", "two"]]);
    for (const param of entry.urlParams) expect(request.slice(param.pair.from, param.pair.to)).toBe(`${param.key.text}=${param.value.text}`);
    expect(entry.editable).toBe(true);
  });

  test("a syntax error makes only its own request read-only", async () => {
    const first = "GET http://a\nX: 1\nHTTP 200\n";
    const second = "POST http://b\nContent-Type: y\n```json\n{\"a\": 1}\n```\nHTTP 201\n";
    const third = "GET http://c\nHTTP 200\n";
    const breaks = [
      second.replace("Content-Type: y", "Content-Type y"),
      second.replace("http://b", "http://{{b"),
      second.replace("HTTP 201", "HTTP abc"),
      second.replace("POST http://b", "POST"),
      second + "[Asserts]\nstatus = \n",
    ];
    for (const broken of breaks) {
      const entries = (await parser.project([first, broken, third].join("\n")))!;
      expect(entries.map((entry) => entry.editable)).toEqual([true, false, true]);
      expect(entries[2].url?.text).toBe("http://c");
    }
  });

  test("a request line the grammar can't read still gets its own read-only card, covering its lines", async () => {
    const first = "GET http://a\nHTTP 200\n";
    const third = "GET http://c\n";
    for (const broken of ["get http://b\nHTTP 200\n", "GET\nX: 1\n", "GET http://b\nnot a header\n"]) {
      const source = [first, broken, third].join("\n");
      const entries = (await parser.project(source))!;
      expect(entries.map((entry) => entry.editable)).toEqual([true, false, true]);
      const start = source.indexOf(broken);
      expect([entries[1].range.from, entries[1].range.to]).toEqual([start, source.indexOf(third)]);
    }
  });
});

describe("edits change only their span", () => {
  test("method", async () => {
    const { after } = await edit(request, { kind: "method", entry: 0, value: "POST" });
    expect(after).toBe(request.replace("GET https", "POST https"));
  });

  test("URL keeps templates as written and never takes a line break", async () => {
    const { after } = await edit(request, { kind: "url", entry: 0, value: "https://example.com/v2/{{id}}\n?x=1" });
    expect(after).toBe(request.replace("https://example.com/api/{{id}}?a=1&b=two", "https://example.com/v2/{{id}} ?x=1"));
  });

  test("a header value with a trailing comment keeps the comment and spacing", async () => {
    const { after } = await edit(request, { kind: "cell", entry: 0, list: "headers", row: 2, part: "value", value: "three" });
    expect(after).toBe(request.replace("X-Dup: two  # trailing", "X-Dup: three  # trailing"));
  });

  test("duplicate headers are separate rows", async () => {
    const { after } = await edit(request, { kind: "remove", entry: 0, list: "headers", row: 1 });
    expect(after).toBe(request.replace("X-Dup: one\n", ""));
  });

  test("a key can't swallow a colon", async () => {
    const { after } = await edit(request, { kind: "cell", entry: 0, list: "headers", row: 0, part: "key", value: "X:Odd" });
    expect(after).toBe(request.replace("Accept: application/json", "X\\:Odd: application/json"));
  });

  test("an empty header value gets one", async () => {
    const source = "GET http://a\nX-Empty:\nY: 1\n";
    const { after } = await edit(source, { kind: "cell", entry: 0, list: "headers", row: 0, part: "value", value: "now" });
    expect(after).toBe("GET http://a\nX-Empty: now\nY: 1\n");
  });

  test("adding a header goes after the last one, or after the URL", async () => {
    expect((await edit(request, { kind: "add", entry: 0, list: "headers", key: "X-New", value: "1" })).after)
      .toBe(request.replace("X-Dup: two  # trailing\n", "X-Dup: two  # trailing\nX-New: 1\n"));
    expect((await edit("GET http://a\nHTTP 200\n", { kind: "add", entry: 0, list: "headers", key: "A", value: "b" })).after)
      .toBe("GET http://a\nA: b\nHTTP 200\n");
    expect((await edit("GET http://a", { kind: "add", entry: 0, list: "headers", key: "A", value: "b" })).after)
      .toBe("GET http://a\nA: b\n");
  });

  test("params go into the existing section, or a new [Query] before other sections", async () => {
    expect((await edit(request, { kind: "add", entry: 0, list: "params", key: "n", value: "2" })).after)
      .toBe(request.replace("page: {{page}}\n", "page: {{page}}\nn: 2\n"));
    expect((await edit("GET http://a\nX: 1\n[Options]\ninsecure: true\n", { kind: "add", entry: 0, list: "params", key: "q", value: "1" })).after)
      .toBe("GET http://a\nX: 1\n[Query]\nq: 1\n[Options]\ninsecure: true\n");
    expect((await edit("GET http://a\n[Query]\n", { kind: "add", entry: 0, list: "params", key: "q", value: "1" })).after)
      .toBe("GET http://a\n[Query]\nq: 1\n");
  });

  test("Unicode values and emoji keep their offsets", async () => {
    const { after } = await edit(request, { kind: "cell", entry: 0, list: "params", row: 1, part: "value", value: "{{next}}" });
    expect(after).toBe(request.replace("page: {{page}}", "page: {{next}}"));
  });

  test("CRLF files stay CRLF, BOM included", async () => {
    const crlf = "﻿GET http://a\r\nAccept: x\r\nHTTP 200\r\n";
    const { after } = await edit(crlf, { kind: "add", entry: 0, list: "headers", key: "B", value: "2" });
    expect(after).toBe("﻿GET http://a\r\nAccept: x\r\nB: 2\r\nHTTP 200\r\n");
    const { after: changed } = await edit(crlf, { kind: "cell", entry: 0, list: "headers", row: 0, part: "value", value: "y" });
    expect(changed).toBe("﻿GET http://a\r\nAccept: y\r\nHTTP 200\r\n");
  });

  test("each entry of a multi-request file edits on its own", async () => {
    const source = "GET http://a\nX: 1\nHTTP 200\n\n# second\nPOST http://b\nHTTP 201\n[Asserts]\nstatus == 201\n";
    const { after } = await edit(source, { kind: "add", entry: 1, list: "headers", key: "Y", value: "2" });
    expect(after).toBe("GET http://a\nX: 1\nHTTP 200\n\n# second\nPOST http://b\nY: 2\nHTTP 201\n[Asserts]\nstatus == 201\n");
  });

  test("read-only entries and no-op edits change nothing", async () => {
    const broken = "GET http://a\nBad header line\nHTTP 200\n";
    expect((await edit(broken, { kind: "method", entry: 0, value: "POST" })).changed).toBe(false);
    expect((await edit(request, { kind: "method", entry: 0, value: "GET" })).changed).toBe(false);
    expect((await edit(request, { kind: "add", entry: 0, list: "headers", key: " ", value: "x" })).changed).toBe(false);
    expect((await edit(request, { kind: "method", entry: 5, value: "PUT" })).changed).toBe(false);
  });
});

describe("query pairs written in the URL", () => {
  const url = "GET https://x.test/p?a=1&flag&b={{two}}#frag\nHTTP 200\n";
  const cell = (row: number, part: "key" | "value", value: string): Intent => ({ kind: "cell", entry: 0, list: "url", row, part, value });

  test("names and values edit in place, templates and the fragment untouched", async () => {
    expect((await edit(url, cell(0, "key", "alpha"))).after).toBe(url.replace("?a=1", "?alpha=1"));
    expect((await edit(url, cell(2, "value", "{{three}}"))).after).toBe(url.replace("b={{two}}", "b={{three}}"));
  });

  test("a bare name gains a value with its =, and a cleared value drops it", async () => {
    expect((await edit(url, cell(1, "value", "on"))).after).toBe(url.replace("&flag&", "&flag=on&"));
    expect((await edit(url, cell(0, "value", ""))).after).toBe(url.replace("?a=1&", "?a&"));
  });

  test("characters that would split the URL are percent-encoded", async () => {
    expect((await edit(url, cell(0, "value", "x&y #z"))).after).toBe(url.replace("a=1", "a=x%26y%20%23z"));
    expect((await edit(url, cell(0, "key", "k=v"))).after).toBe(url.replace("a=1", "k%3Dv=1"));
  });

  test("removing takes the right separator, and the ? with the last pair", async () => {
    const remove = (row: number): Intent => ({ kind: "remove", entry: 0, list: "url", row });
    expect((await edit(url, remove(0))).after).toBe(url.replace("?a=1&flag", "?flag"));
    expect((await edit(url, remove(1))).after).toBe(url.replace("&flag", ""));
    expect((await edit(url, remove(2))).after).toBe(url.replace("&b={{two}}", ""));
    expect((await edit("GET http://a/?only=1\n", remove(0))).after).toBe("GET http://a/\n");
  });
});

test("Add request appends one after a blank line, in the file's line ending", async () => {
  const add: Intent = { kind: "addEntry", method: "GET", url: "https://example.com" };
  expect((await edit("GET http://a\nHTTP 200\n", add)).after).toBe("GET http://a\nHTTP 200\n\nGET https://example.com\n");
  expect((await edit("GET http://a", add)).after).toBe("GET http://a\n\nGET https://example.com\n");
  expect((await edit("GET http://a\n\n\n", add)).after).toBe("GET http://a\n\n\nGET https://example.com\n");
  expect((await edit("GET http://a\r\n", add)).after).toBe("GET http://a\r\n\r\nGET https://example.com\r\n");
  expect((await edit("", add)).after).toBe("GET https://example.com\n");
  expect((await parser.project((await edit("GET http://a\n", add)).after))!.map((entry) => entry.editable)).toEqual([true, true]);
});

test("deleting a request takes its blank lines and leaves one clean ending", async () => {
  const three = "GET http://a\nHTTP 200\n\nGET http://b\nX: 1\n\nGET http://c\n";
  const remove = (entry: number): Intent => ({ kind: "removeEntry", entry });
  expect((await edit(three, remove(0))).after).toBe("GET http://b\nX: 1\n\nGET http://c\n");
  expect((await edit(three, remove(1))).after).toBe("GET http://a\nHTTP 200\n\nGET http://c\n");
  expect((await edit(three, remove(2))).after).toBe("GET http://a\nHTTP 200\n\nGET http://b\nX: 1\n");
  expect((await edit("GET http://only\n", remove(0))).after).toBe("");
  const crlf = "GET http://a\r\n\r\nGET http://b\r\n";
  expect((await edit(crlf, remove(1))).after).toBe("GET http://a\r\n");
});

test("history works without the raw editor mounted", async () => {
  const document = open("GET http://a\n\nGET http://b\n");
  await document.applyVisual({ kind: "removeEntry", entry: 1 });
  expect(document.snapshot()).toBe("GET http://a\n");
  expect(document.history("undo")).toBe(true);
  expect(document.snapshot()).toBe("GET http://a\n\nGET http://b\n");
  expect(document.history("redo")).toBe(true);
  expect(document.snapshot()).toBe("GET http://a\n");
});

describe("the URL bar edits the URL line and [Query] together", () => {
  const compose = (value: string): Intent => ({ kind: "composeUrl", entry: 0, value });
  const withQuery = "GET http://a/p?x=1\n[Query]\npage: 2\n#~ off: 1\nq: a b\nHTTP 200\n";

  test("shows the URL as sent: URL pairs, then enabled [Query] rows, encoded", async () => {
    const [entry] = (await parser.project(withQuery))!;
    expect(composedUrl(entry)).toBe("http://a/p?x=1&page=2&q=a%20b");
    const [plain] = (await parser.project("GET http://a/p\n[Query]\nk: v\n"))!;
    expect(composedUrl(plain)).toBe("http://a/p?k=v"); // no "?" in the URL line: the [Query] pairs start one
  });

  test("with no [Query] rows, typed pairs go into the URL line", async () => {
    expect((await edit("GET http://a/p\nHTTP 200\n", compose("http://a/p?n=1&m=2"))).after).toBe("GET http://a/p?n=1&m=2\nHTTP 200\n");
  });

  test("pairs typed after [Query]'s become new [Query] rows", async () => {
    expect((await edit(withQuery, compose("http://a/p?x=1&page=2&q=a%20b&new=yes"))).after)
      .toBe("GET http://a/p?x=1\n[Query]\npage: 2\n#~ off: 1\nq: a b\nnew: yes\nHTTP 200\n");
  });

  test("editing a [Query] pair in the URL rewrites its row, decoded", async () => {
    expect((await edit(withQuery, compose("http://a/p?x=1&page=3&q=a%20b"))).after).toBe(withQuery.replace("page: 2", "page: 3"));
    expect((await edit(withQuery, compose("http://a/p?x=1&page=2&q=c%26d"))).after).toBe(withQuery.replace("q: a b", "q: c&d"));
  });

  test("deleting pairs removes them where they live", async () => {
    expect((await edit(withQuery, compose("http://a/p?x=1&page=2"))).after).toBe(withQuery.replace("q: a b\n", ""));
    expect((await edit(withQuery, compose("http://a/p?x=1"))).after).toBe(withQuery.replace("page: 2\n", "").replace("q: a b\n", ""));
  });

  test("editing the path leaves every row byte for byte, and no change is no edit", async () => {
    expect((await edit(withQuery, compose("http://b/p?x=1&page=2&q=a%20b"))).after).toBe(withQuery.replace("http://a/p", "http://b/p"));
    expect((await edit(withQuery, compose("http://a/p?x=1&page=2&q=a%20b"))).changed).toBe(false);
  });
});

describe("disabled rows (#~ lines)", () => {
  const source = "GET http://a\nAccept: x\n#~ X-Debug: true\n# Note: an ordinary comment\nY: 2  # trailing\n[Query]\n#~ page: 2\nlimit: 10\n[Options]\ninsecure: true\nHTTP 200\n";
  const toggle = (list: "headers" | "params", row: number): Intent => ({ kind: "toggle", entry: 0, list, row });

  test("read in source order; plain comments aren't rows", async () => {
    const [entry] = (await parser.project(source))!;
    expect(entry.headers.map((row) => [row.key.text, row.value.text, row.enabled])).toEqual([["Accept", "x", true], ["X-Debug", "true", false], ["Y", "2", true]]);
    expect(entry.params.map((row) => [row.key.text, row.value.text, row.enabled])).toEqual([["page", "2", false], ["limit", "10", true]]);
    expect(entry.editable).toBe(true);
  });

  test("off adds the marker, on removes it, and the line comes back exactly", async () => {
    const off = (await edit(source, toggle("headers", 2))).after;
    expect(off).toBe(source.replace("Y: 2  # trailing", "#~ Y: 2  # trailing"));
    expect((await edit(off, toggle("headers", 2))).after).toBe(source);
    expect((await edit(source, toggle("headers", 1))).after).toBe(source.replace("#~ X-Debug: true", "X-Debug: true"));
    expect((await edit(source, toggle("params", 0))).after).toBe(source.replace("#~ page: 2", "page: 2"));
  });

  test("a disabled row still edits, and new rows go after it", async () => {
    expect((await edit(source, { kind: "cell", entry: 0, list: "headers", row: 1, part: "value", value: "false" })).after).toBe(source.replace("X-Debug: true", "X-Debug: false"));
    const lastDisabled = "GET http://a\nA: 1\n#~ B: 2\nHTTP 200\n";
    expect((await edit(lastDisabled, { kind: "add", entry: 0, list: "headers", key: "C", value: "3" })).after).toBe("GET http://a\nA: 1\n#~ B: 2\nC: 3\nHTTP 200\n");
  });

  test("disabling a URL pair moves it into [Query] as a disabled line, decoded", async () => {
    const url = "GET http://a/p?x=1&q=a%26b&y=2\nAccept: x\nHTTP 200\n";
    const urlToggle: Intent = { kind: "toggle", entry: 0, list: "url", row: 1 };
    expect((await edit(url, urlToggle)).after).toBe("GET http://a/p?x=1&y=2\nAccept: x\n[Query]\n#~ q: a&b\nHTTP 200\n");
    const withSection = "GET http://a/p?only=1\n[Query]\nk: v\n";
    expect((await edit(withSection, { kind: "toggle", entry: 0, list: "url", row: 0 })).after).toBe("GET http://a/p\n[Query]\nk: v\n#~ only: 1\n");
  });

  test("CRLF files toggle cleanly", async () => {
    const crlf = "GET http://a\r\nA: 1\r\nHTTP 200\r\n";
    const off = (await edit(crlf, toggle("headers", 0))).after;
    expect(off).toBe("GET http://a\r\n#~ A: 1\r\nHTTP 200\r\n");
    expect((await edit(off, toggle("headers", 0))).after).toBe(crlf);
  });
});

describe("request bodies", () => {
  const body = (value: string, lang = "json"): Intent => ({ kind: "body", entry: 0, value, lang });
  const type = (to: "json" | "text" | "none"): Intent => ({ kind: "bodyType", entry: 0, type: to });

  test("a new body is fenced after the headers and sections, in the file's line ending", async () => {
    expect((await edit("POST http://a\nX: 1\n[Query]\nq: 1\nHTTP 200\n", body('{"a": 1}'))).after)
      .toBe('POST http://a\nX: 1\n[Query]\nq: 1\n```json\n{"a": 1}\n```\nHTTP 200\n');
    expect((await edit("POST http://a\r\nHTTP 200\r\n", body("line 1\nline 2", ""))).after)
      .toBe("POST http://a\r\n```\r\nline 1\r\nline 2\r\n```\r\nHTTP 200\r\n");
  });

  test("fenced bodies edit between the fences; projection reads them back", async () => {
    const source = 'POST http://a\n```json\n{"a": 1}\n```\nHTTP 200\n';
    const [entry] = (await parser.project(source))!;
    expect([entry.body?.kind, entry.body?.lang, entry.body?.content.text]).toEqual(["fenced", "json", '{"a": 1}']);
    expect((await edit(source, body('{\n  "a": 2\n}'))).after).toBe('POST http://a\n```json\n{\n  "a": 2\n}\n```\nHTTP 200\n');
    expect((await edit("POST http://a\n```\n```\n", body("x", ""))).after).toBe("POST http://a\n```\nx\n```\n");
  });

  test("raw JSON edits in place and keeps templates", async () => {
    const source = 'POST http://a\n{"a": {{v}}}\nHTTP 200\n';
    expect((await edit(source, body('{"a": {{v}}, "b": 2}'))).after).toBe('POST http://a\n{"a": {{v}}, "b": 2}\nHTTP 200\n');
  });

  test("type changes touch only the fence word, wrap raw JSON, or remove the body", async () => {
    const fenced = "POST http://a\n```json\n{}\n```\nHTTP 200\n";
    expect((await edit(fenced, type("text"))).after).toBe("POST http://a\n```\n{}\n```\nHTTP 200\n");
    expect((await edit("POST http://a\n```\nhi\n```\n", type("json"))).after).toBe("POST http://a\n```json\nhi\n```\n");
    expect((await edit('POST http://a\n{"a": 1}\nHTTP 200\n', type("text"))).after).toBe('POST http://a\n```\n{"a": 1}\n```\nHTTP 200\n');
    expect((await edit(fenced, type("none"))).after).toBe("POST http://a\nHTTP 200\n");
  });

  test("other bodies, and text that would close the fence, aren't written", async () => {
    expect((await edit("POST http://a\nfile,data.bin;\n", body("x"))).changed).toBe(false);
    expect((await edit("POST http://a\n```\nhi\n```\n", body("a\n```\nb", ""))).changed).toBe(false);
  });

  test("#~ lines inside a body are body text, not disabled headers", async () => {
    const [entry] = (await parser.project("POST http://a\nX: 1\n```\n#~ Not: a header\n```\n"))!;
    expect(entry.headers.map((row) => row.key.text)).toEqual(["X"]);
  });
});

describe("history and staleness", () => {
  test("undo and redo restore the exact bytes", async () => {
    const document = open(request);
    await document.applyVisual({ kind: "cell", entry: 0, list: "headers", row: 0, part: "value", value: "text/plain" });
    const edited = document.snapshot();
    expect(undo(asEditor(document))).toBe(true);
    expect(document.snapshot()).toBe(request);
    expect(document.changes.get().dirty).toBe(false);
    expect(redo(asEditor(document))).toBe(true);
    expect(document.snapshot()).toBe(edited);
  });

  test("a raw edit made while a visual edit is in flight never gets stale offsets", async () => {
    const document = open(request);
    const pending = document.applyVisual({ kind: "cell", entry: 0, list: "headers", row: 1, part: "value", value: "uno" });
    document.edit({ changes: { from: 0, insert: "# inserted above\n" } }); // shifts every offset
    await pending;
    expect(document.snapshot()).toBe("# inserted above\n" + request.replace("X-Dup: one", "X-Dup: uno"));
  });

  test("queued visual edits apply in order against fresh text", async () => {
    const document = open("GET http://a\n");
    await Promise.all(["h", "ht", "htt"].map((value, index) => document.applyVisual({ kind: "add", entry: 0, list: "headers", key: `K${index}`, value })));
    expect(document.snapshot()).toBe("GET http://a\nK0: h\nK1: ht\nK2: htt\n");
  });
});

// Cases checked against hurlfmt --check (Hurl 8.1): ok ones pass, unfinished ones are "Parsing literal" errors.
test("an unclosed {{ is unfinished until it becomes a whole {{name}}", () => {
  for (const text of ["{{", "a/{{x", "{{x}", "{{}}", "{{a b}}", "{{a.b}}", "{{a}} {{", "{{a {{b}}"]) expect(unfinishedTemplate(text)).toBe(true);
  for (const text of ["", "{{x}}", "{{ a }}", "{{a-b_c1}}", "{{newUuid}}", "{{a}}}", "{a}}", "x}}", '{"a": "{{b}}"}']) expect(unfinishedTemplate(text)).toBe(false);
});

describe("captures", () => {
  const add = (key: string, value: string): Intent => ({ kind: "add", entry: 0, list: "captures", key, value });

  test("projects [Captures] rows: name, then the query and filters as written, disabled ones included", async () => {
    const source = "GET http://a\nHTTP 200\n[Captures]\ncsrf: xpath \"string(//input/@value)\"\n#~ off: header \"Location\"\nid: jsonpath \"$.id\" toInt # note\n[Asserts]\nstatus == 200\n";
    const [entry] = (await parser.project(source))!;
    expect(entry.captures.map((row) => [row.key.text, row.value.text, row.enabled])).toEqual([
      ["csrf", "xpath \"string(//input/@value)\"", true],
      ["off", "header \"Location\"", false],
      ["id", "jsonpath \"$.id\" toInt", true],
    ]);
    expect(entry.editable).toBe(true);
  });

  test("adding one goes after the last capture, before [Asserts] in a new section, or after HTTP * with no response", async () => {
    expect((await edit("GET http://a\nHTTP 200\n[Captures]\na: header \"A\"\n", add("b", "header \"B\""))).after).toBe("GET http://a\nHTTP 200\n[Captures]\na: header \"A\"\nb: header \"B\"\n");
    expect((await edit("GET http://a\nHTTP 200\nX: 1\n[Asserts]\nstatus == 200\n", add("t", "jsonpath \"$.t\""))).after).toBe("GET http://a\nHTTP 200\nX: 1\n[Captures]\nt: jsonpath \"$.t\"\n[Asserts]\nstatus == 200\n");
    expect((await edit("POST http://a\n```json\n{}\n```\n\nGET http://b\n", add("t", "jsonpath \"$.t\""))).after).toBe("POST http://a\n```json\n{}\n```\nHTTP *\n[Captures]\nt: jsonpath \"$.t\"\n\nGET http://b\n");
    expect((await edit("GET http://a\r\n", add("t", "body"))).after).toBe("GET http://a\r\nHTTP *\r\n[Captures]\r\nt: body\r\n");
  });

  test("an edit that would break the request is refused and leaves the file alone", async () => {
    const source = "GET http://a\nHTTP 200\n[Captures]\nt: jsonpath \"$.t\"\n";
    const document = open(source);
    expect(await document.applyVisual({ kind: "cell", entry: 0, list: "captures", row: 0, part: "value", value: "jsonpath \"$.t" })).toBe("refused");
    expect(await document.applyVisual(add("u", "jsonpath"))).toBe("refused");
    expect(document.snapshot()).toBe(source);
    expect(await document.applyVisual({ kind: "cell", entry: 0, list: "captures", row: 0, part: "value", value: "jsonpath \"$.token\"" })).toBe("applied");
  });

  test("completion offers the environment, the captures above (enabled ones), and Hurl's functions", async () => {
    const source = "GET http://a\nHTTP 200\n[Captures]\ncsrf: xpath \"//x\"\n#~ off: body\n\nPOST http://b\nHTTP *\n[Captures]\ntoken: jsonpath \"$.t\"\n\nGET http://c\n";
    const entries = (await parser.project(source))!;
    const names = (index: number) => variablesFor(entries, index, ["host"]).map(({ name }) => name);
    expect(names(0)).toEqual(["host", "newDate", "newUuid"]);
    expect(names(2)).toEqual(["host", "csrf", "token", "newDate", "newUuid"]);
    expect(completeTemplate("a {{to", 4, 6, "token")).toEqual({ text: "a {{token}}", caret: 11 });
    expect(completeTemplate("a {{to}} b", 4, 6, "token")).toEqual({ text: "a {{token}} b", caret: 11 });
  });
});

describe("form bodies", () => {
  const add = (key: string, value: string): Intent => ({ kind: "add", entry: 0, list: "form", key, value });

  test("projects [Form] rows with disabled ones and templates", async () => {
    const [entry] = (await parser.project("POST http://a\n[Form]\nuser: {{user}}\n#~ off: 1\ncsrf: {{csrf}}\n[Options]\nverbose: true\n"))!;
    expect(entry.form.map((row) => [row.key.text, row.value.text, row.enabled])).toEqual([["user", "{{user}}", true], ["off", "1", false], ["csrf", "{{csrf}}", true]]);
  });

  test("the first field creates [Form] after the other sections; later ones follow the last field", async () => {
    expect((await edit("POST http://a\nX: 1\n[Query]\nq: 1\nHTTP 200\n", add("user", "{{user}}"))).after).toBe("POST http://a\nX: 1\n[Query]\nq: 1\n[Form]\nuser: {{user}}\nHTTP 200\n");
    expect((await edit("POST http://a\n\nGET http://b\n", add("user", "x"))).after).toBe("POST http://a\n[Form]\nuser: x\n\nGET http://b\n");
    expect((await edit("POST http://a\n[Form]\nuser: x\n", add("csrf", "{{csrf}}"))).after).toBe("POST http://a\n[Form]\nuser: x\ncsrf: {{csrf}}\n");
  });

  test("None removes the section and its rows, and nothing after it", async () => {
    const none: Intent = { kind: "bodyType", entry: 0, type: "none" };
    expect((await edit("POST http://a\n[Form]\nuser: x\n#~ off: 1\n\nGET http://b\n", none)).after).toBe("POST http://a\n\nGET http://b\n");
    expect((await edit("POST http://a\n[Form]\nuser: x\nHTTP 200\n", none)).after).toBe("POST http://a\nHTTP 200\n");
  });
});

describe("multipart bodies", () => {
  test("projects text and file parts; a file part's value is its file,… text", async () => {
    const [entry] = (await parser.project("POST http://a\n[Multipart]\nname: {{user}}\n#~ off: 1\nup: file,dir/a\\ b.png; image/png\n"))!;
    expect(entry.multipart.map((row) => [row.key.text, row.value.text, row.enabled])).toEqual([["name", "{{user}}", true], ["off", "1", false], ["up", "file,dir/a\\ b.png; image/png", true]]);
    expect(entry.editable).toBe(true);
  });

  test("the first part creates [Multipart]; None removes it", async () => {
    const add: Intent = { kind: "add", entry: 0, list: "multipart", key: "up", value: `file,${hurlFilename("/c/dir/my #1.txt", "/c")};` };
    const { after } = await edit("POST http://a\n[Query]\nq: 1\n\nGET http://b\n", add);
    expect(after).toBe("POST http://a\n[Query]\nq: 1\n[Multipart]\nup: file,dir/my\\ \\#1.txt;\n\nGET http://b\n");
    expect((await edit(after, { kind: "bodyType", entry: 0, type: "none" })).after).toBe("POST http://a\n[Query]\nq: 1\n\nGET http://b\n");
  });
});
