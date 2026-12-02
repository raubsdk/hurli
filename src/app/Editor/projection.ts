import type { Node } from "web-tree-sitter";
import type { ValueKind } from "./asserts";

/**
 * The visual editor's view of a Hurl file: where each request's method, URL, headers and query params sit in the
 * source, derived from the tree-sitter tree for one document version. Nothing here is ever saved; edits are made to
 * the source text (see patches.ts). Offsets are UTF-16 positions in the document's LF-joined text, which are also
 * CodeMirror document positions.
 */
export interface Span {
  from: number;
  to: number;
}

/** A single-line value as written, trimmed of surrounding spaces. `prefix` goes before text written into an empty
 *  field: " " after a header's colon, "=" after a URL param with no value. */
export interface Field extends Span {
  text: string;
  prefix?: string;
}

/** A `key=value` pair in the URL's query string. `pair` covers both parts, without the "&" between pairs. */
export interface UrlParam {
  pair: Span;
  key: Field;
  value: Field;
}

/**
 * One `key: value` line. `line` covers the whole line and its line break, for removal. A disabled row is the same
 * line commented out with Hurli's own marker, `#~ key: value` (DISABLED), so plain `#` comments are never read as rows.
 */
export interface Row {
  line: Span;
  key: Field;
  value: Field;
  enabled: boolean;
  /** A capture's query and filters, for the pickers it shares with assertions; absent on other rows and disabled lines. */
  query?: QueryParts | null;
}

/** Hurli's marker for a disabled header or param line; nothing else writes it. */
export const DISABLED = "#~ ";

/**
 * A request body. "fenced" is a ``` multiline string (its `lang`, e.g. "json", "graphql" or ""): `content` is the text
 * between the fences, opaque to the grammar, so editing it can't break parsing. "json" is a raw JSON value. "other"
 * (one-line strings, file, base64, hex, raw XML) is shown, not edited.
 */
export interface Body {
  kind: "fenced" | "json" | "other";
  /** The whole body with its line break, for removal. */
  span: Span;
  /** The editable text: between the fences (without their last line break), or the JSON value. */
  content: Field;
  lang: string;
  /** The language word after the opening ```, or where it goes. */
  langSpan: Span;
}

/** A query or filter argument: its content without delimiters ("quoted" `"…"`, "regex" `/…/`, or a bare "plain"
 *  integer or certificate attribute). Escapes show as written. */
export interface Arg extends Field {
  delim: "quoted" | "regex" | "plain";
}

/** A query or a filter: its name token and arguments; `span` covers both, for replacing or removing it. */
export interface AssertPart {
  name: string;
  span: Span;
  args: Arg[];
}

/** A predicate value: its kind ("other" for ``` and `backtick` strings, shown but not edited), the whole value, and
 *  the editable content inside its delimiters. */
export interface AssertValue {
  kind: ValueKind | "other";
  span: Span;
  content: Field;
}

/** A query and its filters: the start of an assertion, or a capture's value. */
export interface QueryParts {
  query: AssertPart;
  filters: AssertPart[];
}

export interface AssertParts extends QueryParts {
  /** The `not` token, when there is one. */
  not: Span | null;
  /** `name` is the operator (`==`, `contains`, `exists`…); `span` its token; `func` the operator with its value. */
  predicate: { name: string; span: Span; func: Span; value: AssertValue | null };
}

/** One `[Asserts]` line. `parts` is null for a disabled line that doesn't read as an assertion (shown as text). */
export interface Assertion {
  line: Span;
  enabled: boolean;
  /** Where the assertion's text starts: the line's start, or after the `#~ ` marker. */
  start: number;
  text: string;
  parts: AssertParts | null;
}

