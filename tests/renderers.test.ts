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
  expect(document.querySelectorAll("[target]").length).toBe(1); // only Hurli's <base>
  expect(Array.from(document.querySelectorAll("meta[http-equiv]"), (meta) => meta.getAttribute("http-equiv"))).toEqual(["Content-Security-Policy"]);
  expect(document.querySelector("img")?.getAttribute("src")).toBe("https://example.com/pixel.gif"); // kept; the policy stops the load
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
