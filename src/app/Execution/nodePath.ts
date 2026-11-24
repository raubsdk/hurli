import type { SyntaxNode, Tree } from "@lezer/common";

/** Reads the source text between two offsets (CodeMirror's `doc.sliceString`, or `string.slice`). */
type Read = (from: number, to: number) => string;

/**
 * XPath to the element around `pos` in an XML or HTML syntax tree, like browser devtools: by default from the nearest
 * ancestor with an id (Copy XPath), or from the root with `full` (Copy full XPath). Null outside any element.
 * HTML without an <html> root gets /html/body in front, as Hurl's (libxml2) and browsers' parsers add them.
 * ponytail: elements in a fragment's head (<title>, <meta>) still get /html/body; namespaced XML gets no prefixes.
 */
export function xpath(tree: Tree, read: Read, pos: number, { html = false, full = false } = {}): string | null {
  const element = enclosingElement(tree, pos);
  if (!element) return null;
  const name = (node: SyntaxNode) => {
    const tag = node.firstChild?.getChild("TagName");
    return tag ? (html ? read(tag.from, tag.to).toLowerCase() : read(tag.from, tag.to)) : null;
  };
  const steps: string[] = [];
  for (let node: SyntaxNode | null = element; node?.name === "Element"; node = node.parent) {
    const tag = name(node);
    if (!tag) return null; // unparseable tag
    const id = full ? null : attribute(node.firstChild!, "id", read);
    if (id !== null) return [`//*[@id=${literal(id)}]`, ...steps].join("/");
    // A position only when the parent has more than one child of this name, as devtools does.
    const same = node.parent!.getChildren("Element").filter((sibling) => name(sibling) === tag);
    steps.unshift(same.length > 1 ? `${tag}[${same.findIndex((sibling) => sibling.from === node!.from) + 1}]` : tag);
  }
  if (html && steps[0] !== "html") steps.unshift("html", "body");
  return `/${steps.join("/")}`;
}

/**
 * A Hurl assert on the element around `pos` (short XPath): its text with whitespace collapsed as XPath's
 * normalize-space() does, or `exists` when that text is empty or longer than 200 characters.
 * ponytail: decodes the XML entities, &nbsp; and numeric references; other named HTML entities stay as written.
 */
export function xpathAssert(tree: Tree, read: Read, pos: number, { html = false } = {}): string | null {
  const element = enclosingElement(tree, pos);
  const path = xpath(tree, read, pos, { html });
  if (!element || !path) return null;
  let text = "";
  tree.iterate({ from: element.from, to: element.to, enter: (node) => {
    if (node.from < element.from || node.to > element.to) return;
    if (node.name === "Text") text += read(node.from, node.to);
    else if (node.name === "EntityReference" || node.name === "CharacterReference") text += decode(read(node.from, node.to));
  } });
  text = text.replace(/[ \t\r\n]+/g, " ").trim(); // XPath whitespace only; &nbsp; stays
  return text && text.length <= 200
    ? `xpath "${hurlString(`normalize-space(${path})`)}" == "${hurlString(text)}"`
    : `xpath "${hurlString(path)}" exists`;
}

/** JSONPath to the value around `pos` in a JSON syntax tree, in the bracket/dot form Hurl's jsonpath query accepts. */
export function jsonPath(tree: Tree, read: Read, pos: number): string | null {
  const path: string[] = [];
  for (let node: SyntaxNode | null = tree.resolveInner(pos, 1); node; node = node.parent) {
    if (node.name === "Property") {
      const key = node.getChild("PropertyName");
      if (!key) return null;
      let name: string;
      try { name = JSON.parse(read(key.from, key.to)); } catch { return null; }
      path.unshift(/^[A-Za-z_$][\w$]*$/.test(name) ? `.${name}` : `['${name.replace(/\\/g, "\\\\").replace(/'/g, "\\'")}']`);
    } else if (node.parent?.name === "Array" && !PUNCTUATION.has(node.name)) {
      let index = 0;
      for (let sibling = node.parent.firstChild; sibling && sibling.from < node.from; sibling = sibling.nextSibling) {
        if (!PUNCTUATION.has(sibling.name)) index++;
      }
      path.unshift(`[${index}]`);
    }
  }
  return `$${path.join("")}`;
}