export interface EntryProjection {
  index: number;
  /** The entry's source, for "Edit in Raw". */
  range: Span;
  method: Field | null;
  url: Field | null;
  headers: Row[];
  params: Row[];
  /** The `[Query]` / `[QueryStringParams]` section, when the request has one. */
  paramsSection: Span | null;
  /** `[Form]` / `[FormParams]` rows: a form body (Hurl sends it urlencoded). */
  form: Row[];
  /** The form section from its header line to where the next part starts, disabled rows included, for removal. */
  formSection: Span | null;
  /** `[Multipart]` / `[MultipartFormData]` rows; a file part's value is its `file,path; type` text. */
  multipart: Row[];
  multipartSection: Span | null;
  /** Where a new header line goes: after the last header, or after the URL line. */
  headerInsert: number;
  body: Body | null;
  /** Where a new body goes: the end of the request (after its headers and sections). */
  bodyInsert: number;
  /** `[Captures]` rows (`name: query filters`); the value is the query and its filters, as written. */
  captures: Row[];
  capturesSection: Span | null;
  /** The response (`HTTP …` and its sections), when the entry has one. */
  response: Span | null;
  /** Where a new `[Captures]` section goes in an existing response: after its status line and headers, before any
   *  other section (Hurl requires captures before asserts). */
  captureInsert: number;
  /** The `[BasicAuth]` section from its header line to where the next part starts (for removal), with its rows,
   *  disabled ones included (Hurl takes one `user: password` line). */
  basicAuth: { section: Span; rows: Row[] } | null;
  /** The `[Options]` section from its header line to where the next part starts, with its `name: value` lines,
   *  disabled ones included (auth reads `user` and the `digest` / `ntlm` / `negotiate` switches). */
  options: { section: Span; rows: Row[] } | null;
  /** `[Asserts]` lines, disabled ones included. */
  asserts: Assertion[];
  assertsSection: Span | null;
  /** Where a new `[Asserts]` goes in an existing response: at its end (Hurl wants asserts after captures). */
  assertInsert: number;
  /** The expected status on the `HTTP` line (`200`, `*`), when the entry has a response. */
  status: Field | null;
  /** Query pairs written in the URL itself, with their spans inside it. */
  urlParams: UrlParam[];
  /** Where the URL's "?" is, when it has a query string. */
  queryStart: number | null;
  /** False when the request can't be edited visually; `reason` says why. */
  editable: boolean;
  /** Not in the file yet: the empty form shown when a file has no requests (see VisualRequestEditor). */
  draft?: boolean;
  reason?: string;
}

const lineEnd = (source: string, position: number) => {
  const end = source.indexOf("\n", position);
  return end < 0 ? source.length : end + 1;
};
const lineStart = (source: string, position: number) => source.lastIndexOf("\n", position - 1) + 1;

/** A node's text without the spaces the grammar includes around values (" value  # comment"). */
function field(node: Node, source: string): Field {
  const raw = source.slice(node.startIndex, node.endIndex);
  const lead = raw.length - raw.trimStart().length;
  const text = raw.trim();
  return { from: node.startIndex + lead, to: node.startIndex + lead + text.length, text };
}

function row(keyValue: Node, source: string): Row | null {
  const key = keyValue.namedChildren.find((child) => child?.type === "key_string");
  if (!key) return null;
  const value = keyValue.namedChildren.find((child) => child?.type === "value_string");
  const start = lineStart(source, keyValue.startIndex);
  return {
    line: { from: start, to: lineEnd(source, keyValue.endIndex) },
    key: field(key, source),
    value: value ? field(value, source) : { from: keyValue.endIndex, to: keyValue.endIndex, text: "", prefix: " " },
    enabled: true,
  };
}

/** Disabled rows (`#~ key: value` lines) between `from` and `to`, read from the text: the grammar sees only comments.
 *  The key runs to the first ":" not escaped as "\\:"; spaces around the key and value aren't part of either. */
function disabledRows(source: string, from: number, to: number): Row[] {
  const rows: Row[] = [];
  const isSpace = (char: string) => char === " " || char === "\t";
  for (let start = from; start < to && start < source.length; start = lineEnd(source, start)) {
    const breakAt = source.indexOf("\n", start);
    const end = breakAt < 0 ? source.length : breakAt;
    if (!source.startsWith("#~", start)) continue;
    let keyFrom = start + 2;
    while (keyFrom < end && isSpace(source[keyFrom])) keyFrom++;
    let colon = keyFrom;
    while (colon < end && source[colon] !== ":") colon += source[colon] === "\\" ? 2 : 1;
    if (colon >= end) continue; // not "key: value": an ordinary #~ comment
    let keyTo = colon;
    while (keyTo > keyFrom && isSpace(source[keyTo - 1])) keyTo--;
    if (keyTo === keyFrom) continue;
    let valueFrom = colon + 1;
    while (valueFrom < end && isSpace(source[valueFrom])) valueFrom++;
    let valueTo = end;
    while (valueTo > valueFrom && isSpace(source[valueTo - 1])) valueTo--;
    rows.push({
      line: { from: start, to: lineEnd(source, start) },
      key: { from: keyFrom, to: keyTo, text: source.slice(keyFrom, keyTo) },
      value: valueTo > valueFrom ? { from: valueFrom, to: valueTo, text: source.slice(valueFrom, valueTo) } : { from: colon + 1, to: colon + 1, text: "", prefix: " " },
      enabled: false,
    });
  }
  return rows;
}

