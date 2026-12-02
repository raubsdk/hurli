import { Check, Code2, Plus, X } from "lucide-react";
import { Select } from "../../../components/ui/select";
import type { DocumentController, VisualResult } from "../DocumentController";
import type { AssertEdit, QueryEdit } from "../patches";
import type { Assertion, EntryProjection } from "../projection";
import {
  assertText, CERTIFICATE_ATTRIBUTES, COOKIE_ATTRIBUTES, FILTERS, PREDICATES, QUERIES, VALUE_LABELS,
  type ArgKind, type AssertSpec, type ValueKind,
} from "../asserts";
import { SourceField } from "./SourceField";

/** Placeholders for each query's and filter's arguments, in order. */
const ARG_HINTS: Record<string, string[]> = {
  header: ["Name"], cookie: ["Name"], jsonpath: ["$.path"], xpath: ["//path"], regex: ["Pattern"], variable: ["Name"],
  nth: ["Index"], split: ["Separator"], replace: ["Find", "Replace with"], replaceRegex: ["Pattern", "Replace with"],
  urlQueryParam: ["Name"], toDate: ["Format"], format: ["Format"], dateFormat: ["Format"], decode: ["Encoding"],
};
const VALUE_HINTS: Partial<Record<ValueKind, string>> = { string: "Text", number: "0", variable: "name", regex: "Pattern", hex: "00ff", base64: "AA==", file: "path" };

const options = (names: string[]) => names.map((name) => ({ value: name, label: name }));
const queryOptions = options(Object.keys(QUERIES));
const filterOptions = options(Object.keys(FILTERS));
const predicateOptions = options(Object.keys(PREDICATES));

/** What one row shows: an existing line's parts, or the new-assertion placeholder. */
interface RowModel {
  query: string;
  queryArgs: string[];
  filters: { name: string; args: string[] }[];
  not: boolean;
  predicate: string;
  valueKind: ValueKind | "other";
  value: string;
}

const fromSource = ({ parts }: Assertion): RowModel | null => parts && {
  query: parts.query.name, queryArgs: parts.query.args.map((arg) => arg.text),
  filters: parts.filters.map((filter) => ({ name: filter.name, args: filter.args.map((arg) => arg.text) })),
  not: !!parts.not, predicate: parts.predicate.name,
  valueKind: parts.predicate.value?.kind ?? "string", value: parts.predicate.value?.content.text ?? "",
};

/** What "+" adds, shown muted beneath the rows until clicked. */
const NEW_ASSERT: AssertSpec = { query: "status", queryArgs: [], filters: [], not: false, predicate: "==", valueKind: "number", value: "200" };
const newAssertModel: RowModel = { ...NEW_ASSERT };

/** One argument: a certificate attribute picker, a cookie's name and attribute, or a text field. */
function ArgField({ kind, query, text, label, hint, disabled, onChange }: {
  kind: ArgKind; query: string; text: string; label: string; hint?: string; disabled: boolean;
  onChange: (value: string) => Promise<VisualResult> | void;
}) {
  if (kind === "certificate") {
    return <Select aria-label={label} value={text || "Subject"} isDisabled={disabled} options={options(CERTIFICATE_ATTRIBUTES)} onChange={(value) => void onChange(value)} />;
  }
  if (query === "cookie") {
    // `name[attribute]`: the name as text, the attribute picked (none reads the cookie's value).
    const [, name = "", attribute = ""] = /^(.*?)(?:\[([^\]]*)\])?$/.exec(text) ?? [];
    const compose = (nextName: string, nextAttribute: string) => `${nextName}${nextAttribute ? `[${nextAttribute}]` : ""}`;
    return <>
      <SourceField label={`${label} name`} value={name} placeholder="Name" disabled={disabled} className="min-w-24 flex-1"
        onChange={(value) => onChange(compose(value, attribute))} />
      <Select aria-label={`${label} attribute`} value={attribute || "-"} isDisabled={disabled}
        options={[{ value: "-", label: "Value" }, ...options(COOKIE_ATTRIBUTES.filter((name) => name !== "Value"))]}
        onChange={(value) => void onChange(compose(name, value === "-" ? "" : value))} />
    </>;
  }
  return <SourceField label={label} value={text} placeholder={hint ?? (kind === "integer" ? "0" : "")} disabled={disabled} className="min-w-24 flex-1" onChange={onChange} />;
}

