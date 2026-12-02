import { useState, type SetStateAction } from "react";
import { ArrowDownToLine, ChevronRight, Code2, Eye, EyeOff, LoaderCircle, Play, Trash2 } from "lucide-react";
import { useWorkbench } from "@artisansdk/workbench/react";
import { Button as AriaButton, Tab, TabList, TabPanel, Tabs, type Key } from "react-aria-components";
import { Collapsible, CollapsibleContent } from "../../../components/ui/collapsible";
import { Select } from "../../../components/ui/select";
import type { DocumentController } from "../DocumentController";
import type { EntryProjection } from "../projection";
import { composedUrl } from "../patches";
import { RowsEditor } from "./RowsEditor";
import { BodyEditor } from "./BodyEditor";
import { AssertsEditor } from "./AssertsEditor";
import { AuthEditor } from "./AuthEditor";
import { authOf } from "../auth";
import { SourceField } from "./SourceField";
import type { EntryRun } from "./runs";

export interface CardView { expanded: boolean; tab: Key; kept: Record<string, unknown> }

/**
 * useState for what a card's editors hold before it is in the file (a half-typed new row, a chosen body type). It is
 * kept in the card's CardView too, so a card that scrolls out of the mounted range comes back with it.
 */
export function useKept<T>(view: CardView | undefined, key: string, initial: T) {
  const [value, setValue] = useState<T>(() => (view && key in view.kept ? view.kept[key] as T : initial));
  const set = (next: SetStateAction<T>) => setValue((current) => {
    const value = typeof next === "function" ? (next as (current: T) => T)(current) : next;
    if (view) view.kept[key] = value;
    return value;
  });
  return [value, set] as const;
}

const methods = ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"];


/** The last run's result at the foot of a card: status, the values it captured for the requests below, failures. */
function LastRun({ run, index, onShowResponse }: { run: EntryRun | "not-run"; index: number; onShowResponse: () => void }) {
  // Captured values are hidden like passwords until revealed, one at a time; the dots don't give away the length.
  const [revealed, setRevealed] = useState<ReadonlySet<string>>(new Set());
  const toggle = (name: string) => setRevealed((current) => {
    const next = new Set(current);
    if (!next.delete(name)) next.add(name);
    return next;
  });
  if (run === "not-run") return <p className="entry-run-details text-xs text-muted">Not reached in the last run.</p>;
  return (
    <section className="entry-run-details" aria-label={`Request ${index + 1} last run`}>
      <div className="flex items-center gap-2 text-xs">
        <span className="entry-run" data-ok={run.ok || undefined}>{run.status ?? "No response"}</span>
        <span className="text-muted tabular-nums">{run.time} ms{run.stale ? " · before your latest edits" : ""}</span>
        {run.status !== null && <button type="button" className="ml-auto underline" onClick={onShowResponse}>View response</button>}
      </div>
      {run.captures.length > 0 && (
        <dl className="entry-run-captures">
          {run.captures.map((capture) => {
            const shown = revealed.has(capture.name);
            return (
              <div key={capture.name} className="contents">
                <dt className="font-mono">{capture.name}</dt>
                <dd className="flex min-w-0 items-center gap-1">
                  {/* Hidden: asterisks, Hurl's redaction marker, about as long as the value (capped; long tokens truncate anyway). */}
                  {shown ? <span className="truncate font-mono" title={capture.value}>{capture.value}</span>
                    : <span className="truncate font-mono text-muted" aria-label="Hidden value">{"*".repeat(Math.min(Math.max(capture.value.length, 3), 40))}</span>}
                  <button type="button" className="collection-action shrink-0" aria-label={`${shown ? "Hide" : "Show"} ${capture.name}`} aria-pressed={shown}
                    data-tooltip={shown ? "Hide value" : "Show value"} onClick={() => toggle(capture.name)}>
                    {shown ? <EyeOff size={14} aria-hidden="true" /> : <Eye size={14} aria-hidden="true" />}
                  </button>
                </dd>
              </div>
            );
          })}
        </dl>
      )}
      {[...run.failed, ...(run.error ? [run.error] : [])].map((message, at) => <p key={at} className="entry-run-failure whitespace-pre-wrap">{message}</p>)}
    </section>
  );
}