const byLine = (a: { line: Span }, b: { line: Span }) => a.line.from - b.line.from;

const isComment = (line: string) => { const text = line.trim(); return text.startsWith("#") && !text.startsWith("#~"); };

/**
 * `end` moved back over the blank lines and plain `#` comment lines above it (with `blank` false, over comment lines
 * only). A request's node runs over the blank lines after it and the comment heading the next request; sections end,
 * and new lines go, above those. `#~` lines are disabled rows and stay.
 */
export function beforeTrailing(source: string, end: number, blank = true): number {
  let at = end;
  while (at > 0) {
    // The line ending at `at`. (lastIndexOf clamps a negative start to 0, so the first line needs its own case.)
    const from = at < 2 ? 0 : source.lastIndexOf("\n", at - 2) + 1;
    const line = source.slice(from, at);
    if (!isComment(line) && !(blank && !line.trim())) break;
    at = from;
  }
  return at;
}

/** A capture line: `name: query filters…`. Its value runs from the query to the last token before any comment. */
function captureRow(capture: Node, source: string): Row | null {
  const key = capture.namedChildren.find((child) => child?.type === "key_string");
  const query = capture.namedChildren.find((child) => child?.type === "query");
  if (!key || !query) return null;
  const to = Math.max(...capture.children.filter((child): child is Node => !!child && child.type !== "comment" && child.startIndex >= query.startIndex && !!child.text.trim()).map((child) => child.endIndex));
  const name = query.namedChildren[0];
  return {
    line: { from: lineStart(source, capture.startIndex), to: lineEnd(source, to) },
    key: field(key, source),
    value: { from: query.startIndex, to, text: source.slice(query.startIndex, to) },
    enabled: true,
    query: name ? { query: part(name, source), filters: filtersOf(capture, source) } : null,
  };
}

/** The `filter` children of an assert or capture node, in order. */
function filtersOf(node: Node, source: string): AssertPart[] {
  return node.namedChildren.filter((child): child is Node => child?.type === "filter" && !!child.namedChildren[0]).map((filter) => part(filter.namedChildren[0]!, source));
}

/** A query/filter argument node's content, inside its delimiters. */
function arg(node: Node, source: string): Arg | null {
  const inner = (delim: Arg["delim"]): Arg => ({ from: node.startIndex + 1, to: node.endIndex - 1, text: source.slice(node.startIndex + 1, node.endIndex - 1), delim });
  if (node.type === "quoted_string") return inner("quoted");
  if (node.type === "regex") return inner("regex");
  if (node.type === "integer" || node.type === "certificate_attribute") return { from: node.startIndex, to: node.endIndex, text: node.text, delim: "plain" };
  return null;
}

/** A query (`*_query`, or `simple_query` whose child is the name) or filter (`*_filter`) node. */
function part(node: Node, source: string): AssertPart {
  const name = node.children[0]!;
  return {
    name: name.text, span: { from: node.startIndex, to: node.endIndex },
    args: node.children.slice(1).map((child) => (child ? arg(child, source) : null)).filter((value): value is Arg => !!value),
  };
}

// Delimiters around each value kind's content: `"…"`, `/…/`, `{{…}}`, `hex,…;`, `base64,…;`, `file,…;`.
const VALUES: Record<string, [ValueKind, number, number]> = {
  quoted_string: ["string", 1, 1], regex: ["regex", 1, 1], template: ["variable", 2, 2], integer: ["number", 0, 0], float: ["number", 0, 0],
  boolean: ["boolean", 0, 0], null: ["null", 0, 0], oneline_hex: ["hex", 4, 1], oneline_base64: ["base64", 7, 1], oneline_file: ["file", 5, 1],
};

