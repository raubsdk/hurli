import { expect, test } from "bun:test";
import { parser as xmlParser } from "@lezer/xml";
import { parser as htmlParser } from "@lezer/html";
import { parser as jsonParser } from "@lezer/json";
import { jsonAssert, jsonPath, xpath, xpathAssert } from "../src/app/Execution/nodePath";

const at = (source: string, marker: string) => source.indexOf(marker);

test("xpath: full path counts same-name siblings only", () => {
  const source = `<?xml version="1.0"?><a><b/><c/><b><d>here</d></b></a>`;
  const tree = xmlParser.parse(source);
  const read = (from: number, to: number) => source.slice(from, to);
  expect(xpath(tree, read, at(source, "here"), { full: true })).toBe("/a/b[2]/d");
  expect(xpath(tree, read, at(source, "<c/>") + 1, { full: true })).toBe("/a/c");
  expect(xpath(tree, read, 2)).toBeNull(); // inside the declaration
});

test("xpath: short path starts at the nearest id; HTML fragments sit in /html/body", () => {
  const source = `<div id="main"><p>one</p><P class=x>two <br> <img src=y></P></div>`;
  const tree = htmlParser.parse(source);
  const read = (from: number, to: number) => source.slice(from, to);
  expect(xpath(tree, read, at(source, "two"), { html: true })).toBe(`//*[@id="main"]/p[2]`);
  expect(xpath(tree, read, at(source, "img"), { html: true, full: true })).toBe("/html/body/div/p[2]/img");
  expect(xpath(tree, read, at(source, "main"), { html: true })).toBe(`//*[@id="main"]`);
  const quoted = `<a id='say "hi"'>x</a>`;
  expect(xpath(htmlParser.parse(quoted), (from, to) => quoted.slice(from, to), at(quoted, "x<"), { html: true })).toBe(`//*[@id='say "hi"']`);
});

test("jsonPath: keys, indexes and bracketed names", () => {
  const source = `{"a": [1, {"b c": true, "d": [null, "here"]}], "it's": 2}`;
  const tree = jsonParser.parse(source);
  const read = (from: number, to: number) => source.slice(from, to);
  expect(jsonPath(tree, read, at(source, "here"))).toBe("$.a[1].d[1]");
  expect(jsonPath(tree, read, at(source, "true"))).toBe(`$.a[1]['b c']`);
  expect(jsonPath(tree, read, at(source, `"b c"`) + 1)).toBe(`$.a[1]['b c']`);
  expect(jsonPath(tree, read, at(source, "2}"))).toBe(`$['it\\'s']`);
  expect(jsonPath(tree, read, 0)).toBe("$");
});

test("Hurl asserts: XPath text and JSON values, escaped for Hurl strings", () => {
  const page = `<div id="main"><h1>  Tom &amp; "Jerry"\n &#233;</h1><ul><li>a</li></ul></div>`;
  const readPage = (from: number, to: number) => page.slice(from, to);
  const tree = htmlParser.parse(page);
  expect(xpathAssert(tree, readPage, at(page, "Tom"), { html: true })).toBe(`xpath "normalize-space(//*[@id=\\"main\\"]/h1)" == "Tom & \\"Jerry\\" é"`);
  expect(xpathAssert(htmlParser.parse("<p></p>"), (from, to) => "<p></p>".slice(from, to), 1, { html: true })).toBe(`xpath "/html/body/p" exists`);

  const body = `{"name": "a\\nb", "n": 1.5, "ok": false, "none": null, "list": [1, 2, 3], "obj": {}}`;
  const json = jsonParser.parse(body);
  const read = (from: number, to: number) => body.slice(from, to);
  expect(jsonAssert(json, read, at(body, `"a`))).toBe(`jsonpath "$.name" == "a\\nb"`);
  expect(jsonAssert(json, read, at(body, `"n"`) + 1)).toBe(`jsonpath "$.n" == 1.5`); // on the key: asserts its value
  expect(jsonAssert(json, read, at(body, "false"))).toBe(`jsonpath "$.ok" == false`);
  expect(jsonAssert(json, read, at(body, "null"))).toBe(`jsonpath "$.none" == null`);
  expect(jsonAssert(json, read, at(body, "2,"))).toBe(`jsonpath "$.list[1]" == 2`);
  expect(jsonAssert(json, read, at(body, "[1"))).toBe(`jsonpath "$.list" count == 3`);
  expect(jsonAssert(json, read, at(body, "{}"))).toBe(`jsonpath "$.obj" exists`);
});
