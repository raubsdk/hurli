/**
 * The Hurl assertion vocabulary the visual Asserts editor offers (Hurl 8.1, grammar v1.8.0): queries, filters,
 * predicates and value kinds, with the text each writes. Every default below parses (tests/visualEditing.test.ts), so
 * choosing one from a picker never turns a readable request into a syntax error.
 */

/** An argument's form: a quoted string, an integer (`nth`), a string or `/regex/`, or a certificate attribute. */
export type ArgKind = "string" | "integer" | "regex" | "certificate";

export const QUERIES: Record<string, ArgKind[]> = {
  status: [], version: [], url: [], ip: [], redirects: [], duration: [],
  header: ["string"], cookie: ["string"], certificate: ["certificate"],
  body: [], bytes: [], rawbytes: [], sha256: [], md5: [],
  jsonpath: ["string"], xpath: ["string"], regex: ["regex"], variable: ["string"],
};

export const FILTERS: Record<string, ArgKind[]> = {
  count: [], first: [], last: [], nth: ["integer"],
  jsonpath: ["string"], xpath: ["string"], regex: ["regex"], split: ["string"],
  replace: ["string", "string"], replaceRegex: ["regex", "string"], urlQueryParam: ["string"],
  toInt: [], toFloat: [], toString: [], toHex: [], toDate: ["string"], format: ["string"], dateFormat: ["string"],
  daysAfterNow: [], daysBeforeNow: [], location: [], decode: ["string"],
  base64Decode: [], base64Encode: [], base64UrlSafeDecode: [], base64UrlSafeEncode: [],
  urlDecode: [], urlEncode: [], htmlEscape: [], htmlUnescape: [], utf8Decode: [], utf8Encode: [],
};

export type ValueKind = "string" | "number" | "boolean" | "null" | "variable" | "regex" | "hex" | "base64" | "file";

/** Each predicate's value kinds, the first being what a new value starts as; [] takes no value. */
export const PREDICATES: Record<string, ValueKind[]> = {
  "==": ["string", "number", "boolean", "null", "variable", "hex", "base64", "file"],
  "!=": ["string", "number", "boolean", "null", "variable", "hex", "base64", "file"],
  ">": ["number", "string", "variable"], ">=": ["number", "string", "variable"],
  "<": ["number", "string", "variable"], "<=": ["number", "string", "variable"],
  startsWith: ["string", "hex", "base64"], endsWith: ["string", "hex", "base64"],
  contains: ["string", "hex", "base64", "variable"],
  includes: ["string", "number", "boolean", "null", "variable"],
  matches: ["string", "regex"],
  exists: [], isBoolean: [], isCollection: [], isDate: [], isEmpty: [], isFloat: [], isInteger: [], isIpv4: [],
  isIpv6: [], isIsoDate: [], isList: [], isNumber: [], isObject: [], isString: [], isUuid: [],
};

export const VALUE_LABELS: Record<ValueKind, string> = {
  string: "String", number: "Number", boolean: "Boolean", null: "Null", variable: "Variable",
  regex: "Regex", hex: "Hex", base64: "Base64", file: "File",
};

export const CERTIFICATE_ATTRIBUTES = ["Subject", "Issuer", "Start-Date", "Expire-Date", "Serial-Number"];
export const COOKIE_ATTRIBUTES = ["Value", "Expires", "Max-Age", "Domain", "Path", "Secure", "HttpOnly", "SameSite"];

/** Escapes `close` (a `"` or `/`) where it isn't already escaped; existing escapes are kept as written. Line breaks
 *  become spaces. A trailing lone `\` stays: the line then doesn't parse and the edit is refused. */
export function escapeIn(text: string, close: string): string {
  let out = "";
  const line = text.replace(/[\r\n]+/g, " ");
  for (let at = 0; at < line.length; at++) {
    if (line[at] === "\\" && at + 1 < line.length) out += line[at] + line[++at];
    else out += line[at] === close ? `\\${close}` : line[at];
  }
  return out;
}

/** An argument's whole text: the content in its delimiters. */
export function argText(kind: ArgKind, content = ""): string {
  if (kind === "integer") return /^-?\d+$/.test(content) ? content : "0";
  if (kind === "certificate") return `"${CERTIFICATE_ATTRIBUTES.includes(content) ? content : "Subject"}"`;
  return `"${escapeIn(content, '"')}"`;
}

export const queryText = (name: string) => [name, ...(QUERIES[name] ?? []).map((kind) => argText(kind))].join(" ");
export const filterText = (name: string) => [name, ...(FILTERS[name] ?? []).map((kind) => argText(kind))].join(" ");

/** A value of `kind`, keeping `content` where it fits (a number stays a number when it becomes a string, say). */
export function valueText(kind: ValueKind, content = ""): string {
  const plain = content.trim();
  switch (kind) {
    case "string": return `"${escapeIn(content, '"')}"`;
    case "number": return /^-?\d+(\.\d+)?$/.test(plain) ? plain : "0";
    case "boolean": return plain === "false" ? "false" : "true";
    case "null": return "null";
    // ponytail: placeholder names for kinds that can't be empty; the user types over them.
    case "variable": return `{{${/^[\w-]+$/.test(plain) ? plain : "name"}}}`;
    case "regex": return `/${escapeIn(content, "/")}/`;
    case "hex": return `hex,${/^[0-9a-fA-F]*$/.test(plain) ? plain : ""};`;
    case "base64": return `base64,${/^[A-Za-z0-9+/]+=*$/.test(plain) ? plain : "AA=="};`;
    case "file": return `file,${plain.replace(/;/g, "") || "data.bin"};`;
  }
}

/** A new assertion line, as the draft row describes it. */
export interface AssertSpec {
  query: string;
  queryArgs: string[];
  filters: { name: string; args: string[] }[];
  not: boolean;
  predicate: string;
  valueKind: ValueKind;
  value: string;
}

export function assertText(spec: AssertSpec): string {
  const args = (kinds: ArgKind[], values: string[]) => kinds.map((kind, at) => argText(kind, values[at] ?? ""));
  const kinds = PREDICATES[spec.predicate] ?? [];
  return [
    spec.query, ...args(QUERIES[spec.query] ?? [], spec.queryArgs),
    ...spec.filters.flatMap((filter) => [filter.name, ...args(FILTERS[filter.name] ?? [], filter.args)]),
    ...(spec.not ? ["not"] : []),
    spec.predicate,
    ...(kinds.length ? [valueText(kinds.includes(spec.valueKind) ? spec.valueKind : kinds[0], spec.value)] : []),
  ].join(" ");
}

/** A catalogue name, not something inherited (`"constructor" in QUERIES` is true). */
export const has = (catalogue: object, name: string) => Object.prototype.hasOwnProperty.call(catalogue, name);
