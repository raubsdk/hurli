import type { ChangeSpec } from "@codemirror/state";
import { DISABLED, type EntryProjection, type Field, type Row } from "./projection";

/** "url" is the query pairs written in the URL itself; "captures" the response's `[Captures]` rows; "form" `[Form]`; "multipart" `[Multipart]`. */
export type RowList = "headers" | "params" | "url" | "captures" | "form" | "multipart";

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
  /** The body's text. With no body yet, a fenced block of `lang` ("json" or "") is created for it. */
  | { kind: "body"; entry: number; value: string; lang: string }
  /** "json" or "text" switches a body's kind (fence language; raw JSON gets fenced); "none" removes the body, or the
   *  `[Form]` section with its rows. */
  | { kind: "bodyType"; entry: number; type: "json" | "text" | "none" }
  | { kind: "removeEntry"; entry: number };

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
  const rows = (list: RowList): Row[] => ({ headers: entry.headers, params: entry.params, url: [], captures: entry.captures, form: entry.form, multipart: entry.multipart })[list];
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
    const lang = intent.type === "json" ? "json" : "";
    if (body.kind === "fenced") return body.lang === lang ? null : { from: body.langSpan.from, to: body.langSpan.to, insert: lang };
    if (intent.type === "json") return null; // already raw JSON
    // Raw JSON to text: the same text, fenced.
    return [{ from: body.content.from, insert: `\`\`\`${eol}` }, { from: body.content.to, insert: `${eol}\`\`\`` }];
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