/** One request of the file: a collapsible card with its method, URL, query params and headers. */
export function EntryCard({ document, entry, problem, onEditInRaw, isNew = false, onDraftMethod, onDraftUrl, run = null, running = false, inRun = false, onRunToHere, onRunOnly, onShowResponse, view }: {
  document: DocumentController;
  entry: EntryProjection;
  /** This request in the last run, "not-run" when the run stopped before it, null with no run (or while one runs). */
  run?: EntryRun | "not-run" | null;
  /** A run is in progress (any file): Run to here waits. */
  running?: boolean;
  /** The run in progress includes this request. */
  inRun?: boolean;
  /** Runs the file's requests up to and including this one. */
  /** Requests 1 to this one. */
  onRunToHere?: () => void;
  /** This request alone; its {{captures}} from earlier requests aren't set. */
  onRunOnly?: () => void;
  onShowResponse?: () => void;
  /** A hurlfmt message for a line in this request. */
  problem: string | null;
  onEditInRaw: (from: number, to: number) => void;
  /** Just added with Add request: its URL takes focus. */
  isNew?: boolean;
  /** For the draft card: its method and URL aren't in the file yet, so the editor creates the request from them. */
  onDraftMethod?: (method: string) => void;
  onDraftUrl?: (url: string) => void;
  /** Whether the card is expanded and which tab shows, kept by the list so a card that scrolls far away (and is
   *  unmounted, see VisualRequestEditor) comes back as it was. */
  view?: CardView;
}) {
  const method = entry.method?.text ?? "";
  const disabled = !entry.editable;
  const workbench = useWorkbench();
  const remove = () => void document.applyVisual({ kind: "removeEntry", entry: entry.index }).then((result) => {
    if (result === "applied") workbench.toast(`Request ${entry.index + 1} deleted.`, { action: { label: "Undo", onClick: () => { document.history("undo"); } } });
  });
  return (
    <Collapsible defaultExpanded={view?.expanded ?? true} onExpandedChange={(expanded) => { if (view) view.expanded = expanded; }} className="entry-card" data-readonly={disabled || undefined}>
      {({ isExpanded }) => <>
        <div className="entry-card-header">
          <AriaButton slot="trigger" className="entry-card-trigger">
            <ChevronRight size={14} aria-hidden="true" className="file-tree-chevron" style={{ transform: isExpanded ? "rotate(90deg)" : undefined }} />
            <span className="text-muted tabular-nums">{entry.index + 1}</span>
            <span className="http-method font-mono text-xs font-semibold" data-method={method}>{method || "?"}</span>
            <span className="min-w-0 truncate font-mono text-xs">{entry.url?.text ?? ""}</span>
            {inRun ? <LoaderCircle size={14} aria-label="Running" className="ml-auto shrink-0 text-muted motion-safe:animate-spin" />
              : run && run !== "not-run" && <span className="entry-run ml-auto shrink-0 text-xs" data-ok={run.ok || undefined}>{run.status ?? "!"}</span>}
          </AriaButton>
          {/* The first request alone is also "to here", so it gets just the one button. */}
          <button type="button" className="collection-action" aria-label={`Run only request ${entry.index + 1}`} data-tooltip={entry.index ? "Run only this request" : "Run this request"}
            disabled={running || entry.draft || !onRunOnly} onClick={onRunOnly}>
            <Play size={14} aria-hidden="true" />
          </button>
          {entry.index > 0 && <button type="button" className="collection-action" aria-label={`Run requests 1 to ${entry.index + 1}`} data-tooltip={`Run to here (requests 1–${entry.index + 1})`}
            disabled={running || entry.draft || !onRunToHere} onClick={onRunToHere}>
            <ArrowDownToLine size={14} aria-hidden="true" />
          </button>}
          <button type="button" className="collection-action" aria-label={`Edit request ${entry.index + 1} in Raw`} data-tooltip="Edit in Raw"
            onClick={() => onEditInRaw(entry.range.from, entry.range.to)}>
            <Code2 size={14} aria-hidden="true" />
          </button>
          <button type="button" className="collection-action entry-card-delete" aria-label={`Delete request ${entry.index + 1}`} data-tooltip="Delete request" disabled={entry.draft} onClick={remove}>
            <Trash2 size={14} aria-hidden="true" />
          </button>
        </div>
        <CollapsibleContent>
          <div className="entry-card-body">
            {(disabled || problem) && <p role="alert" className="entry-card-problem">
              {disabled ? entry.reason : problem}
              <button type="button" className="ml-2 underline" onClick={() => onEditInRaw(entry.range.from, entry.range.to)}>Edit in Raw</button>
            </p>}
            <div className="flex min-w-0 items-center gap-2">
              <Select aria-label={`Request ${entry.index + 1} method`} value={method || "GET"} isDisabled={disabled} className="http-method font-mono" data-method={method}
                onChange={(value) => entry.draft ? onDraftMethod?.(value) : void document.applyVisual({ kind: "method", entry: entry.index, value })}
                options={(methods.includes(method) || !method ? methods : [method, ...methods]).map((value) => ({ value, label: value, className: "http-method font-mono", data: { "data-method": value } }))} />
              {/* The URL as sent: the URL line plus the enabled [Query] params, edited as one (the "composeUrl" intent). */}
              <SourceField label={`Request ${entry.index + 1} URL`} value={composedUrl(entry)} disabled={disabled} autoFocus={isNew} className="min-w-0 flex-1 font-mono"
                placeholder="https://example.com" onChange={(value) => entry.draft ? onDraftUrl?.(value) : document.applyVisual({ kind: "composeUrl", entry: entry.index, value })} />
            </div>
            <Tabs defaultSelectedKey={view?.tab ?? "headers"} onSelectionChange={(tab) => { if (view) view.tab = tab; }} className="mt-3">
              <TabList aria-label={`Request ${entry.index + 1} sections`} className="response-tabs">
                <Tab id="headers" className="response-tab">Headers{entry.headers.length ? ` (${entry.headers.length})` : ""}</Tab>
                <Tab id="params" className="response-tab">Params{(entry.params.length + entry.urlParams.length) ? ` (${entry.params.length + entry.urlParams.length})` : ""}</Tab>
                <Tab id="auth" className="response-tab">Auth{authOf(entry).type !== "none" ? " •" : ""}</Tab>
                <Tab id="body" className="response-tab">Body{entry.body || entry.formSection || entry.multipartSection ? " •" : ""}</Tab>
                <Tab id="captures" className="response-tab">Captures{entry.captures.length ? ` (${entry.captures.length})` : ""}</Tab>
                <Tab id="asserts" className="response-tab">Asserts{entry.asserts.length ? ` (${entry.asserts.length})` : ""}</Tab>
              </TabList>
              <TabPanel id="headers" className="mt-2"><RowsEditor view={view} document={document} entry={entry} list="headers" /></TabPanel>
              <TabPanel id="params" className="mt-2"><RowsEditor view={view} document={document} entry={entry} list="params" /></TabPanel>
              <TabPanel id="auth" className="mt-2"><AuthEditor document={document} entry={entry} onEditInRaw={onEditInRaw} /></TabPanel>
              <TabPanel id="body" className="mt-2"><BodyEditor view={view} document={document} entry={entry} onEditInRaw={() => onEditInRaw(entry.body?.span.from ?? (entry.formSection ?? entry.multipartSection)?.from ?? entry.bodyInsert, entry.body?.span.to ?? (entry.formSection ?? entry.multipartSection)?.to ?? entry.bodyInsert)} /></TabPanel>
              <TabPanel id="captures" className="mt-2"><RowsEditor view={view} document={document} entry={entry} list="captures" /></TabPanel>
              <TabPanel id="asserts" className="mt-2"><AssertsEditor document={document} entry={entry} onEditInRaw={onEditInRaw} results={run && run !== "not-run" && !run.stale ? run.asserts : undefined} /></TabPanel>
            </Tabs>
            {inRun && <p role="status" className="entry-run-details flex items-center gap-2 text-xs text-muted"><LoaderCircle size={12} aria-hidden="true" className="motion-safe:animate-spin" /> Running…</p>}
            {!inRun && run && <LastRun run={run} index={entry.index} onShowResponse={() => onShowResponse?.()} />}
          </div>
        </CollapsibleContent>
      </>}
    </Collapsible>
  );
}
