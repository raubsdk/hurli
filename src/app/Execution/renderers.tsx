import type { ReactNode } from "react";

export type BodyFormat = "rendered" | "pretty" | "raw";

/**
 * Turns a response body into something readable. Pick one with ResponseRenderer.for(contentType);
 * add a format by subclassing and listing it in RENDERERS.
 */
export abstract class ResponseRenderer {
  /** Shown in the format picker, e.g. "Pretty JSON". */
  abstract readonly label: string;
  /** Whether this renderer handles a lowercased Content-Type value (parameters included). */
  abstract accepts(contentType: string): boolean;
  /** Re-indented source, or null when it doesn't parse (e.g. a clipped preview); the pane then shows raw. */
  abstract pretty(source: string): string | null;

  raw(source: string): string {
    return source;
  }

  /** A live view of the body, for formats that have one. */
  render?(source: string): ReactNode;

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

  pretty(source: string) {
    // DOMParser builds an inert document: no scripts run, nothing loads. Malformed markup comes out repaired; Raw shows the original.
    const document = new DOMParser().parseFromString(source, "text/html");
    // DOMParser always adds <html>/<head>/<body>; a fragment prints without them.
    if (/<html[\s>]/i.test(source)) return printMarkup([document.documentElement], HTML_RULES, document.doctype ? `<!DOCTYPE ${document.doctype.name}>` : "");
    return printMarkup([...Array.from(document.head.childNodes), ...Array.from(document.body.childNodes)], HTML_RULES);
  }

  render(source: string) {
    // sandbox="": no scripts, forms, popups or same-origin access to Hurli; the page can only be looked at.
    return <iframe title="Rendered HTML response" sandbox="" srcDoc={source} className="response-html" />;
  }
}

export class XmlRenderer extends ResponseRenderer {
  readonly label = "XML";
  accepts(type: string) { return type.includes("xml"); }

  pretty(source: string) {
    const document = new DOMParser().parseFromString(source, "application/xml");
    if (document.getElementsByTagName("parsererror").length) return null;
    const declaration = source.match(/^\s*(<\?xml[^?]*\?>)/)?.[1] ?? "";
    return printMarkup(Array.from(document.childNodes), XML_RULES, declaration);
  }
}

/** Anything else: shown as-is, so there is nothing to pick. */
export class PlainRenderer extends ResponseRenderer {
  readonly label = "Text";
  accepts() { return true; }
  pretty() { return null; }
  override get formats() { return []; }
}

// Order matters: application/xhtml+xml is HTML, not XML.
const RENDERERS: ResponseRenderer[] = [new JsonRenderer(), new HtmlRenderer(), new XmlRenderer()];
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