/** The query, its arguments and filters: the first line of an assertion, and a capture's value (RowsEditor). */
export function QueryFields({ model, label, disabled, onEdit }: {
  model: Pick<RowModel, "query" | "queryArgs" | "filters">; label: string; disabled: boolean;
  onEdit: (edit: QueryEdit) => Promise<VisualResult> | void;
}) {
  return (
    <div className="visual-assert-line">
      <Select aria-label={`${label} query`} value={model.query} isDisabled={disabled} options={queryOptions} className="font-mono"
        onChange={(name) => void onEdit({ part: "query", name })} />
      {(QUERIES[model.query] ?? []).map((kind, at) => (
        <ArgField key={`${model.query}-${at}`} kind={kind} query={model.query} text={model.queryArgs[at] ?? ""} label={`${label} ${model.query} argument`}
          hint={ARG_HINTS[model.query]?.[at]} disabled={disabled} onChange={(value) => onEdit({ part: "queryArg", index: at, value })} />
      ))}
      {model.filters.map((filter, index) => (
        <span key={index} className="visual-assert-filter">
          <Select aria-label={`${label} filter ${index + 1}`} value={filter.name} isDisabled={disabled} options={filterOptions} className="font-mono"
            onChange={(name) => void onEdit({ part: "filter", filter: index, name })} />
          {(FILTERS[filter.name] ?? []).map((kind, at) => (
            <ArgField key={`${filter.name}-${at}`} kind={kind} query="" text={filter.args[at] ?? ""} label={`${label} ${filter.name} argument ${at + 1}`}
              hint={ARG_HINTS[filter.name]?.[at]} disabled={disabled} onChange={(value) => onEdit({ part: "filterArg", filter: index, index: at, value })} />
          ))}
          <button type="button" className="collection-action" aria-label={`Remove filter ${filter.name}`} data-tooltip="Remove filter" disabled={disabled}
            onClick={() => void onEdit({ part: "removeFilter", filter: index })}>
            <X size={14} aria-hidden="true" />
          </button>
        </span>
      ))}
      {!disabled && <Select aria-label={`${label}: add filter`} value={null} placeholder="+ Filter" options={filterOptions} className="visual-assert-add font-mono"
        onChange={(name) => void onEdit({ part: "addFilter", name })} />}
    </div>
  );
}

/** The pickers and fields of one assertion. Every change goes through `onEdit`, as one part. */
function AssertFields({ model, label, disabled, onEdit, onEditInRaw }: {
  model: RowModel; label: string; disabled: boolean;
  onEdit: (edit: AssertEdit) => Promise<VisualResult> | void;
  onEditInRaw?: () => void;
}) {
  const kinds = PREDICATES[model.predicate] ?? [];
  const valueKind = model.valueKind;
  return (
    <>
      <QueryFields model={model} label={label} disabled={disabled} onEdit={onEdit} />
      <div className="visual-assert-line">
        <button type="button" className="visual-not font-mono" aria-pressed={model.not} aria-label={`${label}: negate`} data-tooltip={model.not ? "Remove not" : "Negate (not)"}
          disabled={disabled} onClick={() => void onEdit({ part: "not" })}>not</button>
        <Select aria-label={`${label} predicate`} value={model.predicate} isDisabled={disabled} options={predicateOptions} className="font-mono"
          onChange={(name) => void onEdit({ part: "predicate", name })} />
        {kinds.length > 0 && valueKind === "other" && <>
          <span className="visual-readonly visual-input min-w-24 flex-1">{model.value}</span>
          {onEditInRaw && <button type="button" className="collection-action" aria-label={`Edit ${label} in Raw`} data-tooltip="Edit in Raw" onClick={onEditInRaw}>
            <Code2 size={14} aria-hidden="true" />
          </button>}
        </>}
        {kinds.length > 0 && valueKind !== "other" && <>
          <Select aria-label={`${label} value type`} value={valueKind} isDisabled={disabled}
            options={kinds.map((kind) => ({ value: kind, label: VALUE_LABELS[kind] }))}
            onChange={(kind) => void onEdit({ part: "valueKind", kind })} />
          {valueKind === "boolean" && <Select aria-label={`${label} value`} value={model.value === "false" ? "false" : "true"} isDisabled={disabled}
            options={options(["true", "false"])} onChange={(value) => void onEdit({ part: "value", value })} />}
          {valueKind !== "boolean" && valueKind !== "null" && <SourceField label={`${label} value`} value={model.value} placeholder={VALUE_HINTS[valueKind]}
            disabled={disabled} className="min-w-24 flex-1" onChange={(value) => onEdit({ part: "value", value })} />}
        </>}
      </div>
    </>
  );
}

