import type { EntryProjection, Field, Row } from "./projection";

/** curl's own challenge-response schemes: `[Options]` `user: name:password` plus one of these switched on. */
export const SCHEMES = ["digest", "ntlm", "negotiate"] as const;
export type Scheme = (typeof SCHEMES)[number];
export type AuthType = "none" | "basic" | "bearer" | "apiKey" | Scheme;
export const isScheme = (type: string): type is Scheme => (SCHEMES as readonly string[]).includes(type);

/**
 * A request's authentication as the visual Auth tab sees it. "basic" is a `[BasicAuth]` section (its one line, or
 * none yet); "bearer" one `Authorization: Bearer …` header, `token` being the text after "Bearer"; "apiKey" one header
 * or `[Query]` row named like an API key (API_KEY); a scheme is `[Options]` `user` plus that scheme's switch, `user`
 * and `password` being the two sides of its value's first ":". Anything else that sets credentials — another
 * Authorization scheme, `user` alone, an API key in the URL, or two of these at once — is "other": shown, never
 * converted (`reason` says what's there), and edited in Raw or the other tabs.
 */
export type AuthState =
  | { type: "none" }
  | { type: "basic"; row: Row | null }
  | { type: "bearer"; header: Row; token: Field }
  | { type: "apiKey"; list: "headers" | "params"; index: number; row: Row }
  | { type: Scheme; userRow: Row; flag: Row; user: Field; password: Field }
  | { type: "other"; reason: string };

/** Names read as an API key. ponytail: a fixed list; a key under any other name is just a header. Add names as they
 *  come up (pagination tokens and Idempotency-Key are deliberately not matched). */
export const isApiKeyName = (name: string) => /^(?:x-)?(?:api[-_]?(?:key|token)|apikey|auth[-_]?token|access[-_]?(?:key|token)|key|token)$|subscription-key$/i.test(name.trim());

const enabledAuthHeaders = (entry: EntryProjection) => entry.headers.filter((header) => header.enabled && header.key.text.toLowerCase() === "authorization");
const apiKeys = (entry: EntryProjection) => [
  ...entry.headers.map((row, index) => ({ list: "headers" as const, index, row })),
  ...entry.params.map((row, index) => ({ list: "params" as const, index, row })),
].filter(({ row }) => row.enabled && isApiKeyName(row.key.text));
const option = (entry: EntryProjection, name: string) => entry.options?.rows.filter((row) => row.enabled && row.key.text === name) ?? [];

export function authOf(entry: EntryProjection): AuthState {
  const headers = enabledAuthHeaders(entry);
  const keys = apiKeys(entry);
  const [userRow, ...moreUsers] = option(entry, "user");
  const basicRows = entry.basicAuth?.rows.filter((row) => row.enabled) ?? [];
  const sources = (entry.basicAuth ? 1 : 0) + headers.length + (userRow ? 1 : 0) + keys.length;
  if (sources > 1) return { type: "other", reason: "More than one thing sets credentials here ([BasicAuth], Authorization or API key headers, [Options] user). Keep one." };
  if (entry.urlParams.some((param) => isApiKeyName(param.key.text))) return { type: "other", reason: "The API key is in the URL. Edit it there." };
  if (basicRows.length > 1) return { type: "other", reason: "[BasicAuth] takes one user: password line." };
  const flags = SCHEMES.flatMap((scheme) => option(entry, scheme)).filter((row) => row.value.text === "true");
  if (flags.length > 1 || moreUsers.length) return { type: "other", reason: "[Options] sets more than one user or turns on more than one of digest, ntlm and negotiate." };
  const [flag] = flags;
  if (flag && !userRow) return { type: "other", reason: `[Options] turns on ${flag.key.text} but has no user.` };
  if (userRow) {
    if (!flag) return { type: "other", reason: "Credentials are set by user in [Options]." };
    const value = userRow.value;
    const colon = value.text.indexOf(":");
    const user = colon < 0 ? value : { from: value.from, to: value.from + colon, text: value.text.slice(0, colon), prefix: value.prefix };
    const password = colon < 0 ? { from: value.to, to: value.to, text: "", prefix: value.text ? ":" : `${value.prefix ?? ""}:` } : { from: value.from + colon + 1, to: value.to, text: value.text.slice(colon + 1) };
    return { type: flag.key.text as Scheme, userRow, flag, user, password };
  }
  if (entry.basicAuth) return { type: "basic", row: basicRows[0] ?? null };
  if (keys[0]) return { type: "apiKey", ...keys[0] };
  const [header] = headers;
  if (!header) return { type: "none" };
  const scheme = /^Bearer(?:[ \t]+|$)/i.exec(header.value.text);
  if (!scheme) return { type: "other", reason: "The Authorization header in Headers uses another scheme." };
  const from = header.value.from + scheme[0].length;
  // "Bearer" with nothing after it: a token typed later needs the space first.
  return { type: "bearer", header, token: { from, to: header.value.to, text: header.value.text.slice(scheme[0].length), prefix: /\s$/.test(scheme[0]) ? undefined : " " } };
}

/** The `name:password` a Basic or scheme state holds, carried over when switching between them ("" when none). */
export function credentialsOf(auth: AuthState): { user: string; password: string } | null {
  if (auth.type === "basic" && auth.row) return { user: auth.row.key.text.replace(/\\:/g, ":"), password: auth.row.value.text };
  if (auth.type === "digest" || auth.type === "ntlm" || auth.type === "negotiate") return { user: auth.user.text, password: auth.password.text };
  return null;
}

/** A credential written as is: something other than spaces, outside any `{{template}}`. */
export const isLiteral = (text: string) => !!text.replace(/\{\{[^}]*\}\}/g, "").trim();

/** Whether any request carries a literal password, token or key: a [BasicAuth] password, an Authorization header's
 *  credentials (after its scheme word), an API key's value, or the password in `[Options] user`. Saving such a file
 *  asks first. */
export function hasLiteralCredentials(entries: EntryProjection[]): boolean {
  return entries.some((entry) => [
    ...(entry.basicAuth?.rows.filter((row) => row.enabled).map((row) => row.value.text) ?? []),
    ...enabledAuthHeaders(entry).map((header) => header.value.text.replace(/^\S+\s*/, "")),
    ...apiKeys(entry).map(({ row }) => row.value.text),
    ...entry.urlParams.filter((param) => isApiKeyName(param.key.text)).map((param) => param.value.text),
    ...option(entry, "user").map((row) => row.value.text.replace(/^[^:]*:?/, "")),
  ].some(isLiteral));
}
