import type { ChangeSpec } from "@codemirror/state";
import { DISABLED, type Arg, type AssertParts, type EntryProjection, type Field, type QueryParts, type Row } from "./projection";
import { escapeIn, filterText, FILTERS, has, PREDICATES, QUERIES, queryText, valueText, type ValueKind } from "./asserts";
import { authOf, credentialsOf, isScheme, type AuthType } from "./auth";

/** "url" is the query pairs written in the URL itself; "captures" the response's `[Captures]` rows; "form" `[Form]`;
 *  "multipart" `[Multipart]`; "asserts" `[Asserts]` lines (toggle and remove only; parts change through "assert"). */
export type RowList = "headers" | "params" | "url" | "captures" | "form" | "multipart" | "asserts";

/** One part of an assertion line; each changes only that part's text. */
export type AssertEdit =
  | { part: "query"; name: string }
  | { part: "queryArg"; index: number; value: string }
  | { part: "filter"; filter: number; name: string }
  | { part: "filterArg"; filter: number; index: number; value: string }
  | { part: "addFilter"; name: string }
  | { part: "removeFilter"; filter: number }
  | { part: "not" }
  | { part: "predicate"; name: string }
  | { part: "valueKind"; kind: ValueKind }
  | { part: "value"; value: string };

/**
 * What the visual editor asks for. Targets are identities (entry index, list, row ordinal), never offsets: offsets are
 * looked up in a projection of the current text when the edit is applied (DocumentController.applyVisual).
 */
export type Intent =
  | { kind: "method"; entry: number; value: string }
  | { kind: "url"; entry: number; value: string }
  /** The URL bar's text: the URL line plus the enabled [Query] params, edited as one URL (see composedUrl). */
  | { kind: "composeUrl"; entry: number; value: string }
  | { kind: "cell"; entry: number; list: RowList; row: number; part: "key" | "value"; value: string }
  | { kind: "add"; entry: number; list: RowList; key: string; value: string }
  | { kind: "remove"; entry: number; list: RowList; row: number }
  /** Disable a header/param row by commenting it out with Hurli's marker, or enable it by removing the marker.
   *  A URL pair can't be commented out, so disabling one moves it to [Query] as a disabled line. */
  | { kind: "toggle"; entry: number; list: RowList; row: number }
  | { kind: "addEntry"; method: string; url: string }
  /** The body's text. With no body yet, a fenced block of `lang` ("json", "graphql" or "") is created for it. */
  | { kind: "body"; entry: number; value: string; lang: string }
  /** "json", "graphql" or "text" switches a body's kind (fence language; raw JSON gets fenced); "none" removes the body,
   *  or the `[Form]` section with its rows. */
  | { kind: "bodyType"; entry: number; type: "json" | "graphql" | "text" | "none" }
  | { kind: "removeEntry"; entry: number }
  | { kind: "assert"; entry: number; row: number; edit: AssertEdit }
  /** A capture's query or filters, edited with the assertion pickers (an enabled capture the grammar reads). */
  | { kind: "capture"; entry: number; row: number; edit: QueryEdit }
  /** A new `[Asserts]` line (see assertText). */
  | { kind: "addAssert"; entry: number; text: string }
  /** The expected status (`200`, `*`); with no response yet, an `HTTP` line is added. */
  | { kind: "status"; entry: number; value: string }
  /** Switches auth type (see auth.ts), removing the old one; a user and password carry over between Basic and the
   *  [Options] schemes. Refused for "other" auth, which is never converted. */
  | { kind: "authType"; entry: number; type: AuthType }
  /** The user or password of `[BasicAuth]` (the first user typed creates its line) or of `[Options] user`. */
  | { kind: "credentials"; entry: number; part: "user" | "password"; value: string }
  /** Moves the API key between the headers and `[Query]`; its name and value are edited as cells of that list. */
  | { kind: "apiKeyIn"; entry: number; in: "headers" | "params" }
  /** The bearer token: the Authorization header's text after "Bearer". */
  | { kind: "bearer"; entry: number; value: string };

