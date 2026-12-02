import type { ReactNode } from "react";
import type { Extension } from "@codemirror/state";
import { json } from "@codemirror/lang-json";
import { html } from "@codemirror/lang-html";
import { xml } from "@codemirror/lang-xml";
import { openUrl } from "@tauri-apps/plugin-opener";
import { ImagePreview } from "./ImagePreview";

export type BodyFormat = "rendered" | "pretty" | "raw" | "hex";

/**
 * Turns a response body into something readable. Pick one with ResponseRenderer.for(contentType);
 * add a format by subclassing and listing it in RENDERERS.
 */
export abstract class ResponseRenderer {
  /** Shown in the format picker, e.g. "Pretty JSON". */
  abstract readonly label: string;
  /** Whether this renderer handles a lowercased Content-Type value (parameters included). */
  abstract accepts(contentType: string): boolean;
  /** Re-indented source, or null when it doesn't parse; the pane then shows raw. */
  abstract pretty(source: string): string | null;

  raw(source: string): string {
    return source;
  }

  /** CodeMirror language that colours the body in the viewer; none for plain text. */
  readonly language: Extension = [];

  /** A live view of the body, for formats that have one. `url` is the request's, for resolving relative links. */
  render?(source: string, url?: string): ReactNode;

  get formats(): { value: BodyFormat; label: string }[] {
    return [
      ...(this.render ? [{ value: "rendered" as const, label: "Rendered" }] : []),
      { value: "pretty", label: `Pretty ${this.label}` },
      { value: "raw", label: "Raw" },
    ];
  }

  static for(contentType: string | undefined): ResponseRenderer {
    const type = (contentType ?? "").toLowerCase();
    return RENDERERS.find((renderer) => renderer.accepts(type)) ?? PLAIN;
  }
}

export class JsonRenderer extends ResponseRenderer {
  readonly label = "JSON";
  accepts(type: string) { return type.includes("json"); }
  override readonly language = json();

  // Re-indents the original text instead of JSON.stringify(JSON.parse()), which would round integers past 2^53.
  pretty(source: string) {
    try { JSON.parse(source); } catch { return null; }
    let out = "";
    let depth = 0;
    const newline = () => "\n" + "  ".repeat(depth);
    for (let i = 0; i < source.length; i++) {
      const char = source[i];
      if (char === '"') {
        let end = i + 1;
        while (source[end] !== '"') end += source[end] === "\\" ? 2 : 1;
        out += source.slice(i, end + 1);
        i = end;
      } else if (char === "{" || char === "[") {
        const close = source.slice(i + 1).match(/^\s*/)![0].length + i + 1;
        if (source[close] === (char === "{" ? "}" : "]")) { out += char + source[close]; i = close; continue; }
        depth++;
        out += char + newline();
      } else if (char === "}" || char === "]") {
        depth--;
        out += newline() + char;
      } else if (char === ",") out += "," + newline();
      else if (char === ":") out += ": ";
      else if (!/\s/.test(char)) out += char;
    }
    return out;
  }
}

export class HtmlRenderer extends ResponseRenderer {
  readonly label = "HTML";
  accepts(type: string) { return type.includes("html"); }
  override readonly language = html();

  pretty(source: string) {
    // DOMParser builds an inert document: no scripts run, nothing loads. Malformed markup comes out repaired; Raw shows the original.
    const document = new DOMParser().parseFromString(source, "text/html");
    // DOMParser always adds <html>/<head>/<body>; a fragment prints without them.
    if (/<html[\s>]/i.test(source)) return printMarkup([document.documentElement], HTML_RULES, document.doctype ? `<!DOCTYPE ${document.doctype.name}>` : "");
    return printMarkup([...Array.from(document.head.childNodes), ...Array.from(document.body.childNodes)], HTML_RULES);
  }

  render(source: string, url?: string) {
    // No scripts, forms or popups. allow-same-origin only lets Hurli listen for link clicks in the frame; with scripts
    // blocked the page itself can't use it. inertHtml stops the network loads and in-frame navigation the sandbox allows.
    return <iframe title="Rendered HTML response" sandbox="allow-same-origin" srcDoc={inertHtml(source)} className="response-html" onLoad={(event) => openLinksInBrowser(event.currentTarget, url)} />;
  }
}

/** A click on a link in rendered HTML opens it in the default browser instead of the refused popup; a link to a
 *  #fragment of the page itself scrolls there. */
function openLinksInBrowser(frame: HTMLIFrameElement, page?: string) {
  const document = frame.contentDocument;
  document?.addEventListener("click", (event) => {
    const link = (event.target as Element | null)?.closest?.("a[href], area[href]");
    if (!link) return;
    event.preventDefault();
    const href = link.getAttribute("href")!.trim();
    if (href.startsWith("#")) return void (document.getElementById(href.slice(1)) ?? document.getElementsByName(href.slice(1))[0])?.scrollIntoView();
    const url = externalLink(event.target, page);
    if (url) void openUrl(url);
  });
}

/**
 * The address a click in rendered HTML opens: http(s) links only. A relative one resolves like a browser would: against
 * the page's own <base href>, itself against `page` (the request's URL); without `page` it opens nothing.
 */
export function externalLink(target: EventTarget | null, page?: string): string | null {
  const link = (target as Element | null)?.closest?.("a[href], area[href]");
  const href = link?.getAttribute("href")?.trim();
  if (!href) return null;
  try {
    const declared = link!.ownerDocument.querySelector("base[href]")?.getAttribute("href")?.trim();
    const base = page ? new URL(declared ?? "", page) : declared;
    const url = new URL(href, base);
    return url.protocol === "http:" || url.protocol === "https:" ? url.href : null;
  } catch {
    return null;
  }
}

