import type { Node } from "web-tree-sitter";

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

const byLine = (a: Row, b: Row) => a.line.from - b.line.from;

/** A request's node runs over the blank lines after it; new lines go right after its last line instead. */
function beforeBlankLines(source: string, end: number): number {
  let at = end;
  while (at > 1 && source[at - 1] === "\n" && source[at - 2] === "\n") at--;
  return at;
}

/** A capture line: `name: query filters…`. Its value runs from the query to the last token before any comment. */
function captureRow(capture: Node, source: string): Row | null {
  const key = capture.namedChildren.find((child) => child?.type === "key_string");
  const query = capture.namedChildren.find((child) => child?.type === "query");
  if (!key || !query) return null;
  const to = Math.max(...capture.children.filter((child): child is Node => !!child && child.type !== "comment" && child.startIndex >= query.startIndex && !!child.text.trim()).map((child) => child.endIndex));
  return {
    line: { from: lineStart(source, capture.startIndex), to: lineEnd(source, to) },
    key: field(key, source),
    value: { from: query.startIndex, to, text: source.slice(query.startIndex, to) },
    enabled: true,
  };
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
    urlParams: [], queryStart: null, editable: false, reason: "This request has a syntax error. Fix it in Raw.",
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
export function project(root: Node, source: string): EntryProjection[] {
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
      const end = beforeBlankLines(source, sections.find((candidate) => candidate.startIndex > section.startIndex)?.startIndex ?? bodyNode?.startIndex ?? requestEnd);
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
    // Captures sit in the response; disabled ones run from the "[Captures]" line to the next section or the response's end.
    const responseSections = response?.namedChildren.filter((child): child is Node => child?.type === "response_section") ?? [];
    const capturesSection = responseSections.find((section) => section.namedChildren.some((child) => child?.type === "captures_section")) ?? null;
    const capturesNode = capturesSection?.namedChildren.find((child) => child?.type === "captures_section") ?? null;
    const capturesEnd = capturesSection ? responseSections.find((section) => section.startIndex > capturesSection.startIndex)?.startIndex ?? response!.endIndex : 0;
    const captures = capturesSection ? [
      ...(capturesNode?.namedChildren ?? []).filter((child): child is Node => child?.type === "capture").map((capture) => captureRow(capture, source)).filter((value): value is Row => !!value),
      ...disabledRows(source, lineEnd(source, capturesSection.startIndex), capturesEnd),
    ].sort(byLine) : [];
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
      bodyInsert: beforeBlankLines(source, request?.endIndex ?? entry.endIndex),
      captures,
      capturesSection: capturesSection ? { from: capturesSection.startIndex, to: capturesSection.endIndex } : null,
      response: response ? { from: response.startIndex, to: response.endIndex } : null,
      captureInsert: lastResponseHeader ? lineEnd(source, lastResponseHeader.endIndex - 1) : status ? lineEnd(source, status.endIndex) : response?.endIndex ?? entry.endIndex,
      urlParams: inUrl.params,
      queryStart: inUrl.queryStart,
      editable: true,
    };
    // Every span must still read as what it claims; anything else means the tree and the text disagree.
    const spans = [projection.method, projection.url, ...[...headers, ...params, ...form.rows, ...multipart.rows, ...captures, ...inUrl.params].flatMap((r) => [r.key, r.value])].filter((span): span is Field => !!span);
    if (root.hasError) return { ...projection, editable: false, reason: "This request has a syntax error. Fix it in Raw." };
    if (!method || !urlField) return { ...projection, editable: false, reason: "This request has no method or URL." };
    if (spans.some((span) => source.slice(span.from, span.to) !== span.text)) return { ...projection, editable: false, reason: "This request couldn't be read reliably. Edit it in Raw." };
    return projection;
  });
}