/** A row's pass/fail mark from the last run, when that run reached it and the file hasn't changed since. */
function Result({ result }: { result?: { success: boolean; message: string | null } }) {
  if (!result) return null;
  const text = result.success ? "Passed in the last run" : result.message ?? "Failed in the last run";
  return (
    <span role="img" className="visual-assert-result" data-ok={result.success || undefined} aria-label={result.success ? text : `Failed in the last run: ${text}`} data-tooltip={text}>
      {result.success ? <Check size={14} aria-hidden="true" /> : <X size={14} aria-hidden="true" />}
    </span>
  );
}

const isStatus = (text: string) => !text.trim() || /^(\d{3}|\*)$/.test(text.trim());

/**
 * The response's expected status and `[Asserts]` lines, each as pickers for its query, filters, `not`, predicate and
 * value (see asserts.ts). Every change rewrites only that part of the line; a disabled line is commented out with
 * `#~ `, like other rows. A disabled line that doesn't read as an assertion shows as text.
 */
export function AssertsEditor({ document, entry, onEditInRaw, results }: {
  document: DocumentController; entry: EntryProjection; onEditInRaw: (from: number, to: number) => void;
  /** The last run's results by source line (see runsByEntry); absent with no run, or once the file has changed. */
  results?: Map<number, { success: boolean; message: string | null }>;
}) {
  const disabled = !entry.editable;
  const resultAt = (offset: number) => results?.get(document.state.doc.lineAt(offset).number);
  // The request isn't in the file until it has a URL (see VisualRequestEditor's draft).
  const waiting = !!entry.draft;
  // Writes the placeholder's line; it then shows as an ordinary row, editable, with a new placeholder beneath it.
  const add = () => void document.applyVisual({ kind: "addAssert", entry: entry.index, text: assertText(NEW_ASSERT) });
  return (
    <div className="visual-asserts" role="list" aria-label="Assertions">
      <div className="visual-assert-line">
        <span className="text-xs text-muted">Status</span>
        <SourceField label="Expected status" value={entry.status?.text ?? ""} placeholder="200" disabled={disabled || waiting} valid={isStatus} invalid="Not saved: a status is three digits, or * for any"
          className="w-20 font-mono" onChange={(value) => document.applyVisual({ kind: "status", entry: entry.index, value })} />
        {entry.status && <Result result={resultAt(entry.status.from)} />}
      </div>
      {entry.asserts.map((row, index) => {
        const model = fromSource(row);
        const label = `Assertion ${index + 1}`;
        // `#~` marks one line, so an assertion spanning several (a ``` value) is turned off in Raw.
        const multiline = row.enabled && row.text.includes("\n");
        return (
          <div key={index} role="listitem" className="visual-assert" data-row-disabled={!row.enabled || undefined}>
            <input type="checkbox" className="visual-toggle" checked={row.enabled} disabled={disabled || multiline}
              aria-label={`${row.enabled ? "Disable" : "Enable"} ${label.toLowerCase()}`} data-tooltip={multiline ? "Turn off in Raw (spans several lines)" : row.enabled ? "Disable" : "Enable"}
              onChange={() => void document.applyVisual({ kind: "toggle", entry: entry.index, list: "asserts", row: index })} />
            <div className="visual-assert-fields">
              {model ? <AssertFields model={model} label={label} disabled={disabled} onEditInRaw={() => onEditInRaw(row.line.from, row.line.to)}
                onEdit={(edit) => document.applyVisual({ kind: "assert", entry: entry.index, row: index, edit })} />
                : <span className="visual-readonly visual-input font-mono">{row.text}</span>}
            </div>
            <span className="visual-assert-end">
              {row.enabled && <Result result={resultAt(row.line.from)} />}
              <button type="button" className="collection-action" aria-label={`Remove ${label.toLowerCase()}`} data-tooltip="Remove assertion" disabled={disabled}
                onClick={() => void document.applyVisual({ kind: "remove", entry: entry.index, list: "asserts", row: index })}>
                <X size={14} aria-hidden="true" />
              </button>
            </span>
          </div>
        );
      })}
      {!disabled && (
        <div role="listitem" className="visual-assert visual-assert-placeholder">
          <span />
          <div className="visual-assert-fields" inert aria-hidden="true">
            <AssertFields model={newAssertModel} label="New assertion" disabled onEdit={() => {}} />
          </div>
          <span />
          <button type="button" className="visual-assert-new" aria-label="Add assertion" data-tooltip={waiting ? "Enter a URL first" : "Add assertion"}
            disabled={waiting} onClick={add}>
            <Plus size={16} aria-hidden="true" />
          </button>
        </div>
      )}
      {!entry.asserts.length && disabled && <p className="px-1 text-xs text-muted">No assertions.</p>}
    </div>
  );
}
