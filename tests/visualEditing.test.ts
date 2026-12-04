import { describe, expect, mock, test } from "bun:test";
import { readFileSync } from "node:fs";
import { undo, redo } from "@codemirror/commands";
import { HurlParser } from "../src/app/Editor/HurlParser";
import { completeTemplate, variablesFor } from "../src/app/Editor/variables";
import { composedUrl, hurlFilename, unfinishedTemplate, type AssertEdit, type Intent } from "../src/app/Editor/patches";
import { assertText, FILTERS, PREDICATES, QUERIES } from "../src/app/Editor/asserts";
import { authOf, hasLiteralCredentials, type AuthType } from "../src/app/Editor/auth";
import { prettifyBody } from "../src/app/Editor/bodyFormatting";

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

test("prettifying a request body preserves the surrounding request and can be undone", async () => {
  const body = '{"id":{{id}},"name":"test"}';
  const source = `POST http://a\nContent-Type: application/json\n${body}\nHTTP 200\n`;
  const formatted = await prettifyBody(body, "json");
  const result = await edit(source, { kind: "body", entry: 0, value: formatted, lang: "json" });
  expect(result.changed).toBe(true);
  expect(result.after).toBe(source.replace(body, formatted));
  undo(asEditor(result.document));
  expect(result.document.snapshot()).toBe(source);
});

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
  const type = (to: "json" | "graphql" | "text" | "none"): Intent => ({ kind: "bodyType", entry: 0, type: to });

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

  test("GraphQL bodies are ```graphql fences: created, edited, and switched by the fence word", async () => {
    const query = 'query {\n  user(id: "{{id}}") { name }\n}\nvariables {\n  "id": 1\n}';
    const created = (await edit("POST http://a\nHTTP 200\n", body(query, "graphql"))).after;
    expect(created).toBe(`POST http://a\n\`\`\`graphql\n${query}\n\`\`\`\nHTTP 200\n`);
    const [entry] = (await parser.project(created))!;
    expect([entry.body?.kind, entry.body?.lang, entry.body?.content.text]).toEqual(["fenced", "graphql", query]);
    expect((await edit(created, type("json"))).after).toBe(created.replace("```graphql", "```json"));
    expect((await edit("POST http://a\n```\nquery { a }\n```\n", type("graphql"))).after).toBe("POST http://a\n```graphql\nquery { a }\n```\n");
    expect((await edit('POST http://a\n{"a": 1}\n', type("graphql"))).after).toBe('POST http://a\n```graphql\n{"a": 1}\n```\n');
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

  test("an enabled capture edits with the assertion's query and filter pickers; nothing else on the line changes", async () => {
    const source = "GET http://a\nHTTP 200\n[Captures]\n#~ off: header \"Location\"\nid: jsonpath \"$.id\" toInt # note\n";
    const [entry] = (await parser.project(source))!;
    expect(entry.captures.map((row) => row.query && [row.query.query.name, row.query.query.args.map((arg) => arg.text), row.query.filters.map((filter) => filter.name)]))
      .toEqual([undefined, ["jsonpath", ["$.id"], ["toInt"]]]);
    const capture = (edit: Extract<Intent, { kind: "capture" }>["edit"]): Intent => ({ kind: "capture", entry: 0, row: 1, edit });
    expect((await edit(source, capture({ part: "queryArg", index: 0, value: "$.user.id" }))).after).toBe(source.replace("$.id", "$.user.id"));
    expect((await edit(source, capture({ part: "filter", filter: 0, name: "count" }))).after).toBe(source.replace("toInt", "count"));
    expect((await edit(source, capture({ part: "addFilter", name: "count" }))).after).toBe(source.replace("toInt", "toInt count"));
    expect((await edit(source, capture({ part: "removeFilter", filter: 0 }))).after).toBe(source.replace(" toInt", ""));
    expect((await edit(source, { kind: "capture", entry: 0, row: 0, edit: { part: "addFilter", name: "count" } })).changed).toBe(false);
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

describe("asserts", () => {
  const at = (row: number, edit: AssertEdit): Intent => ({ kind: "assert", entry: 0, row, edit });
  const base = "GET http://a\nHTTP 200\n[Asserts]\n";

  test("projects query, filters, not, predicate and value; disabled lines read through their own parse", async () => {
    const source = `${base}status == 200\nheader "X-A\\"b" not contains "y"  # note\njsonpath "$.items" count > 2\ncookie "s[Max-Age]" == 10\ncertificate "Subject" == {{ subject }}\nbody split "," nth 1 matches /a\\/b/\nsha256 == hex,00ff;\nbody exists\n#~ jsonpath "$.off" == null\n#~ not an assertion\n`;
    const [entry] = (await parser.project(source))!;
    expect(entry.editable).toBe(true);
    expect(entry.status?.text).toBe("200");
    const summary = entry.asserts.map(({ enabled, parts }) => parts && [
      enabled, parts.query.name, ...parts.query.args.map((a) => a.text), parts.filters.map((f) => [f.name, ...f.args.map((a) => a.text)].join(" ")).join("|"),
      !!parts.not, parts.predicate.name, parts.predicate.value?.kind ?? "-", parts.predicate.value?.content.text ?? "-",
    ]);
    expect(summary).toEqual([
      [true, "status", "", false, "==", "number", "200"],
      [true, "header", 'X-A\\"b', "", true, "contains", "string", "y"],
      [true, "jsonpath", "$.items", "count", false, ">", "number", "2"],
      [true, "cookie", "s[Max-Age]", "", false, "==", "number", "10"],
      [true, "certificate", "Subject", "", false, "==", "variable", "subject"],
      [true, "body", "split ,|nth 1", false, "matches", "regex", "a\\/b"],
      [true, "sha256", "", false, "==", "hex", "00ff"],
      [true, "body", "", false, "exists", "-", "-"],
      [false, "jsonpath", "$.off", "", false, "==", "null", "null"],
      null,
    ]);
    const off = entry.asserts[8];
    expect(source.slice(off.parts!.query.args[0].from, off.parts!.query.args[0].to)).toBe("$.off");
    expect(entry.asserts[9].text).toBe("not an assertion");
  });

  test("every catalogue query, filter, predicate and value kind parses", async () => {
    const lines: string[] = [];
    for (const query of Object.keys(QUERIES)) lines.push(assertText({ query, queryArgs: [], filters: [], not: false, predicate: "exists", valueKind: "string", value: "" }));
    for (const name of Object.keys(FILTERS)) lines.push(assertText({ query: "body", queryArgs: [], filters: [{ name, args: [] }], not: true, predicate: "exists", valueKind: "string", value: "" }));
    for (const [predicate, kinds] of Object.entries(PREDICATES)) {
      for (const valueKind of kinds.length ? kinds : ["string" as const]) lines.push(assertText({ query: "body", queryArgs: [], filters: [], not: false, predicate, valueKind, value: "" }));
    }
    for (const line of lines) {
      const [entry] = (await parser.project(`${base}${line}\n`))!;
      expect([line, entry.editable && !!entry.asserts[0]?.parts]).toEqual([line, true]);
    }
  });

  test("each part edit changes only its own text", async () => {
    const source = `${base}header "X" contains "y"  # note\n`;
    const cases: [AssertEdit, string][] = [
      [{ part: "query", name: "jsonpath" }, 'jsonpath "" contains "y"  # note'],
      [{ part: "queryArg", index: 0, value: 'Content-"Type' }, 'header "Content-\\"Type" contains "y"  # note'],
      [{ part: "addFilter", name: "replace" }, 'header "X" replace "" "" contains "y"  # note'],
      [{ part: "not" }, 'header "X" not contains "y"  # note'],
      [{ part: "predicate", name: "==" }, 'header "X" == "y"  # note'],
      [{ part: "predicate", name: "exists" }, 'header "X" exists  # note'],
      [{ part: "valueKind", kind: "hex" }, 'header "X" contains hex,;  # note'],
      [{ part: "value", value: "a {{v}} \\n b" }, 'header "X" contains "a {{v}} \\n b"  # note'],
    ];
    for (const [change, line] of cases) expect((await edit(source, at(0, change))).after).toBe(`${base}${line}\n`);
    const chained = `${base}body split "," nth 1 not == "b"\n`;
    expect((await edit(chained, at(0, { part: "removeFilter", filter: 0 }))).after).toBe(`${base}body nth 1 not == "b"\n`);
    expect((await edit(chained, at(0, { part: "filter", filter: 1, name: "count" }))).after).toBe(`${base}body split "," count not == "b"\n`);
    expect((await edit(chained, at(0, { part: "filterArg", filter: 1, index: 0, value: "2" }))).after).toBe(`${base}body split "," nth 2 not == "b"\n`);
    expect((await edit(chained, at(0, { part: "not" }))).after).toBe(`${base}body split "," nth 1 == "b"\n`);
    // A predicate that doesn't take the value's kind converts it; a value appears when one is needed.
    expect((await edit(`${base}body matches /a.b/\n`, at(0, { part: "predicate", name: "==" }))).after).toBe(`${base}body == "a.b"\n`);
    expect((await edit(`${base}body exists\n`, at(0, { part: "predicate", name: ">" }))).after).toBe(`${base}body > 0\n`);
    expect((await edit(`${base}body == "12"\n`, at(0, { part: "valueKind", kind: "number" }))).after).toBe(`${base}body == 12\n`);
    expect((await edit(`${base}body matches /a/\n`, at(0, { part: "value", value: "x/y" }))).after).toBe(`${base}body matches /x\\/y/\n`);
  });

  test("an edit that would break the line is refused", async () => {
    const source = `${base}jsonpath "$.a" == 1\n`;
    const document = open(source);
    expect(await document.applyVisual(at(0, { part: "value", value: "1x" }))).toBe("refused");
    expect(await document.applyVisual(at(0, { part: "queryArg", index: 0, value: "trailing \\" }))).toBe("refused");
    expect(document.snapshot()).toBe(source);
  });

  test("a new assertion goes after the last, after [Captures] in a new [Asserts], or after HTTP * with no response", async () => {
    const add = (text: string): Intent => ({ kind: "addAssert", entry: 0, text });
    expect((await edit(`${base}status == 200\n\nGET http://b\n`, add("body exists"))).after).toBe(`${base}status == 200\nbody exists\n\nGET http://b\n`);
    expect((await edit("GET http://a\nHTTP 200\nX: 1\n[Captures]\nt: body\n\nGET http://b\n", add("body exists"))).after)
      .toBe("GET http://a\nHTTP 200\nX: 1\n[Captures]\nt: body\n[Asserts]\nbody exists\n\nGET http://b\n");
    expect((await edit("GET http://a\nHTTP 201", add("body exists"))).after).toBe("GET http://a\nHTTP 201\n[Asserts]\nbody exists\n");
    expect((await edit("GET http://a\r\n", add("body exists"))).after).toBe("GET http://a\r\nHTTP *\r\n[Asserts]\r\nbody exists\r\n");
  });

  test("status edits in place, or adds an HTTP line; anything but three digits or * is ignored", async () => {
    const status = (value: string): Intent => ({ kind: "status", entry: 0, value });
    expect((await edit("GET http://a\nHTTP/2 200\n", status("404"))).after).toBe("GET http://a\nHTTP/2 404\n");
    expect((await edit("GET http://a\n\nGET http://b\n", status("*"))).after).toBe("GET http://a\nHTTP *\n\nGET http://b\n");
    expect((await edit("GET http://a\nHTTP 200\n", status("20"))).changed).toBe(false);
  });

  test("toggling comments the line out and back exactly; CRLF and BOM files keep their bytes", async () => {
    const source = "﻿GET http://a\r\nHTTP 200\r\n[Asserts]\r\nheader \"X\" == \"y\"  # c\r\nbody exists\r\n";
    const off = await edit(source, { kind: "toggle", entry: 0, list: "asserts", row: 0 });
    expect(off.after).toBe("﻿GET http://a\r\nHTTP 200\r\n[Asserts]\r\n#~ header \"X\" == \"y\"  # c\r\nbody exists\r\n");
    const [entry] = (await parser.project(off.document.state.doc.toString()))!;
    expect(entry.asserts[0].parts?.query.args[0].text).toBe("X");
    expect((await edit(off.after, { kind: "toggle", entry: 0, list: "asserts", row: 0 })).after).toBe(source);
    expect((await edit(source, at(1, { part: "not" }))).after).toBe("﻿GET http://a\r\nHTTP 200\r\n[Asserts]\r\nheader \"X\" == \"y\"  # c\r\nbody not exists\r\n");
    expect((await edit(source, { kind: "remove", entry: 0, list: "asserts", row: 0 })).after).toBe("﻿GET http://a\r\nHTTP 200\r\n[Asserts]\r\nbody exists\r\n");
  });
});

describe("auth", () => {
  const authType = (type: AuthType): Intent => ({ kind: "authType", entry: 0, type });
  const state = async (source: string) => authOf((await parser.project(source))![0]);

  test("reads Basic, Bearer, and anything else as other, never converted", async () => {
    expect(await state("GET http://a\n")).toEqual({ type: "none" });
    expect(await state("GET http://a\n[BasicAuth]\nbob\\:x: {{pw}}\n")).toMatchObject({ type: "basic", row: { key: { text: "bob\\:x" }, value: { text: "{{pw}}" } } });
    expect(await state("GET http://a\n[BasicAuth]\n")).toEqual({ type: "basic", row: null });
    expect(await state("GET http://a\nauthorization: bearer {{t}}\n")).toMatchObject({ type: "bearer", token: { text: "{{t}}" } });
    expect(await state("GET http://a\nAuthorization: Bearer\n")).toMatchObject({ type: "bearer", token: { text: "", prefix: " " } });
    expect((await state("GET http://a\nAuthorization: Basic Ym9i\n")).type).toBe("other");
    expect((await state("GET http://a\n[Options]\nuser: bob:secret\n")).type).toBe("other");
    expect((await state("GET http://a\nAuthorization: Bearer x\n[BasicAuth]\nu: p\n")).type).toBe("other");
    // A disabled header doesn't count.
    expect((await state("GET http://a\n#~ Authorization: Basic x\n[BasicAuth]\nu: p\n")).type).toBe("basic");
  });

  test("switching types removes the old and adds the new after the headers; other auth is left alone", async () => {
    const plain = "GET http://a\nAccept: x\n[Query]\nq: 1\n";
    const basic = (await edit(plain, authType("basic"))).after;
    expect(basic).toBe("GET http://a\nAccept: x\n[BasicAuth]\n[Query]\nq: 1\n");
    const bearer = (await edit(basic, authType("bearer"))).after;
    expect(bearer).toBe("GET http://a\nAccept: x\nAuthorization: Bearer\n[Query]\nq: 1\n");
    expect((await edit(bearer, authType("basic"))).after).toBe(basic);
    expect((await edit(bearer, authType("none"))).after).toBe(plain);
    expect((await edit("GET http://a\n[BasicAuth]\nu: p\n\nGET http://b\n", authType("none"))).after).toBe("GET http://a\n\nGET http://b\n");
    expect((await edit("GET http://a\r\n", authType("bearer"))).after).toBe("GET http://a\r\nAuthorization: Bearer\r\n");
    expect((await edit("GET http://a\nAuthorization: Basic Ym9i\n", authType("none"))).changed).toBe(false);
  });

  test("Basic user and password edit their line; the first user creates it; a password alone is refused", async () => {
    const basic = (part: "user" | "password", value: string): Intent => ({ kind: "credentials", entry: 0, part, value });
    const created = (await edit("GET http://a\n[BasicAuth]\nHTTP 200\n", basic("user", "bob:x"))).after;
    expect(created).toBe("GET http://a\n[BasicAuth]\nbob\\:x:\nHTTP 200\n");
    expect((await edit(created, basic("password", "{{pw}}"))).after).toBe("GET http://a\n[BasicAuth]\nbob\\:x: {{pw}}\nHTTP 200\n");
    expect((await edit("GET http://a\n[BasicAuth]\nbob: {{pw}}  # c\n", basic("user", "{{user}}"))).after).toBe("GET http://a\n[BasicAuth]\n{{user}}: {{pw}}  # c\n");
    const document = open("GET http://a\n[BasicAuth]\n");
    expect(await document.applyVisual(basic("password", "x"))).toBe("refused");
    expect(document.snapshot()).toBe("GET http://a\n[BasicAuth]\n");
  });

  test("the bearer token edits after 'Bearer', adding the space when there was none", async () => {
    const bearer = (value: string): Intent => ({ kind: "bearer", entry: 0, value });
    expect((await edit("GET http://a\nAuthorization: Bearer\n", bearer("{{token}}"))).after).toBe("GET http://a\nAuthorization: Bearer {{token}}\n");
    expect((await edit("GET http://a\nAuthorization: bearer  abc # c\n", bearer("{{t}}"))).after).toBe("GET http://a\nAuthorization: bearer  {{t}} # c\n");
  });

  test("literal credentials are found; templates aren't literal", async () => {
    const literal = async (source: string) => hasLiteralCredentials((await parser.project(source))!);
    expect(await literal("GET http://a\n[BasicAuth]\nbob: {{pw}}\n")).toBe(false);
    expect(await literal("GET http://a\n[BasicAuth]\nbob: hunter2\n")).toBe(true);
    expect(await literal("GET http://a\n[BasicAuth]\n#~ bob: hunter2\n")).toBe(false);
    expect(await literal("GET http://a\nAuthorization: Bearer {{token}}\n")).toBe(false);
    expect(await literal("GET http://a\nAuthorization: Bearer abc\n")).toBe(true);
    expect(await literal("GET http://a\nAuthorization: Bearer\n")).toBe(false);
    expect(await literal("GET http://a\n[Options]\nuser: bob:{{pw}}\n")).toBe(false);
    expect(await literal("GET http://a\n[Options]\nuser: bob:secret\n")).toBe(true);
    expect(await literal("GET http://a\nX-API-Key: {{key}}\n")).toBe(false);
    expect(await literal("GET http://a\n[Query]\napi_key: abc\n")).toBe(true);
    expect(await literal("GET http://a?key=abc\n")).toBe(true);
    expect(await literal("GET http://a?pageToken=abc\n")).toBe(false);
  });

  test("API keys: read by name, moved between headers and [Query], edited as cells", async () => {
    expect(await state("GET http://a\nX-API-Key: {{k}}\n")).toMatchObject({ type: "apiKey", list: "headers", index: 0, row: { value: { text: "{{k}}" } } });
    expect(await state("GET http://a\nAccept: x\n[Query]\nq: 1\naccess_token: t\n")).toMatchObject({ type: "apiKey", list: "params", index: 1 });
    expect(await state("GET http://a\nIdempotency-Key: x\n[Query]\npageToken: t\n")).toEqual({ type: "none" });
    expect(await state("GET http://a\nOcp-Apim-Subscription-Key: x\n")).toMatchObject({ type: "apiKey" });
    expect((await state("GET http://a?api_key=x\n")).type).toBe("other");
    expect((await state("GET http://a\nX-API-Key: x\nAuthorization: Bearer t\n")).type).toBe("other");
    const added = (await edit("GET http://a\nAccept: x\n", authType("apiKey"))).after;
    expect(added).toBe("GET http://a\nAccept: x\nX-API-Key:\n");
    const valued = (await edit(added, { kind: "cell", entry: 0, list: "headers", row: 1, part: "value", value: "{{key}}" })).after;
    expect(valued).toBe("GET http://a\nAccept: x\nX-API-Key: {{key}}\n");
    const query = (await edit(valued, { kind: "apiKeyIn", entry: 0, in: "params" })).after;
    expect(query).toBe("GET http://a\nAccept: x\n[Query]\nX-API-Key: {{key}}\n");
    expect((await edit(query, { kind: "apiKeyIn", entry: 0, in: "headers" })).after).toBe("GET http://a\nAccept: x\nX-API-Key: {{key}}\n[Query]\n");
    expect((await edit(query, authType("bearer"))).after).toBe("GET http://a\nAccept: x\nAuthorization: Bearer\n[Query]\n");
  });

  test("Digest, NTLM and Negotiate: [Options] user plus the switch; credentials carry over from Basic", async () => {
    expect(await state("GET http://a\n[Options]\nuser: bob:{{pw}}\ndigest: true\n")).toMatchObject({ type: "digest", user: { text: "bob" }, password: { text: "{{pw}}" } });
    expect((await state("GET http://a\n[Options]\nuser: bob:x\ndigest: false\n")).type).toBe("other");
    expect((await state("GET http://a\n[Options]\nntlm: true\n")).type).toBe("other");
    expect((await state("GET http://a\n[Options]\nuser: b:x\nntlm: true\ndigest: true\n")).type).toBe("other");
    const digest = (await edit("GET http://a\nAccept: x\n[BasicAuth]\nbob: {{pw}}\n", authType("digest"))).after;
    expect(digest).toBe("GET http://a\nAccept: x\n[Options]\nuser: bob:{{pw}}\ndigest: true\n");
    const ntlm = (await edit(digest, authType("ntlm"))).after;
    expect(ntlm).toBe("GET http://a\nAccept: x\n[Options]\nuser: bob:{{pw}}\nntlm: true\n");
    expect((await edit(ntlm, authType("basic"))).after).toBe("GET http://a\nAccept: x\n[BasicAuth]\nbob: {{pw}}\n");
    expect((await edit(ntlm, authType("none"))).after).toBe("GET http://a\nAccept: x\n");
    // Other options stay; new lines go under the existing [Options].
    const kept = (await edit("GET http://a\n[Options]\ninsecure: true\n", authType("negotiate"))).after;
    expect(kept).toBe("GET http://a\n[Options]\nuser:\nnegotiate: true\ninsecure: true\n");
    expect((await edit(kept, authType("none"))).after).toBe("GET http://a\n[Options]\ninsecure: true\n");
    // The fields edit either side of the first ":"; a password before any user keeps the ":".
    const cred = (part: "user" | "password", value: string): Intent => ({ kind: "credentials", entry: 0, part, value });
    expect((await edit(kept, cred("password", "{{pw}}"))).after).toBe("GET http://a\n[Options]\nuser: :{{pw}}\nnegotiate: true\ninsecure: true\n");
    const named = (await edit(kept, cred("user", "bob"))).after;
    expect(named).toBe("GET http://a\n[Options]\nuser: bob\nnegotiate: true\ninsecure: true\n");
    expect((await edit(named, cred("password", "x:y"))).after).toBe("GET http://a\n[Options]\nuser: bob:x:y\nnegotiate: true\ninsecure: true\n");
    expect((await edit(named, cred("user", "a:b"))).changed).toBe(false);
    expect((await edit("GET http://a\r\n", authType("digest"))).after).toBe("GET http://a\r\n[Options]\r\nuser:\r\ndigest: true\r\n");
  });
});

describe("integrated authoring", () => {
  // S5.4: body, auth, status and an assertion edited on one request; everything else survives byte for byte, and
  // undoing every edit gives back the original file.
  const original = [
    "# Create an item",
    "POST https://api.example.com/items?trace=1",
    "Accept: application/json",
    "X-Dup: one",
    "X-Dup: two  # trailing",
    "#~ X-Debug: true",
    "[Query]",
    "page: {{page}}",
    "[Cookies]",
    "session: abc",
    "[Options]",
    "insecure: true",
    "HTTP 201",
    "[Captures]",
    "id: jsonpath \"$.id\"",
    "",
    "# Untouched",
    "GET https://api.example.com/items/{{id}}",
    "X-Dup: one",
    "X-Dup: one",
    "HTTP 200",
    "",
  ].join("\n");

  test("body, auth and assertions leave unrelated syntax alone", async () => {
    const document = open(original);
    const steps: Intent[] = [
      { kind: "body", entry: 0, value: "{\"name\": \"{{name}}\"}", lang: "json" },
      { kind: "authType", entry: 0, type: "bearer" },
      { kind: "bearer", entry: 0, value: "{{token}}" },
      { kind: "status", entry: 0, value: "200" },
      { kind: "addAssert", entry: 0, text: "jsonpath \"$.id\" exists" },
    ];
    for (const step of steps) expect(await document.applyVisual(step)).toBe("applied");
    expect(document.snapshot()).toBe([
      "# Create an item",
      "POST https://api.example.com/items?trace=1",
      "Accept: application/json",
      "X-Dup: one",
      "X-Dup: two  # trailing",
      "#~ X-Debug: true",
      "Authorization: Bearer {{token}}",
      "[Query]",
      "page: {{page}}",
      "[Cookies]",
      "session: abc",
      "[Options]",
      "insecure: true",
      "```json",
      "{\"name\": \"{{name}}\"}",
      "```",
      "HTTP 200",
      "[Captures]",
      "id: jsonpath \"$.id\"",
      "[Asserts]",
      "jsonpath \"$.id\" exists",
      "",
      "# Untouched",
      "GET https://api.example.com/items/{{id}}",
      "X-Dup: one",
      "X-Dup: one",
      "HTTP 200",
      "",
    ].join("\n"));
    while (undo(asEditor(document)));
    expect(document.snapshot()).toBe(original);
  });

  test("the comment heading the next request stays with it", async () => {
    const next = "\n# next\nGET http://b\n";
    expect((await edit(`GET http://a\n[BasicAuth]\nu: p\n${next}`, { kind: "authType", entry: 0, type: "none" })).after).toBe(`GET http://a\n${next}`);
    expect((await edit(`GET http://a\nX: 1\n${next}`, { kind: "body", entry: 0, value: "x", lang: "" })).after).toBe(`GET http://a\nX: 1\n\`\`\`\nx\n\`\`\`\n${next}`);
    expect((await edit("GET http://a\n[Form]\na: 1\n# next\nGET http://b\n", { kind: "bodyType", entry: 0, type: "none" })).after).toBe("GET http://a\n# next\nGET http://b\n");
    expect((await edit(`GET http://a\n${next}`, { kind: "add", entry: 0, list: "captures", key: "c", value: "body" })).after).toBe(`GET http://a\nHTTP *\n[Captures]\nc: body\n${next}`);
    expect((await edit(`GET http://a\nHTTP 200\n${next}`, { kind: "addAssert", entry: 0, text: "body exists" })).after).toBe(`GET http://a\nHTTP 200\n[Asserts]\nbody exists\n${next}`);
    // Removing a request takes its own heading comment, never the next one's; a comment set apart by blank lines stays.
    const three = "GET http://a\n\n# b\nGET http://b\n\n# section\n\n# c\nGET http://c\n";
    expect((await edit(three, { kind: "removeEntry", entry: 0 })).after).toBe("# b\nGET http://b\n\n# section\n\n# c\nGET http://c\n");
    expect((await edit(three, { kind: "removeEntry", entry: 1 })).after).toBe("GET http://a\n\n# section\n\n# c\nGET http://c\n");
    expect((await edit(three, { kind: "removeEntry", entry: 2 })).after).toBe("GET http://a\n\n# b\nGET http://b\n\n# section\n");
  });
});

describe("parse paths", () => {
  test("files of only blank lines or comments project (a lone line break once hung)", async () => {
    for (const source of ["\n", "\n\n", "\r\n", "# only a comment\n", "\n# c\n\n"]) expect(await new HurlParser().project(source)).toEqual([]);
    expect(await new HurlParser().highlight("\n")).toEqual([]);
  });

  const medium = readFileSync(new URL("../examples/samples/requests/medium.hurl", import.meta.url), "utf8");

  test("a syntax error in one request (per-request parse) leaves the others as the whole-file parse reads them", async () => {
    const clean = (await new HurlParser().project(medium))!;
    const at = medium.indexOf("HTTP 201", medium.indexOf("# Request 10\n"));
    const broken = (await new HurlParser().project(`${medium.slice(0, at)}HTTP ?01${medium.slice(at + 8)}`))!;
    expect(broken.length).toBe(clean.length);
    expect(broken[9].editable).toBe(false);
    broken.forEach((entry, k) => { if (k !== 9) expect(entry).toEqual(clean[k]); });
  });

  // Hurl's integration corpus, tests_ok/post/post_xml.hurl: its XML body has indented lines like "PCI slots".
  test("body lines that read like request lines stay in their body", async () => {
    const source = "POST http://a/xml\n<root>\n    <cpu>\n        PCI slots\n    </cpu>\n</root>\nHTTP 200\n\nGET http://a/next\n";
    const entries = (await new HurlParser().project(source))!;
    expect(entries.map((entry) => [entry.method.text, entry.editable])).toEqual([["POST", true], ["GET", true]]);
    // A syntax error in another request doesn't change that; it makes only its own request read-only.
    const broken = (await new HurlParser().project(`${source}HTTP ?01\n`))!;
    expect(broken.map((entry) => [entry.method.text, entry.editable])).toEqual([["POST", true], ["GET", false]]);
    // A body the error itself cut short isn't trusted: its request is read-only, and its lines split as before.
    const unclosed = (await new HurlParser().project("POST http://a/xml\n<root>\n    PCI slots\nHTTP 200\n"))!;
    expect(unclosed.map((entry) => [entry.method.text, entry.editable])).toEqual([["POST", false], ["PCI", true]]);
  });

  test("incremental re-parses project like a fresh parse", async () => {
    const incremental = new HurlParser();
    let text = medium;
    let seed = 7;
    const random = (n: number) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed % n; };
    for (let step = 0; step < 40; step++) {
      const at = random(text.length);
      text = step % 3 === 2 ? text.slice(0, at) + text.slice(at + random(20)) : text.slice(0, at) + ["x", "\n", "#", " ", "{{", "HTTP 200\n"][random(6)] + text.slice(at);
      expect(await incremental.project(text)).toEqual((await new HurlParser().project(text))!);
      expect(await incremental.highlight(text)).toEqual((await new HurlParser().highlight(text))!);
    }
  });
});