/**
 * A Hurl assert on the value around `pos` (on a key, its value): equality for strings, numbers, booleans and null,
 * `count` for arrays, `exists` for objects.
 */
export function jsonAssert(tree: Tree, read: Read, pos: number): string | null {
  let value: SyntaxNode | null = null;
  for (let node: SyntaxNode | null = tree.resolveInner(pos, 1); node && !value; node = node.parent) {
    if (JSON_VALUES.has(node.name)) value = node;
    else if (node.name === "Property") value = node.lastChild;
  }
  value ??= tree.topNode.firstChild; // whitespace around the root value
  if (!value || !JSON_VALUES.has(value.name)) return null;
  const path = jsonPath(tree, read, value.from);
  if (!path) return null;
  const source = read(value.from, value.to);
  let predicate: string;
  if (value.name === "Object") predicate = "exists";
  else if (value.name === "Array") predicate = value.getChildren("⚠").length ? "exists" : `count == ${countValues(value)}`;
  else if (value.name === "String") {
    try { predicate = `== "${hurlString(JSON.parse(source))}"`; } catch { return null; }
  } else predicate = `== ${source}`; // number, true, false, null are written the same in Hurl
  return `jsonpath "${hurlString(path)}" ${predicate}`;
}

const JSON_VALUES = new Set(["Object", "Array", "String", "Number", "True", "False", "Null"]);
const PUNCTUATION = new Set(["[", "]", ",", "⚠"]);

function countValues(array: SyntaxNode): number {
  let count = 0;
  for (let child = array.firstChild; child; child = child.nextSibling) if (!PUNCTUATION.has(child.name)) count++;
  return count;
}

function enclosingElement(tree: Tree, pos: number): SyntaxNode | null {
  let node: SyntaxNode | null = tree.resolveInner(pos, 1);
  while (node && node.name !== "Element") node = node.parent;
  return node;
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: "\u00a0" };

function decode(reference: string): string {
  const numeric = /^&#(x?)([0-9a-f]+);?$/i.exec(reference);
  if (numeric) return String.fromCodePoint(parseInt(numeric[2], numeric[1] ? 16 : 10));
  return ENTITIES[reference.replace(/^&|;$/g, "")] ?? reference;
}

/**
 * The inside of a Hurl quoted string: backslash, quote and control characters escaped.
 * ponytail: "{{" in a value would still read as a Hurl template.
 */
function hurlString(value: string): string {
  return value
    .replace(/[\\"]/g, "\\$&")
    .replace(/\n/g, "\\n").replace(/\r/g, "\\r").replace(/\t/g, "\\t")
    .replace(/[\u0000-\u001f]/g, (char) => `\\u{${char.charCodeAt(0).toString(16)}}`);
}

function attribute(tag: SyntaxNode, wanted: string, read: Read): string | null {
  for (const attribute of tag.getChildren("Attribute")) {
    const key = attribute.getChild("AttributeName");
    const value = attribute.getChild("AttributeValue") ?? attribute.getChild("UnquotedAttributeValue");
    if (key && value && read(key.from, key.to) === wanted) return read(value.from, value.to).replace(/^(["'])([\s\S]*)\1$/, "$2");
  }
  return null;
}

/** An XPath string literal; values holding both quote kinds need concat(). */
function literal(value: string): string {
  if (!value.includes('"')) return `"${value}"`;
  if (!value.includes("'")) return `'${value}'`;
  return `concat(${value.split('"').map((part) => `"${part}"`).join(`, '"', `)})`;
}