/** The parts of an `assert` node: query, filters, `not`, operator and value. */
export function assertParts(node: Node, source: string): AssertParts | null {
  const query = node.namedChildren.find((child) => child?.type === "query")?.namedChildren[0];
  const predicate = node.namedChildren.find((child) => child?.type === "predicate");
  const func = predicate?.namedChildren.find((child) => child?.type === "predicate_func");
  const operator = func?.namedChildren[0];
  if (!query || !predicate || !func || !operator) return null;
  const notNode = predicate.children.find((child) => child?.type === "not") ?? null;
  // The value follows the operator: under predicate_value (`null` is an anonymous token there), or on its own (`> 2`).
  const after = operator.children[1] ?? null;
  const valueNode = after?.type === "predicate_value" ? after.children[0] ?? null : after;
  let value: AssertValue | null = null;
  if (valueNode) {
    const [kind, open, close] = VALUES[valueNode.type] ?? (["other", 0, 0] as const);
    // `{{ name }}`: the name without the spaces inside the braces.
    const inner = source.slice(valueNode.startIndex + open, valueNode.endIndex - close);
    const lead = kind === "variable" ? inner.length - inner.trimStart().length : 0;
    const text = kind === "variable" ? inner.trim() : inner;
    const from = valueNode.startIndex + open + lead;
    value = { kind, span: { from: valueNode.startIndex, to: valueNode.endIndex }, content: { from, to: from + text.length, text } };
  }
  return {
    query: part(query, source),
    filters: filtersOf(node, source),
    not: notNode ? { from: notNode.startIndex, to: notNode.endIndex } : null,
    predicate: { name: operator.children[0]!.text, span: { from: operator.children[0]!.startIndex, to: operator.children[0]!.endIndex }, func: { from: func.startIndex, to: func.endIndex }, value },
  };
}

/** Moves every span in `value` by `by`: parts read from a separate parse of one line, placed back in the document. */
export const shift = <T>(value: T, by: number): T => JSON.parse(JSON.stringify(value), (key, field) => ((key === "from" || key === "to") && typeof field === "number" ? field + by : field));

/** Reads one assertion's text on its own (see HurlParser.project); offsets are relative to `text`. */
export type ParseAssert = (text: string) => AssertParts | null;

/** `[Asserts]` lines between `from` and `to`: the grammar's asserts, and `#~` lines read through `parseAssert`. */
function assertRows(nodes: Node[], source: string, from: number, to: number, parseAssert?: ParseAssert): Assertion[] {
  const rows: Assertion[] = nodes.map((node) => {
    const parts = assertParts(node, source);
    const end = parts ? parts.predicate.func.to : node.endIndex;
    return { line: { from: lineStart(source, node.startIndex), to: lineEnd(source, end) }, enabled: true, start: node.startIndex, text: source.slice(node.startIndex, end), parts };
  });
  for (let start = from; start < to && start < source.length; start = lineEnd(source, start)) {
    if (!source.startsWith("#~", start)) continue;
    const breakAt = source.indexOf("\n", start);
    const end = breakAt < 0 ? source.length : breakAt;
    let textFrom = start + 2;
    while (textFrom < end && (source[textFrom] === " " || source[textFrom] === "\t")) textFrom++;
    const text = source.slice(textFrom, end).trimEnd();
    if (!text) continue;
    const parts = parseAssert?.(text) ?? null;
    rows.push({ line: { from: start, to: lineEnd(source, start) }, enabled: false, start: textFrom, text, parts: parts && shift(parts, textFrom) });
  }
  return rows.sort(byLine);
}

function body(node: Node, source: string): Body {
  const value = node.namedChildren[0]?.namedChildren[0] ?? null; // body › bytes › (multiline_string | json_value | …)
  const span = { from: node.startIndex, to: node.endIndex };
  if (value?.type === "multiline_string") {
    const open = lineEnd(source, value.startIndex); // after the "```lang" line
    const close = value.endIndex - 3; // the closing ```
    const raw = source.slice(open, Math.max(open, close));
    const text = raw.endsWith("\n") ? raw.slice(0, -1) : raw;
    const lang = value.namedChildren.find((child) => child?.type === "multiline_string_type");
    return {
      kind: "fenced", span, lang: lang?.text ?? "",
      content: { from: open, to: open + text.length, text },
      langSpan: lang ? { from: lang.startIndex, to: lang.endIndex } : { from: value.startIndex + 3, to: value.startIndex + 3 },
    };
  }
  const target = value ?? node;
  const content = { from: target.startIndex, to: target.endIndex, text: source.slice(target.startIndex, target.endIndex) };
  return { kind: value?.type === "json_value" ? "json" : "other", span, lang: "", content, langSpan: { from: span.from, to: span.from } };
}