/**
 * True while text has a `{{` that isn't yet a whole `{{name}}`. Hurl rejects such text anywhere, fenced bodies included,
 * so fields hold it until the template is closed instead of turning the request into a syntax error.
 */
export const unfinishedTemplate = (text: string) => text.replace(/\{\{\s*[\w-]+\s*\}\}/g, "").includes("{{");


/** A path as a Hurl filename: relative to the request's folder (Hurl reads files only under it), with the characters
 *  that would end or split it escaped. ponytail: "/" separators only; a name with ";" can't be written (Hurl has no
 *  escape for it), so the edit is refused. */
export function hurlFilename(path: string, folder: string | null): string {
  const relative = folder && path.startsWith(`${folder}/`) ? path.slice(folder.length + 1) : path;
  return relative.replace(/[\\ #{]/g, (char) => `\\${char}`);
}

/** Single-line source text: no line breaks. A key also can't contain an unescaped ":", which would end it. */
const oneLine = (text: string) => text.replace(/[\r\n]+/g, " ");
const keyText = (text: string) => oneLine(text).trim().replace(/(?<!\\):/g, "\\:");
const line = (key: string, value: string) => (value.trim() ? `${keyText(key)}: ${oneLine(value).trim()}` : `${keyText(key)}:`);

function set(field: Field, text: string): ChangeSpec {
  const insert = field.prefix && field.from === field.to && text ? `${field.prefix}${text}` : text;
  return { from: field.from, to: field.to, insert };
}

/** URL query text can't contain what would split the URL or a pair: "&", "#", whitespace, and "=" in a name.
 *  Those are percent-encoded; everything else, templates included, is kept as typed. */
const urlText = (text: string, key: boolean) => oneLine(text).trim().replace(key ? /[&#=\s]/g : /[&#\s]/g, (char) => encodeURIComponent(char));

/** Inserts a whole line at `at` (a line start). At the end of a file without a final line break, one is added first. */
function insertLine(source: string, at: number, text: string, eol: string): ChangeSpec {
  const needsBreak = at === source.length && source.length > 0 && !source.endsWith("\n");
  return { from: at, insert: `${needsBreak ? eol : ""}${text}${eol}` };
}

/** The start of the line after the one holding `at`. */
const lineEndOf = (source: string, at: number) => { const end = source.indexOf("\n", at); return end < 0 ? source.length : end + 1; };

const decode = (text: string) => { try { return decodeURIComponent(text); } catch { return text; } };
const enabledRows = (entry: EntryProjection) => entry.params.filter((row) => row.enabled);
/** A [Query] row as a URL pair: encoded so its "&", "#" or spaces can't split the URL. */
const pairOf = (row: Row) => `${urlText(row.key.text, true)}=${urlText(row.value.text, false)}`;

/**
 * The URL as Hurl sends it, for the Visual URL bar: the URL line with the enabled [Query] params appended to its
 * query string. Editing it goes back through the "composeUrl" intent.
 */
export function composedUrl(entry: EntryProjection): string {
  const url = entry.url?.text ?? "";
  const pairs = enabledRows(entry).map(pairOf);
  if (!pairs.length) return url;
  const hash = entry.queryStart === null ? url.indexOf("#") : url.indexOf("#", entry.queryStart - entry.url!.from);
  const [path, fragment] = hash < 0 ? [url, ""] : [url.slice(0, hash), url.slice(hash)];
  const separator = entry.queryStart === null ? "?" : path.endsWith("?") || path.endsWith("&") ? "" : "&";
  return `${path}${separator}${pairs.join("&")}${fragment}`;
}

/** A URL's path (before "?"), query pairs (empty ones dropped), fragment (from "#") and whether it had a "?". */
function splitUrl(url: string) {
  const question = url.indexOf("?");
  const hash = url.indexOf("#", question < 0 ? 0 : question);
  const end = hash < 0 ? url.length : hash;
  return {
    path: url.slice(0, question < 0 ? end : question),
    pairs: question < 0 ? [] : url.slice(question + 1, end).split("&").filter(Boolean),
    fragment: hash < 0 ? "" : url.slice(hash),
    question: question >= 0,
  };
}

/** An argument's new content, escaped for its delimiters: `"` in a quoted string, `/` in a regex. */
const argContent = (arg: Arg, value: string) => (arg.delim === "quoted" ? escapeIn(value, '"') : arg.delim === "regex" ? escapeIn(value, "/") : oneLine(value).trim());

/** The change for one part of an assertion. Other parts, spacing and a trailing comment are never rewritten. */
/** The query and filter edits, shared by assertions and captures. */
export type QueryEdit = Extract<AssertEdit, { part: "query" | "queryArg" | "filter" | "filterArg" | "addFilter" | "removeFilter" }>;

function queryPatch({ query, filters }: QueryParts, edit: QueryEdit): ChangeSpec | null {
  switch (edit.part) {
    case "query":
      return has(QUERIES, edit.name) && edit.name !== query.name ? { from: query.span.from, to: query.span.to, insert: queryText(edit.name) } : null;
    case "queryArg":
    case "filterArg": {
      const arg = (edit.part === "queryArg" ? query : filters[edit.filter])?.args[edit.index];
      if (!arg) return null;
      const text = argContent(arg, edit.value);
      return text === arg.text ? null : { from: arg.from, to: arg.to, insert: text };
    }
    case "filter": {
      const filter = filters[edit.filter];
      return filter && has(FILTERS, edit.name) && edit.name !== filter.name ? { from: filter.span.from, to: filter.span.to, insert: filterText(edit.name) } : null;
    }
    case "addFilter":
      return has(FILTERS, edit.name) ? { from: (filters[filters.length - 1] ?? query).span.to, insert: ` ${filterText(edit.name)}` } : null;
    case "removeFilter": {
      const filter = filters[edit.filter];
      // With the space before it: from the end of the query or the filter before.
      return filter ? { from: (filters[edit.filter - 1] ?? query).span.to, to: filter.span.to } : null;
    }
  }
}

function assertPatch(parts: AssertParts, edit: AssertEdit): ChangeSpec | null {
  const { predicate } = parts;
  const value = predicate.value;
  switch (edit.part) {
    case "query": case "queryArg": case "filter": case "filterArg": case "addFilter": case "removeFilter":
      return queryPatch(parts, edit);
    case "not":
      return parts.not ? { from: parts.not.from, to: predicate.func.from } : { from: predicate.func.from, insert: "not " };
    case "predicate": {
      const kinds = has(PREDICATES, edit.name) ? PREDICATES[edit.name] : null;
      if (!kinds || edit.name === predicate.name) return null;
      // No value now: drop the old one. A value now but none before: start one. Otherwise keep the value, converting it
      // when the new predicate doesn't take its kind (`matches /re/` → `== "re"`).
      if (!kinds.length) return { from: predicate.span.from, to: predicate.func.to, insert: edit.name };
      if (!value) return { from: predicate.span.from, to: predicate.span.to, insert: `${edit.name} ${valueText(kinds[0])}` };
      const operator = { from: predicate.span.from, to: predicate.span.to, insert: edit.name };
      if (value.kind === "other" || kinds.includes(value.kind)) return operator;
      return [operator, { from: value.span.from, to: value.span.to, insert: valueText(kinds[0], value.content.text) }];
    }
    case "valueKind":
      return value && value.kind !== edit.kind && value.kind !== "other" && PREDICATES[predicate.name]?.includes(edit.kind)
        ? { from: value.span.from, to: value.span.to, insert: valueText(edit.kind, value.content.text) } : null;
    case "value": {
      if (!value || value.kind === "other" || value.kind === "null") return null;
      const text = value.kind === "string" ? escapeIn(edit.value, '"') : value.kind === "regex" ? escapeIn(edit.value, "/") : oneLine(edit.value).trim();
      return text === value.content.text ? null : { from: value.content.from, to: value.content.to, insert: text };
    }
  }
}

/**
 * The smallest source change for `intent`, or null when it can't apply (entry gone or read-only, row out of range,
 * empty key, unchanged text). `source` is the document's LF-joined text; `eol` is its own line separator, used for
 * inserted line breaks so CRLF files stay CRLF.
 */
export function patch(entries: EntryProjection[], source: string, eol: string, intent: Intent): ChangeSpec | null {
  if (intent.kind === "addEntry") {
    // A new request at the end of the file, a blank line after whatever is there.
    const request = `${oneLine(intent.method).trim()} ${oneLine(intent.url).trim()}${eol}`;
    if (!source.trim()) return { from: 0, to: source.length, insert: request };
    const trailing = source.match(/\n*$/)![0].length; // existing line breaks at the end (LF-joined text)
    return { from: source.length, insert: `${eol.repeat(Math.max(0, 2 - trailing))}${request}` };
  }
  if (intent.kind === "removeEntry") {
    // The whole request, with the blank lines after it (the grammar's entry range runs to the next request). Removing
    // the last one also drops the blank lines above it, so the file still ends with a single line break.
    const target = entries[intent.entry];
    if (!target) return null;
    if (intent.entry < entries.length - 1 || intent.entry === 0) return { from: target.range.from, to: intent.entry === 0 && entries.length === 1 ? source.length : target.range.to };
    return { from: source.slice(0, target.range.from).replace(/\n+$/, "\n").length, to: source.length };
  }
  const entry = entries[intent.entry];
  if (!entry?.editable) return null;
  const rows = (list: RowList): Row[] => ({ headers: entry.headers, params: entry.params, url: [], captures: entry.captures, form: entry.form, multipart: entry.multipart, asserts: [] })[list];
  if (intent.kind === "assert") {
    const parts = entry.asserts[intent.row]?.parts;
    return parts ? assertPatch(parts, intent.edit) : null;
  }
  if (intent.kind === "capture") {
    const parts = entry.captures[intent.row]?.query;
    return parts ? queryPatch(parts, intent.edit) : null;
  }
  if ((intent.kind === "toggle" || intent.kind === "remove") && intent.list === "asserts") {
    const row = entry.asserts[intent.row];
    if (!row) return null;
    if (intent.kind === "remove") return { from: row.line.from, to: row.line.to };
    // Only the marker changes, as for other rows; it marks one line, so a multi-line assertion can't be turned off here.
    if (row.enabled && row.text.includes("\n")) return null;
    return row.enabled ? { from: row.line.from, insert: DISABLED } : { from: row.line.from, to: row.start };
  }
  if (intent.kind === "addAssert") {
    // After the last assertion, under an empty [Asserts], in a new [Asserts] at the response's end, or with no
    // response yet, after an `HTTP *` (any status) at the request's end.
    const text = oneLine(intent.text).trim();
    if (!text) return null;
    const last = entry.asserts[entry.asserts.length - 1];
    if (last) return insertLine(source, last.line.to, text, eol);
    if (entry.assertsSection) return insertLine(source, lineEndOf(source, entry.assertsSection.from), text, eol);
    if (entry.response) return insertLine(source, entry.assertInsert, `[Asserts]${eol}${text}`, eol);
    return insertLine(source, entry.bodyInsert, `HTTP *${eol}[Asserts]${eol}${text}`, eol);
  }
  if (intent.kind === "status") {
    const value = intent.value.trim();
    if (!/^(\d{3}|\*)$/.test(value)) return null;
    if (entry.status) return value === entry.status.text ? null : set(entry.status, value);
    return insertLine(source, entry.bodyInsert, `HTTP ${value}`, eol);
  }
  // A new [Form] or [Multipart] line: after the section's last row, under an empty section's header, or in a new
  // section after the other sections (Hurl wants [Query] before either) and before any body.
  const insertBodyRow = (list: "form" | "multipart", text: string): ChangeSpec => {
    const [all, section, header] = list === "form" ? [entry.form, entry.formSection, "[Form]"] : [entry.multipart, entry.multipartSection, "[Multipart]"];
    const last = all[all.length - 1];
    if (last) return insertLine(source, last.line.to, text, eol);
    if (section) return insertLine(source, lineEndOf(source, section.from), text, eol);
    return insertLine(source, entry.body?.span.from ?? entry.bodyInsert, `${header}${eol}${text}`, eol);
  };
  // A new capture line: after the last capture, under an empty section's header, in a new [Captures] after the
  // response's status and headers, or with no response yet, after an `HTTP *` (any status) at the request's end.
  const insertCapture = (text: string): ChangeSpec => {
    const last = entry.captures[entry.captures.length - 1];
    if (last) return insertLine(source, last.line.to, text, eol);
    if (entry.capturesSection) {
      const headerLineEnd = source.indexOf("\n", entry.capturesSection.from);
      return insertLine(source, headerLineEnd < 0 ? source.length : headerLineEnd + 1, text, eol);
    }
    if (entry.response) return insertLine(source, entry.captureInsert, `[Captures]${eol}${text}`, eol);
    return insertLine(source, entry.bodyInsert, `HTTP *${eol}[Captures]${eol}${text}`, eol);
  };
  if (intent.kind === "cell" && intent.list === "url") {
    const param = entry.urlParams[intent.row];
    if (!param) return null;
    const value = urlText(intent.value, intent.part === "key");
    const target = param[intent.part];
    if ((intent.part === "key" && !value) || value === target.text) return null;
    // A value cleared to nothing takes its "=" with it.
    if (intent.part === "value" && !value) return { from: param.key.to, to: param.pair.to };
    return set(target, value);
  }
  // Removing a URL pair takes its separator: the "&" before it, or the one after it for the first pair; the last
  // pair takes the "?" too.
  const removeUrlParam = (row: number): ChangeSpec | null => {
    const params = entry.urlParams;
    const param = params[row];
    if (!param || entry.queryStart === null) return null;
    if (params.length === 1) return { from: entry.queryStart, to: param.pair.to };
    if (row > 0) return { from: params[row - 1].pair.to, to: param.pair.to };
    return { from: param.pair.from, to: params[1].pair.from };
  };
  // A new [Query] line: after the last param row, under an empty section's header, or in a new [Query] after the headers.
  const insertParam = (text: string): ChangeSpec => {
    const lastParam = entry.params[entry.params.length - 1];
    if (lastParam) return insertLine(source, lastParam.line.to, text, eol);
    if (entry.paramsSection) {
      const headerLineEnd = source.indexOf("\n", entry.paramsSection.from);
      return insertLine(source, headerLineEnd < 0 ? source.length : headerLineEnd + 1, text, eol);
    }
    const needsBreak = entry.headerInsert === source.length && source.length > 0 && !source.endsWith("\n");
    return { from: entry.headerInsert, insert: `${needsBreak ? eol : ""}[Query]${eol}${text}${eol}` };
  };
  if (intent.kind === "remove" && intent.list === "url") return removeUrlParam(intent.row);
  if (intent.kind === "authType" || intent.kind === "credentials" || intent.kind === "bearer" || intent.kind === "apiKeyIn") {
    const auth = authOf(entry);
    if (intent.kind === "bearer") return auth.type === "bearer" ? set(auth.token, oneLine(intent.value).trim()) : null;
    if (intent.kind === "apiKeyIn") {
      if (auth.type !== "apiKey" || auth.list === intent.in) return null;
      const text = line(auth.row.key.text, auth.row.value.text);
      return [{ from: auth.row.line.from, to: auth.row.line.to }, intent.in === "params" ? insertParam(text) : insertLine(source, entry.headerInsert, text, eol)];
    }
    if (intent.kind === "credentials") {
      const value = oneLine(intent.value).trim();
      if (isScheme(auth.type) && "user" in auth) {
        // curl splits `user` at its first ":", so a user can't contain one.
        if (intent.part === "user" && value.includes(":")) return null;
        const target = intent.part === "user" ? auth.user : auth.password;
        return value === target.text ? null : set(target, value);
      }
      if (auth.type !== "basic" || !entry.basicAuth) return null;
      const text = intent.part === "user" ? keyText(value) : value;
      // No line yet: the first user creates it under the section header. A password first can't be written
      // (`: password` doesn't parse), so that edit is refused and held until there's a user.
      if (!auth.row) return text ? insertLine(source, lineEndOf(source, entry.basicAuth.section.from), intent.part === "user" ? line(text, "") : `: ${text}`, eol) : null;
      const target = intent.part === "user" ? auth.row.key : auth.row.value;
      return text === target.text ? null : set(target, text);
    }
    if (auth.type === "other" || auth.type === intent.type) return null;
    // Between schemes only the switch's name changes.
    if ("flag" in auth && isScheme(intent.type)) return set(auth.flag.key, intent.type);
    // Otherwise one change removes the old kind and adds the new; new lines go after the headers.
    const credentials = credentialsOf(auth);
    const changes: ChangeSpec[] = [];
    if (auth.type === "basic") changes.push({ from: entry.basicAuth!.section.from, to: entry.basicAuth!.section.to });
    if (auth.type === "bearer") changes.push({ from: auth.header.line.from, to: auth.header.line.to });
    if (auth.type === "apiKey") changes.push({ from: auth.row.line.from, to: auth.row.line.to });
    // [Options] holding nothing else goes with them.
    if ("flag" in auth) changes.push(...(entry.options!.rows.length === 2 ? [entry.options!.section] : [auth.userRow.line, auth.flag.line]).map(({ from, to }) => ({ from, to })));
    const userLine = credentials ? `user: ${credentials.user}:${credentials.password}` : "user:";
    if (isScheme(intent.type)) {
      const lines = `${userLine}${eol}${intent.type}: true`;
      changes.push(entry.options ? insertLine(source, lineEndOf(source, entry.options.section.from), lines, eol) : insertLine(source, entry.headerInsert, `[Options]${eol}${lines}`, eol));
    }
    if (intent.type === "basic") changes.push(insertLine(source, entry.headerInsert, credentials?.user ? `[BasicAuth]${eol}${line(credentials.user, credentials.password)}` : "[BasicAuth]", eol));
    if (intent.type === "bearer") changes.push(insertLine(source, entry.headerInsert, "Authorization: Bearer", eol));
    if (intent.type === "apiKey") changes.push(insertLine(source, entry.headerInsert, "X-API-Key:", eol));
    return changes;
  }
  if (intent.kind === "body") {
    const body = entry.body;
    const text = intent.value.replace(/\r\n?/g, "\n");
    // A line of ``` would close the fence early; such text belongs in Raw.
    if (/^```/m.test(text)) return null;
    const lines = (value: string) => value.split("\n").join(eol);
    if (!body) {
      if (!text) return null;
      return insertLine(source, entry.bodyInsert, `\`\`\`${intent.lang}${eol}${lines(text)}${eol}\`\`\``, eol);
    }
    if (body.kind === "other" || text === body.content.text) return null;
    // Fenced text keeps its last line break before the closing fence (it isn't part of the shown text).
    if (body.kind === "fenced" && body.content.from === body.content.to && text && source[body.content.to] !== "\n") return { from: body.content.from, insert: lines(text) + eol };
    return { from: body.content.from, to: body.content.to, insert: lines(text) };
  }
  if (intent.kind === "bodyType") {
    const body = entry.body;
    const section = entry.formSection ?? entry.multipartSection;
    if (intent.type === "none" && section) return { from: section.from, to: section.to };
    if (!body || body.kind === "other") return null;
    if (intent.type === "none") return { from: body.span.from, to: body.span.to };
    const lang = intent.type === "text" ? "" : intent.type;
    if (body.kind === "fenced") return body.lang === lang ? null : { from: body.langSpan.from, to: body.langSpan.to, insert: lang };
    if (intent.type === "json") return null; // already raw JSON
    // Raw JSON to text or GraphQL: the same text, fenced.
    return [{ from: body.content.from, insert: `\`\`\`${lang}${eol}` }, { from: body.content.to, insert: `${eol}\`\`\`` }];
  }
  if (intent.kind === "composeUrl") {
    // The edited URL's pairs line up, in order, with where they came from: first the URL line's pairs, then the
    // enabled [Query] rows. Changed pairs are rewritten where they live, missing ones removed there, and pairs added
    // at the end go where the query string ends: new [Query] rows when there are any, else the URL line.
    if (!entry.url) return null;
    const value = oneLine(intent.value).trim();
    if (!value || value === composedUrl(entry)) return null;
    const typed = splitUrl(value);
    const rows = enabledRows(entry);
    const inUrl = entry.urlParams.length;
    const forRows = typed.pairs.slice(inUrl, inUrl + rows.length);
    const extra = typed.pairs.slice(inUrl + rows.length);
    const urlPairs = rows.length ? typed.pairs.slice(0, inUrl) : [...typed.pairs.slice(0, inUrl), ...extra];
    const url = `${typed.path}${urlPairs.length ? `?${urlPairs.join("&")}` : typed.question && !typed.pairs.length ? "?" : ""}${typed.fragment}`;
    const changes: ChangeSpec[] = [];
    if (url !== entry.url.text) changes.push(set(entry.url, url));
    rows.forEach((row, index) => {
      const pair = forRows[index];
      if (pair === undefined) return void changes.push({ from: row.line.from, to: row.line.to });
      if (pair === pairOf(row)) return; // untouched: leave the row's text exactly as written
      const [key, ...rest] = pair.split("=");
      const keyValue = keyText(decode(key));
      if (keyValue && keyValue !== row.key.text) changes.push(set(row.key, keyValue));
      const plain = oneLine(decode(rest.join("="))).trim();
      if (plain !== row.value.text) changes.push(set(row.value, plain));
    });
    if (rows.length) {
      for (const pair of extra) {
        const [key, ...rest] = pair.split("=");
        if (keyText(decode(key))) changes.push(insertParam(line(decode(key), decode(rest.join("=")))));
      }
    }
    return changes.length ? changes : null;
  }
  if (intent.kind === "toggle" && intent.list === "url") {
    const param = entry.urlParams[intent.row];
    const removal = removeUrlParam(intent.row);
    if (!param || !removal) return null;
    // URL text is percent-encoded; a [Query] value is written plain (Hurl encodes it), so decode where it's valid.
    const decode = (text: string) => { try { return decodeURIComponent(text); } catch { return text; } };
    return [removal, insertParam(DISABLED + line(decode(param.key.text), decode(param.value.text)))];
  }
  switch (intent.kind) {
    case "method": {
      const value = oneLine(intent.value).trim();
      return entry.method && /^[A-Za-z]+$/.test(value) && value !== entry.method.text ? set(entry.method, value) : null;
    }
    case "url": {
      const value = oneLine(intent.value).trim();
      return entry.url && value && value !== entry.url.text ? set(entry.url, value) : null;
    }
    case "cell": {
      const row = rows(intent.list)[intent.row];
      if (!row) return null;
      const target = row[intent.part];
      const value = intent.part === "key" ? keyText(intent.value) : oneLine(intent.value).trim();
      if ((intent.part === "key" && !value) || value === target.text) return null;
      return set(target, value);
    }
    case "toggle": {
      const row = rows(intent.list)[intent.row];
      if (!row) return null;
      // Only the marker changes, so turning a row off and on again gives back the exact line.
      return row.enabled ? { from: row.line.from, insert: DISABLED } : { from: row.line.from, to: row.key.from };
    }
    case "remove": {
      const row = rows(intent.list)[intent.row];
      return row ? { from: row.line.from, to: row.line.to } : null;
    }
    case "add": {
      if (!keyText(intent.key)) return null;
      const text = line(intent.key, intent.value);
      if (intent.list === "headers") return insertLine(source, entry.headerInsert, text, eol);
      if (intent.list === "captures") return insertCapture(text);
      if (intent.list === "form" || intent.list === "multipart") return insertBodyRow(intent.list, text);
      return insertParam(text);
    }
  }
}
