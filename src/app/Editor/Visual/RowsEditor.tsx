import { Paperclip, Plus, X } from "lucide-react";
import { open } from "@tauri-apps/plugin-dialog";
import type { DocumentController } from "../DocumentController";
import { hurlFilename, unfinishedTemplate, type RowList } from "../patches";
import type { EntryProjection } from "../projection";
import { SourceField } from "./SourceField";
import { useKept, type CardView } from "./EntryCard";
import { QueryFields } from "./AssertsEditor";
import { VariableInput } from "./VariableInput";

const nouns = { headers: "header", params: "parameter", captures: "capture", form: "form field", multipart: "part" } as const;


/**
 * Header, query-param or capture rows of one request, in source order. Duplicates are separate rows. The leftmost toggle
 * disables a row by commenting its line out with Hurli's `#~ ` marker (see projection.ts), and enables it by removing
 * the marker, so the file stays the only record. A URL query pair can't be commented out, so disabling one moves it
 * into [Query] as a disabled line (enabling it then leaves it there: Hurl sends [Query] params in the query string).
 */
export function RowsEditor({ document, entry, list, view }: { document: DocumentController; entry: EntryProjection; list: Exclude<RowList, "url" | "asserts">; view?: CardView }) {
  const rows = { headers: entry.headers, params: entry.params, captures: entry.captures, form: entry.form, multipart: entry.multipart }[list];
  const noun = nouns[list];
  const [draft, setDraft] = useKept(view, `new ${list}`, { key: "", value: "" });
  // A capture needs a query (`jsonpath "$.token"`); a header or param may be empty.
  const incomplete = !draft.key.trim() || (list === "captures" && !draft.value.trim()) || unfinishedTemplate(draft.key + draft.value);
  const disabled = !entry.editable;
  // The request isn't in the file until it has a URL (see VisualRequestEditor's draft), so rows wait for one.
  const waiting = !!entry.draft;
  // A file part: pick it, and its value becomes `file,path;` (Hurl infers the content type from the extension).
  const chooseFile = async () => {
    const folder = document.untitled ? document.directory : document.path.slice(0, document.path.lastIndexOf("/"));
    const picked = await open({ multiple: false, directory: false, defaultPath: folder ?? undefined });
    if (typeof picked !== "string") return;
    setDraft((current) => ({ key: current.key || "file", value: `file,${hurlFilename(picked, folder)};` }));
  };
  const add = () => {
    if (incomplete || waiting) return;
    void document.applyVisual({ kind: "add", entry: entry.index, list, key: draft.key, value: draft.value }).then((result) => {
      if (result === "applied") setDraft({ key: "", value: "" });
    });
  };
  return (
    <div className="visual-rows" role="table" aria-label={list === "headers" ? "Headers" : list === "captures" ? "Captures" : list === "form" ? "Form fields" : "Query parameters"}>
      {list === "params" && entry.urlParams.map((param, index) => (
        <div key={`url-${index}`} role="row" className="visual-row">
          <span role="cell" className="flex items-center">
            <input type="checkbox" className="visual-toggle" checked disabled={disabled}
              aria-label={`Disable URL parameter ${param.key.text}`} data-tooltip={"Disable"}
              onChange={() => void document.applyVisual({ kind: "toggle", entry: entry.index, list: "url", row: index })} />
          </span>
          <span role="cell" className="contents"><SourceField label={`URL parameter ${index + 1} name`} value={param.key.text} disabled={disabled}
            onChange={(value) => document.applyVisual({ kind: "cell", entry: entry.index, list: "url", row: index, part: "key", value })} /></span>
          <span role="cell" className="contents"><SourceField label={`URL parameter ${index + 1} value`} value={param.value.text} disabled={disabled}
            onChange={(value) => document.applyVisual({ kind: "cell", entry: entry.index, list: "url", row: index, part: "value", value })} /></span>
          <span role="cell" className="flex items-center">
            <span className="visual-badge" data-tooltip="Written in the URL's query string; edits change the URL">in URL</span>
            <button type="button" className="collection-action" aria-label={`Remove URL parameter ${param.key.text}`} data-tooltip="Remove parameter from the URL" disabled={disabled}
              onClick={() => void document.applyVisual({ kind: "remove", entry: entry.index, list: "url", row: index })}>
              <X size={14} aria-hidden="true" />
            </button>
          </span>
        </div>
      ))}
      {rows.map((row, index) => (
        <div key={index} role="row" className="visual-row" data-row-disabled={!row.enabled || undefined}>
          <span role="cell" className="flex items-center">
            <input type="checkbox" className="visual-toggle" checked={row.enabled} disabled={disabled}
              aria-label={`${row.enabled ? "Disable" : "Enable"} ${noun} ${row.key.text}`} data-tooltip={row.enabled ? "Disable" : "Enable"}
              onChange={() => void document.applyVisual({ kind: "toggle", entry: entry.index, list, row: index })} />
          </span>
          <span role="cell" className="contents"><SourceField label={`${noun} ${index + 1} name`} value={row.key.text} disabled={disabled}
            onChange={(value) => document.applyVisual({ kind: "cell", entry: entry.index, list, row: index, part: "key", value })} /></span>
          {/* An enabled capture the grammar reads gets the assertion pickers; anything else edits as text. */}
          {row.query ? <span role="cell" className="min-w-0">
            <QueryFields label={`${noun} ${row.key.text}`} disabled={disabled}
              model={{ query: row.query.query.name, queryArgs: row.query.query.args.map((arg) => arg.text), filters: row.query.filters.map((filter) => ({ name: filter.name, args: filter.args.map((arg) => arg.text) })) }}
              onEdit={(edit) => document.applyVisual({ kind: "capture", entry: entry.index, row: index, edit })} />
          </span>
          : <span role="cell" className="contents"><SourceField label={`${noun} ${index + 1} ${list === "captures" ? "query" : "value"}`} value={row.value.text} disabled={disabled}
            onChange={(value) => document.applyVisual({ kind: "cell", entry: entry.index, list, row: index, part: "value", value })} /></span>}
          <span role="cell">
            <button type="button" className="collection-action" aria-label={`Remove ${noun} ${row.key.text}`} data-tooltip={`Remove ${noun}`} disabled={disabled}
              onClick={() => void document.applyVisual({ kind: "remove", entry: entry.index, list, row: index })}>
              <X size={14} aria-hidden="true" />
            </button>
          </span>
        </div>
      ))}
      {!disabled && (
        <div role="row" className="visual-row" onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); add(); } }}>
          <span role="cell" />
          <span role="cell" className="contents"><VariableInput aria-label={`New ${noun} name`} placeholder="Name" className="visual-input" spellCheck={false}
            value={draft.key} aria-invalid={unfinishedTemplate(draft.key) || undefined}
            onValueChange={(key) => setDraft({ ...draft, key })} /></span>
          <span role="cell" className="contents"><VariableInput aria-label={`New ${noun} ${list === "captures" ? "query" : "value"}`} placeholder={list === "captures" ? 'Query, e.g. jsonpath "$.token"' : list === "multipart" ? "Value, or file,path;" : "Value"} className="visual-input" spellCheck={false}
            value={draft.value} aria-invalid={unfinishedTemplate(draft.value) || undefined}
            onValueChange={(value) => setDraft({ ...draft, value })} /></span>
          <span role="cell" className="flex items-center">
            {list === "multipart" && <button type="button" className="collection-action" aria-label="Choose a file for this part" data-tooltip="Choose file" disabled={waiting} onClick={() => void chooseFile()}>
              <Paperclip size={14} aria-hidden="true" />
            </button>}
            <button type="button" className="collection-action" aria-label={`Add ${noun}`} data-tooltip={waiting ? "Enter a URL first" : `Add ${noun} (Enter)`} disabled={incomplete || waiting} onClick={add}>
              <Plus size={14} aria-hidden="true" />
            </button>
          </span>
        </div>
      )}
      {!rows.length && !(list === "params" && entry.urlParams.length) && disabled && <p className="px-1 text-xs text-muted">No {noun}s.</p>}
    </div>
  );
}
