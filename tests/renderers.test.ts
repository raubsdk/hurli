import { expect, test } from "bun:test";
import { Window } from "happy-dom";

// Bun has no DOM; the transform only needs a parser, not a browser.
const window = new Window();
globalThis.DOMParser = window.DOMParser as unknown as typeof DOMParser;
const { inertHtml } = await import("../src/app/Execution/renderers");
const parse = (html: string) => new DOMParser().parseFromString(html, "text/html");

test("rendered HTML gets a policy first, loses navigation, and keeps its doctype", () => {
  const html = inertHtml(`<!DOCTYPE html><html><head><meta http-equiv="Refresh" content="0; url=https://example.com"><title>t</title></head>
    <body><a href="https://example.com" target="_self">self</a><a href="/x" target="_parent">parent</a><img src="https://example.com/pixel.gif"></body></html>`);
  expect(html.startsWith("<!DOCTYPE html>")).toBe(true);
  const document = parse(html);
  const [policy, base] = Array.from(document.head.children);
  expect(policy.getAttribute("http-equiv")).toBe("Content-Security-Policy");
  expect(policy.getAttribute("content")).toStartWith("default-src 'none';");
  expect(base.tagName).toBe("BASE");
  expect(base.getAttribute("target")).toBe("_blank");
  // Only Hurli's <base>, and the http(s) link now pointing at the frame's own blank page (a relative one needs the request's URL).
  expect(Array.from(document.querySelectorAll("[target]"), (element) => element.getAttribute("target"))).toEqual(["_blank", "_self"]);
  expect(document.querySelector("a")?.getAttribute("href")).toBe("about:blank#hurli-open=https%3A%2F%2Fexample.com%2F");
  expect(document.querySelectorAll("a")[1].getAttribute("href")).toBe("/x");
  expect(Array.from(document.querySelectorAll("meta[http-equiv]"), (meta) => meta.getAttribute("http-equiv"))).toEqual(["Content-Security-Policy"]);
  expect(document.querySelector("img")?.getAttribute("src")).toBe("https://example.com/pixel.gif"); // kept; the policy stops the load
});

test("links point the frame at an address Hurli opens; #fragments scroll in place", () => {
  const document = parse(inertHtml(`<head><base href="/static/"></head><a href="app.css">a</a><a href="#end">e</a><a href="mailto:a@example.com">m</a>`, "https://api.example.com/v1/users"));
  const [resolved, fragment, mail] = Array.from(document.querySelectorAll("a"), (link) => [link.getAttribute("href"), link.getAttribute("target")]);
  expect(resolved).toEqual([`about:blank#hurli-open=${encodeURIComponent("https://api.example.com/static/app.css")}`, "_self"]);
  expect(fragment).toEqual(["about:srcdoc#end", "_self"]); // a bare #end would resolve against Hurli's own address
  expect(mail).toEqual(["mailto:a@example.com", null]); // left to the refused popup
  expect(document.querySelector("base[href]")).toBeNull();
});

test("a fragment without a doctype stays without one", () => {
  const html = inertHtml("<p>Hello</p>");
  expect(html.startsWith("<html>")).toBe(true);
  expect(parse(html).head.firstElementChild?.getAttribute("http-equiv")).toBe("Content-Security-Policy");
});

test("SVG gets a Rendered view; other XML doesn't", async () => {
  const { ResponseRenderer } = await import("../src/app/Execution/renderers");
  expect(ResponseRenderer.for("image/svg+xml; charset=utf-8").formats.map(({ value }) => value)).toEqual(["rendered", "pretty", "raw"]);
  expect(ResponseRenderer.for("application/xml").formats.map(({ value }) => value)).toEqual(["pretty", "raw"]);
});

test("a click in rendered HTML opens only http(s) links; relative ones need the request's URL", async () => {
  const { externalLink } = await import("../src/app/Execution/renderers");
  const document = parse(`<a id="web" href=" https://example.com/a?b=1 "><span id="inside">x</span></a><a id="plain" href="http://example.com">p</a>
    <a id="relative" href="/docs">r</a><a id="script" href="javascript:alert(1)">s</a><a id="mail" href="mailto:a@example.com">m</a>
    <a id="none">n</a><map><area id="area" href="https://example.com/area"></map><p id="text">t</p>`);
  const link = (id: string) => externalLink(document.getElementById(id) as unknown as EventTarget);
  expect(link("web")).toBe("https://example.com/a?b=1");
  expect(link("inside")).toBe("https://example.com/a?b=1");
  expect(link("plain")).toBe("http://example.com/");
  expect(link("area")).toBe("https://example.com/area");
  for (const id of ["relative", "script", "mail", "none", "text"]) expect(link(id)).toBeNull();
  // With the request's URL, relative links resolve like a browser's: against it, or the page's own <base href>.
  const page = "https://api.example.com/v1/users?page=2#top";
  expect(externalLink(document.getElementById("relative") as unknown as EventTarget, page)).toBe("https://api.example.com/docs");
  const relative = parse(`<a id="sibling" href="orders">o</a><a id="query" href="?page=3">q</a>`);
  expect(externalLink(relative.getElementById("sibling") as unknown as EventTarget, page)).toBe("https://api.example.com/v1/orders");
  expect(externalLink(relative.getElementById("query") as unknown as EventTarget, page)).toBe("https://api.example.com/v1/users?page=3");
  const based = parse(`<head><base href="/static/"></head><a id="in-base" href="app.css">c</a>`);
  expect(externalLink(based.getElementById("in-base") as unknown as EventTarget, page)).toBe("https://api.example.com/static/app.css");
  expect(externalLink(document.getElementById("script") as unknown as EventTarget, page)).toBeNull();
});
