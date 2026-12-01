import { TriangleAlert } from "lucide-react";
import { Select } from "../../../components/ui/select";
import type { DocumentController } from "../DocumentController";
import { authOf, isApiKeyName, isLiteral } from "../auth";
import type { EntryProjection } from "../projection";
import { SourceField } from "./SourceField";

const types = [
  { value: "none", label: "None" }, { value: "basic", label: "Basic" }, { value: "bearer", label: "Bearer token" }, { value: "apiKey", label: "API key" },
  { value: "digest", label: "Digest" }, { value: "ntlm", label: "NTLM" }, { value: "negotiate", label: "Negotiate" },
] as const;
const places = [{ value: "headers", label: "Header" }, { value: "params", label: "Query" }] as const;

/** Marks a password, token or key written into the file as is; saving the file asks first (see Environments). */
function LiteralMark({ text }: { text: string }) {
  if (!isLiteral(text)) return null;
  return <span className="visual-auth-literal" role="img" aria-label="Written in the file as is" data-tooltip="Written in the file as is. Use a {{variable}} from a secrets file.">
    <TriangleAlert size={14} aria-hidden="true" />
  </span>;
}

/**
 * A request's authentication: none, Basic (`[BasicAuth]`), a Bearer token (an `Authorization: Bearer …` header), an
 * API key (a header or `[Query]` row), or Digest / NTLM / Negotiate (`[Options]` user plus that switch). Credentials
 * set any other way, or more than one way, are shown but not converted (see auth.ts): the picker locks and Edit in
 * Raw opens the request.
 */
export function AuthEditor({ document, entry, onEditInRaw }: { document: DocumentController; entry: EntryProjection; onEditInRaw: (from: number, to: number) => void }) {
  const auth = authOf(entry);
  const disabled = !entry.editable;
  // The request isn't in the file until it has a URL (see VisualRequestEditor's draft).
  const waiting = !!entry.draft;
  const credentials = (part: "user" | "password") => (value: string) => document.applyVisual({ kind: "credentials", entry: entry.index, part, value });
  const scheme = auth.type === "digest" || auth.type === "ntlm" || auth.type === "negotiate";
  return (
    <div className="visual-auth">
      <div className="visual-assert-line">
        <Select aria-label={`Request ${entry.index + 1} auth type`} value={auth.type === "other" ? null : auth.type} placeholder="Other"
          isDisabled={disabled || waiting || auth.type === "other"} options={[...types]}
          onChange={(type) => void document.applyVisual({ kind: "authType", entry: entry.index, type })} />
        {auth.type === "apiKey" && (
          <Select aria-label="API key goes in" value={auth.list} isDisabled={disabled} options={[...places]}
            onChange={(place) => void document.applyVisual({ kind: "apiKeyIn", entry: entry.index, in: place })} />
        )}
      </div>
      {auth.type === "other" && <p role="status" className="entry-card-problem">
        {auth.reason}
        <button type="button" className="ml-2 underline" onClick={() => onEditInRaw(entry.range.from, entry.range.to)}>Edit in Raw</button>
      </p>}
      {auth.type === "basic" && (
        <div className="visual-auth-fields">
          <span className="text-xs text-muted">User</span>
          <SourceField label="Basic auth user" value={auth.row?.key.text ?? ""} placeholder="name or {{variable}}" disabled={disabled} onChange={credentials("user")} />
          <span />
          <span className="text-xs text-muted">Password</span>
          <SourceField label="Basic auth password" value={auth.row?.value.text ?? ""} placeholder="{{password}}" disabled={disabled || !auth.row} onChange={credentials("password")} />
          <LiteralMark text={auth.row?.value.text ?? ""} />
        </div>
      )}
      {scheme && (
        <div className="visual-auth-fields">
          <span className="text-xs text-muted">User</span>
          <SourceField label="Auth user" value={auth.user.text} placeholder="name or {{variable}}" disabled={disabled} onChange={credentials("user")}
            valid={(text) => !text.includes(":")} invalid="Not saved: a user can't contain “:”" />
          <span />
          <span className="text-xs text-muted">Password</span>
          <SourceField label="Auth password" value={auth.password.text} placeholder="{{password}}" disabled={disabled} onChange={credentials("password")} />
          <LiteralMark text={auth.password.text} />
        </div>
      )}
      {auth.type === "apiKey" && (
        <div className="visual-auth-fields">
          <span className="text-xs text-muted">Name</span>
          <SourceField label="API key name" value={auth.row.key.text} placeholder="X-API-Key" disabled={disabled}
            valid={isApiKeyName} invalid="Not saved: use a key name such as X-API-Key, api_key or X-Auth-Token. Other names go in Headers or Params."
            onChange={(value) => document.applyVisual({ kind: "cell", entry: entry.index, list: auth.list, row: auth.index, part: "key", value })} />
          <span />
          <span className="text-xs text-muted">Value</span>
          <SourceField label="API key value" value={auth.row.value.text} placeholder="{{api_key}}" disabled={disabled}
            onChange={(value) => document.applyVisual({ kind: "cell", entry: entry.index, list: auth.list, row: auth.index, part: "value", value })} />
          <LiteralMark text={auth.row.value.text} />
        </div>
      )}
      {auth.type === "bearer" && (
        <div className="visual-auth-fields">
          <span className="text-xs text-muted">Token</span>
          <SourceField label="Bearer token" value={auth.token.text} placeholder="{{token}}" disabled={disabled}
            onChange={(value) => document.applyVisual({ kind: "bearer", entry: entry.index, value })} />
          <LiteralMark text={auth.token.text} />
        </div>
      )}
    </div>
  );
}