/** Nothing in a rendered response may reach the network: inline styles and data: images only. */
const RENDER_POLICY = "default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; media-src data:";

/**
 * Prepares response HTML for the sandboxed frame. A sandbox still lets the page load images, styles and fonts from
 * anywhere (tracking pixels, your IP address) and navigate its own frame when a link is clicked. This puts a
 * Content-Security-Policy first in <head>, which the page can't loosen, and sends every link to a new window, which
 * the sandbox refuses because popups aren't allowed. Parsing with DOMParser is inert and matches how the frame
 * would parse the markup anyway; the doctype is kept so the page renders in the same mode.
 */
export function inertHtml(source: string): string {
  const document = new DOMParser().parseFromString(source, "text/html");
  // An explicit target (_self, _parent, a frame name) would beat <base target>. Refresh redirects go too.
  // Both run before Hurli's own tags are added, so those survive.
  document.querySelectorAll("[target]").forEach((element) => element.removeAttribute("target"));
  document.querySelectorAll("meta[http-equiv]").forEach((meta) => { if (meta.getAttribute("http-equiv")?.toLowerCase() === "refresh") meta.remove(); });
  const policy = document.createElement("meta");
  policy.httpEquiv = "Content-Security-Policy";
  policy.content = RENDER_POLICY;
  const base = document.createElement("base");
  base.target = "_blank";
  document.head.prepend(policy, base);
  return (document.doctype ? `<!DOCTYPE ${document.doctype.name}>` : "") + document.documentElement.outerHTML;
}

export class XmlRenderer extends ResponseRenderer {
  readonly label = "XML";
  accepts(type: string) { return type.includes("xml"); }
  override readonly language = xml();

  pretty(source: string) {
    const document = new DOMParser().parseFromString(source, "application/xml");
    if (document.getElementsByTagName("parsererror").length) return null;
    const declaration = source.match(/^\s*(<\?xml[^?]*\?>)/)?.[1] ?? "";
    return printMarkup(Array.from(document.childNodes), XML_RULES, declaration);
  }
}

/**
 * SVG: XML that also renders. As an <img> it runs no scripts and loads nothing from the network (SVG-as-image rules),
 * so it needs none of the HTML frame's sanitizing.
 */
export class SvgRenderer extends XmlRenderer {
  override accepts(type: string) { return type.includes("svg"); }

  override render(source: string) {
    const url = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(source)}`;
    return <ImagePreview key={url} url={url} type="image/svg+xml" size={new TextEncoder().encode(source).length} />;
  }
}

/** Anything else: shown as-is, so there is nothing to pick. */
export class PlainRenderer extends ResponseRenderer {
  readonly label = "Text";
  accepts() { return true; }
  pretty() { return null; }
  override get formats() { return []; }
}

// Order matters: application/xhtml+xml is HTML, and image/svg+xml is SVG, not plain XML.
const RENDERERS: ResponseRenderer[] = [new JsonRenderer(), new HtmlRenderer(), new SvgRenderer(), new XmlRenderer()];
const PLAIN = new PlainRenderer();

interface MarkupRules { html: boolean; void: Set<string>; verbatim: Set<string> }
const HTML_RULES: MarkupRules = {
  html: true,
  void: new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "source", "track", "wbr"]),
  verbatim: new Set(["pre", "textarea", "script", "style"]),
};
const XML_RULES: MarkupRules = { html: false, void: new Set(), verbatim: new Set() };

const escapeText = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const collapse = (text: string | null) => (text ?? "").replace(/\s+/g, " ").trim();

/** Prints parsed nodes two spaces per level; short text-only elements stay on one line. */
function printMarkup(nodes: Node[], rules: MarkupRules, prologue = ""): string {
  const lines = prologue ? [prologue] : [];
  const walk = (node: Node, depth: number) => {
    const pad = "  ".repeat(depth);
    if (node.nodeType === Node.TEXT_NODE) {
      const text = collapse(node.textContent);
      if (text) lines.push(pad + escapeText(text));
    } else if (node.nodeType === Node.CDATA_SECTION_NODE) lines.push(`${pad}<![CDATA[${node.textContent}]]>`);
    else if (node.nodeType === Node.COMMENT_NODE) lines.push(`${pad}<!--${node.textContent}-->`);
    else if (node.nodeType === Node.PROCESSING_INSTRUCTION_NODE) lines.push(`${pad}<?${(node as ProcessingInstruction).target} ${node.textContent}?>`);
    else if (node.nodeType === Node.ELEMENT_NODE) {
      const element = node as Element;
      const tag = rules.html ? element.tagName.toLowerCase() : element.tagName;
      const open = `<${tag}${Array.from(element.attributes, (a) => ` ${a.name}="${a.value.replace(/&/g, "&amp;").replace(/"/g, "&quot;")}"`).join("")}`;
      const only = element.childNodes.length === 1 ? element.firstChild : null;
      if (rules.void.has(tag)) lines.push(`${pad}${open}>`);
      else if (!element.childNodes.length) lines.push(rules.html ? `${pad}${open}></${tag}>` : `${pad}${open}/>`);
      else if (rules.verbatim.has(tag)) lines.push(`${pad}${open}>${element.innerHTML}</${tag}>`);
      else if (only?.nodeType === Node.TEXT_NODE && collapse(only.textContent).length <= 80) {
        lines.push(`${pad}${open}>${escapeText(collapse(only.textContent))}</${tag}>`);
      } else {
        lines.push(`${pad}${open}>`);
        element.childNodes.forEach((child) => walk(child, depth + 1));
        lines.push(`${pad}</${tag}>`);
      }
    }
  };
  nodes.forEach((node) => walk(node, 0));
  return lines.join("\n");
}