/** The URL's query pairs with absolute spans: after the first "?", up to any "#", split on "&". Empty pairs skipped. */
function urlParams(url: Field): { queryStart: number | null; params: UrlParam[] } {
  const question = url.text.indexOf("?");
  if (question < 0) return { queryStart: null, params: [] };
  const hash = url.text.indexOf("#", question);
  const end = hash < 0 ? url.text.length : hash;
  const params: UrlParam[] = [];
  let start = question + 1;
  while (start <= end) {
    const amp = url.text.indexOf("&", start);
    const stop = amp < 0 || amp > end ? end : amp;
    if (stop > start) {
      const text = url.text.slice(start, stop);
      const equals = text.indexOf("=");
      const at = url.from + start;
      const keyEnd = equals < 0 ? text.length : equals;
      params.push({
        pair: { from: at, to: at + text.length },
        key: { from: at, to: at + keyEnd, text: text.slice(0, keyEnd) },
        value: equals < 0
          ? { from: at + text.length, to: at + text.length, text: "", prefix: "=" }
          : { from: at + equals + 1, to: at + text.length, text: text.slice(equals + 1) },
      });
    }
    start = stop + 1;
  }
  return { queryStart: url.from + question, params };
}

/**
 * Where each request starts: a line opening with a method and URL, outside fenced bodies (`HTTP 200` is a response).
 * HurlParser parses each request on its own, so a syntax error in one can't make the grammar misread the others.
 * ponytail: a raw (unfenced) body line like "GET x" would read as a request; fence such bodies.
 */
// A method and URL, a method alone (being typed), or a common method in the wrong case: each still starts its own card,
// so a broken request line locks only that request.
const isRequestLine = (line: string) => !/^[ \t]*HTTP[ \t/]/.test(line)
  && (/^[ \t]*[A-Z]+(?:[ \t]+\S|[ \t]*$)/.test(line) || /^[ \t]*(?:get|post|put|patch|delete|head|options)[ \t]+\S/i.test(line));

/** A card for request text the grammar couldn't read as a request at all: read-only, its first line as method and URL. */
export function unreadable(source: string, from: number, to: number, index: number): EntryProjection {
  const first = source.slice(from, lineEnd(source, from)).trim();
  const space = first.search(/\s/);
  const method = space < 0 ? first : first.slice(0, space);
  const url = space < 0 ? "" : first.slice(space).trim();
  return {
    index, range: { from, to }, method: { from, to: from, text: method }, url: { from, to: from, text: url },
    headers: [], params: [], paramsSection: null, form: [], formSection: null, multipart: [], multipartSection: null,
    headerInsert: to, body: null, bodyInsert: to, captures: [], capturesSection: null, response: null, captureInsert: to,
    basicAuth: null, options: null, asserts: [], assertsSection: null, assertInsert: to, status: null, urlParams: [], queryStart: null, editable: false, reason: "This request has a syntax error. Fix it in Raw.",
  };
}

export function requestStarts(source: string): number[] {
  const starts: number[] = [];
  let fenced = false;
  let at = 0;
  for (const line of source.split("\n")) {
    if (/^[ \t]*```/.test(line) && !/^[ \t]*```.*```/.test(line)) fenced = !fenced;
    else if (!fenced && isRequestLine(line)) starts.push(at);
    at += line.length + 1;
  }
  return starts;
}

/** Projects every entry of one request's parse (see HurlParser.project). Any syntax error makes them read-only:
 *  the grammar's recovery can misread lines around an error, so nothing in that parse is trusted. */
export function project(root: Node, source: string, parseAssert?: ParseAssert): EntryProjection[] {
  const entries = root.namedChildren.filter((node): node is Node => node?.type === "entry");
  return entries.map((entry, index) => {
    const request = entry.namedChildren.find((child) => child?.type === "request") ?? null;
    const method = request?.namedChildren.find((child) => child?.type === "method") ?? null;
    const url = request?.namedChildren.find((child) => child?.type === "value_string") ?? null;
    const headerNodes = request?.namedChildren.filter((child): child is Node => child?.type === "header") ?? [];
    const sections = request?.namedChildren.filter((child): child is Node => child?.type === "request_section") ?? [];
    const query = sections.map((section) => section.namedChildren.find((child) => child?.type === "query_string_params_section")).find(Boolean) ?? null;
    const urlField = url ? field(url, source) : null;
    const bodyNode = request?.namedChildren.find((child) => child?.type === "body") ?? null;
    // Disabled rows sit where comments can: the headers run from the URL's line to the first section (or the response,
    // or the entry's end); a params section runs from its "[Query]" line to the next section (or the same).
    const response = entry.namedChildren.find((child) => child?.type === "response") ?? null;
    const requestEnd = response?.startIndex ?? entry.endIndex;
    // (A body ends both runs: "#~" lines inside a body are its text, not rows.)
    const headersEnd = sections[0]?.startIndex ?? bodyNode?.startIndex ?? requestEnd;
    const querySection = sections.find((section) => section.namedChildren.some((child) => child?.type === "query_string_params_section")) ?? null;
    const queryEnd = querySection ? sections.find((section) => section.startIndex > querySection.startIndex)?.startIndex ?? bodyNode?.startIndex ?? requestEnd : requestEnd;
    const headers = [
      ...headerNodes.map((header) => header.namedChildren.find((child) => child?.type === "key_value")).flatMap((kv) => (kv ? [row(kv, source)] : [])).filter((value): value is Row => !!value),
      ...(urlField ? disabledRows(source, lineEnd(source, urlField.to), headersEnd) : []),
    ].sort(byLine);
    const params = [
      ...(query?.namedChildren ?? []).filter((child): child is Node => child?.type === "key_value").map((kv) => row(kv, source)).filter((value): value is Row => !!value),
      ...(query ? disabledRows(source, lineEnd(source, query.startIndex), queryEnd) : []),
    ].sort(byLine);
    // [Form] and [Multipart]: rows with their disabled lines, and the section from its header line to where the next
    // part starts, for removal.
    const bodySection = (type: string, rowOf: (child: Node) => Row | null) => {
      const section = sections.find((candidate) => candidate.namedChildren.some((child) => child?.type === type)) ?? null;
      if (!section) return { rows: [], span: null };
      const node = section.namedChildren.find((child) => child?.type === type);
      const end = beforeTrailing(source, sections.find((candidate) => candidate.startIndex > section.startIndex)?.startIndex ?? bodyNode?.startIndex ?? requestEnd);
      const rows = [
        ...(node?.namedChildren ?? []).filter((child): child is Node => !!child && child.type !== "comment").map(rowOf).filter((value): value is Row => !!value),
        ...disabledRows(source, lineEnd(source, section.startIndex), end),
      ].sort(byLine);
      return { rows, span: { from: lineStart(source, section.startIndex), to: end } };
    };
    const form = bodySection("form_params_section", (child) => (child.type === "key_value" ? row(child, source) : null));
    // A multipart param is `name: value` or `name: file,path; type`; a file's value is its whole `file,…` text.
    const multipart = bodySection("multipart_form_data_section", (child) => {
      const param = child.namedChildren[0];
      if (param?.type === "key_value") return row(param, source);
      const key = param?.namedChildren.find((part) => part?.type === "key_string");
      const file = param?.namedChildren.find((part) => part?.type === "file_value");
      if (!param || !key || !file) return null;
      const value = field(file, source);
      return { line: { from: lineStart(source, param.startIndex), to: lineEnd(source, value.to) }, key: field(key, source), value, enabled: true };
    });
    const basicAuth = bodySection("basic_auth_section", (child) => (child.type === "key_value" ? row(child, source) : null));
    const options = bodySection("options_section", (child) => {
      const option = child.type === "option" ? child.namedChildren[0] : null;
      const [key, value] = option?.namedChildren ?? [];
      if (!option || !key) return null;
      return {
        line: { from: lineStart(source, option.startIndex), to: lineEnd(source, option.endIndex) },
        key: field(key, source),
        value: value ? field(value, source) : { from: option.endIndex, to: option.endIndex, text: "", prefix: " " },
        enabled: true,
      };
    });
    // Captures sit in the response; disabled ones run from the "[Captures]" line to the next section or the response's end.
    const responseSections = response?.namedChildren.filter((child): child is Node => child?.type === "response_section") ?? [];
    const capturesSection = responseSections.find((section) => section.namedChildren.some((child) => child?.type === "captures_section")) ?? null;
    const capturesNode = capturesSection?.namedChildren.find((child) => child?.type === "captures_section") ?? null;
    const capturesEnd = capturesSection ? responseSections.find((section) => section.startIndex > capturesSection.startIndex)?.startIndex ?? response!.endIndex : 0;
    const captures = capturesSection ? [
      ...(capturesNode?.namedChildren ?? []).filter((child): child is Node => child?.type === "capture").map((capture) => captureRow(capture, source)).filter((value): value is Row => !!value),
      ...disabledRows(source, lineEnd(source, capturesSection.startIndex), capturesEnd),
    ].sort(byLine) : [];
    // Asserts, like captures: disabled lines run from the "[Asserts]" line to the next section or the response's end.
    const assertsSection = responseSections.find((section) => section.namedChildren.some((child) => child?.type === "asserts_section")) ?? null;
    const assertsNode = assertsSection?.namedChildren.find((child) => child?.type === "asserts_section") ?? null;
    const assertsEnd = assertsSection ? responseSections.find((section) => section.startIndex > assertsSection.startIndex)?.startIndex ?? response!.endIndex : 0;
    const asserts = assertsSection
      ? assertRows((assertsNode?.namedChildren ?? []).filter((child): child is Node => child?.type === "assert"), source, lineEnd(source, assertsSection.startIndex), assertsEnd, parseAssert)
      : [];
    const status = response?.namedChildren.find((child) => child?.type === "status") ?? null;
    const lastResponseHeader = response?.namedChildren.filter((child) => child?.type === "header").pop() ?? null;
    const inUrl = urlField ? urlParams(urlField) : { queryStart: null, params: [] };
    const lastHeader = headers[headers.length - 1];
    const projection: EntryProjection = {
      index,
      range: { from: entry.startIndex, to: entry.endIndex },
      method: method ? field(method, source) : null,
      url: urlField,
      headers,
      params,
      paramsSection: query ? { from: query.startIndex, to: query.endIndex } : null,
      form: form.rows,
      formSection: form.span,
      multipart: multipart.rows,
      multipartSection: multipart.span,
      headerInsert: lastHeader ? lastHeader.line.to : urlField ? lineEnd(source, urlField.to) : entry.endIndex,
      body: bodyNode ? body(bodyNode, source) : null,
      bodyInsert: beforeTrailing(source, request?.endIndex ?? entry.endIndex),
      captures,
      capturesSection: capturesSection ? { from: capturesSection.startIndex, to: capturesSection.endIndex } : null,
      response: response ? { from: response.startIndex, to: response.endIndex } : null,
      captureInsert: lastResponseHeader ? lineEnd(source, lastResponseHeader.endIndex - 1) : status ? lineEnd(source, status.endIndex) : response?.endIndex ?? entry.endIndex,
      basicAuth: basicAuth.span ? { section: basicAuth.span, rows: basicAuth.rows } : null,
      options: options.span ? { section: options.span, rows: options.rows } : null,
      asserts,
      assertsSection: assertsSection ? { from: assertsSection.startIndex, to: assertsSection.endIndex } : null,
      assertInsert: response ? Math.max(beforeTrailing(source, response.endIndex), lineEnd(source, status?.endIndex ?? response.startIndex)) : entry.endIndex,
      status: status ? field(status, source) : null,
      urlParams: inUrl.params,
      queryStart: inUrl.queryStart,
      editable: true,
    };
    // Every span must still read as what it claims; anything else means the tree and the text disagree.
    const assertFields = asserts.flatMap(({ parts }) => (parts ? [...parts.query.args, ...parts.filters.flatMap((filter) => filter.args), ...(parts.predicate.value ? [parts.predicate.value.content] : [])] : []));
    const spans = [projection.method, projection.url, projection.status, ...[...headers, ...params, ...form.rows, ...multipart.rows, ...basicAuth.rows, ...options.rows, ...captures, ...inUrl.params].flatMap((r) => [r.key, r.value]), ...assertFields].filter((span): span is Field => !!span);
    if (root.hasError) return { ...projection, editable: false, reason: "This request has a syntax error. Fix it in Raw." };
    if (!method || !urlField) return { ...projection, editable: false, reason: "This request has no method or URL." };
    if (spans.some((span) => source.slice(span.from, span.to) !== span.text)) return { ...projection, editable: false, reason: "This request couldn't be read reliably. Edit it in Raw." };
    return projection;
  });
}
