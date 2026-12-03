import { Suspense, lazy, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { ChevronRight, ChevronUp, Copy, Download, History, Maximize2, Minimize2, Minus, Search, WrapText } from "lucide-react";
import { openSearchPanel } from "@codemirror/search";
import type { EditorView } from "@codemirror/view";
import { useService, useSignal } from "@artisansdk/architect/react";
import { useWorkbench } from "@artisansdk/workbench/react";
import { invoke } from "@tauri-apps/api/core";
import { DocumentController } from "../Editor/DocumentController";
import { Execution, type RunResult, type SavedRun } from "./Execution";
import { EditorSettings, type ResponseView } from "../Preferences/EditorSettings";
import { Select } from "../../components/ui/select";
import { Collapsible, CollapsibleContent } from "../../components/ui/collapsible";
import { Button as AriaButton, Menu, MenuItem, MenuTrigger, Popover, Tab, TabList, TabPanel, Tabs } from "react-aria-components";
import { JsonRenderer, ResponseRenderer, type BodyFormat } from "./renderers";
import { BodyViewer } from "./BodyViewer";
import { IMAGE_LIMIT, VIEW_LIMIT, formatBytes, useBody, useBytes, useImage, viewed } from "./useBody";
import { HexView } from "./HexView";
import { ImagePreview } from "./ImagePreview";
import { Outcome } from "./Outcome";
import { Timing } from "./Timing";
import { endTiming } from "../Workbench/timing";
import { bodyFileName } from "./bodyFile";
import { ArchiveView } from "./ArchiveView";
import { decodeMsgpack, decodeProtobuf, sniff, typedAs, type Special } from "./structured";

/** pdf.js is large, so it loads only when a PDF is shown. */
const PdfView = lazy(() => import("./PdfView"));
const JSON_LANGUAGE = new JsonRenderer().language;
/** The format picker's label for a body's own view. */
const SPECIAL_LABEL: Record<Special, string> = { pdf: "Preview", archive: "Contents", protobuf: "Decoded", msgpack: "Decoded" };

/** Pretty-printing runs in the page; past this size it would stall the UI, so Raw is shown instead. */
const PRETTY_LIMIT = 8 * 1024 * 1024;

/** `minimized`: collapsed to this toolbar; `onToggleMinimized` collapses or restores the panel (DocumentWorkspace owns it). */
export function ResponsePane({ document, minimized = false, onToggleMinimized }: { document: DocumentController; minimized?: boolean; onToggleMinimized?: () => void }) {
  const execution = useService(Execution);
  const workbench = useWorkbench();
  const { running: runsInProgress, results, focus } = useSignal(execution.state);
  const { version } = useSignal(document.changes);
  const record = results[document.path];
  const [selected, setSelected] = useState(0);
  const [expanded, toggle] = useExpanded();
  // Wrap, tab and body format are preferences (EditorSettings, saved on this device), so they survive this pane
  // unmounting (leaving for Settings, switching tabs) and restarts.
  const editorSettings = useService(EditorSettings);
  const { responseWrap: wrap, responseView: view, responseFormat: format, history } = useSignal(editorSettings.state);
  const setWrap = (next: boolean) => editorSettings.set({ responseWrap: next });
  const setView = (next: string) => editorSettings.set({ responseView: next as ResponseView });
  const setFormat = (next: BodyFormat) => editorSettings.set({ responseFormat: next });
  const running = !!runsInProgress[document.path];
  const calls = record?.result?.entries.flatMap((entry) => entry.calls.map((call, index) => ({ ...call, entry, index }))) ?? [];
  const position = Math.min(selected, calls.length - 1);
  const call = calls[position];
  // A card's "View response": show that request's (first) call, restoring the panel if it's minimized.
  useEffect(() => {
    if (!focus || focus.path !== document.path) return;
    const at = calls.findIndex((item) => item.entry.index === focus.entry);
    if (at >= 0) setSelected(at);
    if (minimized) onToggleMinimized?.();
  }, [focus?.seq]); // eslint-disable-line react-hooks/exhaustive-deps -- runs once per request
  const response = call?.response;
  const body = useBody(record?.id, response);
  useEffect(() => { if (body.done) endTiming("Response shown"); }, [body.done, record?.id]);
  const contentType = [...(response?.headers ?? [])].reverse().find((header) => header.name.toLowerCase() === "content-type")?.value ?? "";
  const renderer = ResponseRenderer.for(contentType);
  const imageType = contentType.split(";")[0].trim().toLowerCase();
  const viewer = useRef<EditorView | null>(null);
  const hexFind = useRef<(() => void) | null>(null);
  // What the viewer shows: the decoded body when Rust undid a Content-Encoding. `whole` is false when that stopped at the limit.
  const { path: shownBody, size, whole } = viewed(response);
  const previewable = body.binary && imageType.startsWith("image/") && size <= IMAGE_LIMIT && whole;
  // A binary body's bytes are read for Hex and for its own view; only an image on Preview reads them itself.
  const imageShown = previewable && format !== "hex";
  const bytes = useBytes(record?.id, response, body.binary && !imageShown);
  // PDFs and archives by their bytes, Protobuf and MessagePack by Content-Type (they can also read as text).
  const special = previewable ? null : body.binary ? sniff(bytes.bytes, contentType) : typedAs(contentType);
  const formats: { value: BodyFormat; label: string }[] = body.binary
    ? previewable ? [{ value: "rendered", label: "Preview" }, { value: "hex", label: "Hex" }]
      : special ? [{ value: "rendered", label: SPECIAL_LABEL[special] }, { value: "hex", label: "Hex" }] : []
    : special ? [{ value: "rendered", label: SPECIAL_LABEL[special] }, { value: "raw", label: "Raw" }] : renderer.formats;
  // The choice carries across responses when it applies; otherwise fall back to the renderer's first option.
  const shown = formats.some((option) => option.value === format) ? format : formats[0]?.value ?? "raw";
  // Binary bodies show as hex, except on an image's or a PDF's or archive's own view.
  const showHex = body.binary && !((previewable || special) && shown === "rendered");
  // An image loads only while Preview shows it.
  const image = useImage(record?.id, response, contentType, imageShown);
  // Protobuf and MessagePack as JSON-like text, from the bytes (a text body's UTF-8 gives them back exactly).
  const decoded = useMemo(() => {
    if (shown !== "rendered" || (special !== "protobuf" && special !== "msgpack")) return null;
    const source = body.binary ? bytes.bytes : body.complete ? new TextEncoder().encode(body.text) : null;
    if (!source) return null;
    try {
      return { text: special === "protobuf" ? decodeProtobuf(source) : decodeMsgpack(source), error: null };
    } catch (error) {
      return { text: null, error: `${error instanceof Error ? error.message : String(error)} Choose ${body.binary ? "Hex" : "Raw"} to see the bytes.` };
    }
  }, [shown, special, body.binary, body.complete, body.text, bytes.bytes]);
  // Pretty and Rendered need the whole body; until it's in, or when it's too large to format, show Raw.
  const effective = special ? shown : shown !== "raw" && (!body.complete || body.text.length > PRETTY_LIMIT) ? "raw" : shown;
  const pretty = useMemo(() => effective === "pretty" ? renderer.pretty(body.text) : null, [effective, renderer, body.text]);
  // Rendering reparses the page, so do it once per body rather than on every toolbar change.
  const rendered = useMemo(() => effective === "rendered" && renderer.render ? renderer.render(body.text, call?.request.url) : null, [effective, renderer, body.text, call?.request.url]);
  // The viewer stopped at its limit: text read that far, or hex of a body longer than it.
  const truncated = body.binary ? !imageShown && (size > VIEW_LIMIT || !whole) : body.done && !body.complete && !body.error;
  // The text viewer is on screen, so its find panel can open.
  const searchable = showHex ? !!bytes.bytes : decoded ? !!decoded.text : !body.binary && !!shownBody && size > 0 && body.loaded > 0 && !rendered && !special;
  const find = () => {
    if (showHex) return hexFind.current?.();
    if (!viewer.current) return;
    viewer.current.focus();
    openSearchPanel(viewer.current);
  };

  /** `decoded`: the body with its Content-Encoding undone; otherwise the bytes as received. */
  async function save(decoded: boolean) {
    if (!record || !response?.body) return;
    const encoding = response.decoded?.encoding ?? null;
    const name = bodyFileName(call.request.url, contentType, decoded ? null : encoding);
    try {
      if (await invoke<boolean>("save_body", { run: record.id, body: response.body, name, encoding: decoded ? encoding : null })) {
        workbench.toast("Response body saved.", { variant: "positive" });
      }
    } catch (error) {
      workbench.toast(String(error), { variant: "negative" });
    }
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(body.text);
      workbench.toast("Response body copied.", { variant: "positive" });
    } catch {
      workbench.toast("Could not copy the response body. Save it instead.", { variant: "negative" });
    }
  }

  return (
    <section className="response-pane" aria-label="Response" aria-busy={running || (!!response && !body.done)} data-expanded={expanded || undefined}>
      <Tabs selectedKey={view} onSelectionChange={(key) => setView(String(key))} className="flex min-h-0 flex-1 flex-col">
      <header className="response-toolbar">
        <h2 className="font-medium">Response</h2>
        {response && <span className="font-mono text-xs">
          {response.status} · {call.entry.time} ms · {formatBytes(response.size)}
          {response.decoded && <span data-tooltip={`Sent with Content-Encoding: ${response.decoded.encoding}; shown decoded`}> · decoded from {response.decoded.encoding}, {formatBytes(response.decoded.size)}{!response.decoded.complete && "+"}</span>}
        </span>}
        {running && <span role="status" className="text-xs text-muted">Sending…</span>}
        {record?.result?.success && <span className="text-xs text-muted" role="status">Passed</span>}
        {record?.at ? <span className="text-xs text-muted">From {new Date(record.at).toLocaleString()}</span>
          : record && !running && record.version !== version && <span className="text-xs text-muted">Source changed since this run</span>}
        {calls.length > 1 && (
          <Select aria-label="Response entry" value={String(position)} onChange={(value) => setSelected(Number(value))}
            options={calls.map((item, index) => ({ value: String(index), label: `Request ${item.entry.index}${item.entry.calls.length > 1 ? `, call ${item.index + 1}` : ""} · ${item.response.status}` }))} />
        )}
        {view === "body" && formats.length > 0 && <Select aria-label="Body formatting" value={shown} onChange={setFormat} options={formats} />}
        {response && <TabList aria-label="Response view" className="response-tabs ml-auto">
          <Tab id="body" className="response-tab">Body</Tab>
          <Tab id="headers" className="response-tab">Headers</Tab>
          <Tab id="timing" className="response-tab">Timing</Tab>
          <Tab id="tests" className="response-tab">Tests</Tab>
        </TabList>}
        {history && !document.untitled && <HistoryMenu path={document.path} disabled={running} className={response ? "" : "ml-auto"}
          onOpen={(id) => void execution.openHistory(document.path, id).catch((error) => workbench.toast(String(error), { variant: "negative" }))}
          onError={(error) => workbench.toast(error, { variant: "negative" })} />}
        {view === "body" && response?.body && <BodyActions searchable={searchable} onFind={find} wrap={wrap} onWrap={setWrap} body={body}
          onCopy={() => void copy()} encoding={response.decoded?.encoding ?? null} onSave={(decoded) => void save(decoded)} />}
        {!expanded && onToggleMinimized && <button type="button" className={`collection-action ${response || (history && !document.untitled) ? "" : "ml-auto"}`} aria-pressed={minimized}
          aria-label={minimized ? "Restore response panel" : "Minimize response panel"} data-tooltip={minimized ? "Restore" : "Minimize"} onClick={onToggleMinimized}>
          {minimized ? <ChevronUp size={14} aria-hidden="true" /> : <Minus size={14} aria-hidden="true" />}
        </button>}
        <button type="button" className={`collection-action ${!response && !(history && !document.untitled) && (expanded || !onToggleMinimized) ? "ml-auto" : ""}`} aria-pressed={expanded} aria-label={expanded ? "Restore response panel" : "Expand response panel"} data-tooltip={expanded ? "Restore (Esc)" : "Expand"} onClick={() => toggle(!expanded)}>
          {expanded ? <Minimize2 size={14} aria-hidden="true" /> : <Maximize2 size={14} aria-hidden="true" />}
        </button>
      </header>
      <div className="response-content">
        {record && !running && <Outcome record={record} onShowTests={() => setView("tests")} />}
        {running && record?.error && <p role="alert" className="px-4 py-3 text-sm">{record.error}</p>}
        {record?.result?.diagnostics && <RunDetails key={record.id} result={record.result} />}
        {response ? <>
          <TabPanel id="body" className="flex min-h-0 flex-1 flex-col">
            {response.undecoded && <p className="border-b border-border px-4 py-2 text-xs text-muted">{response.undecoded} Showing the bytes as received.</p>}
            {body.error && <p role="alert" className="px-4 py-3 text-sm">{body.error}</p>}
            {!shownBody || size === 0
              ? <p className="px-4 py-3 text-sm text-muted">{response.notKept ? "This body was over 64 MB, so the response history didn’t keep it." : "Empty response body"}</p>
              : decoded
              ? decoded.text !== null
                ? <BodyViewer viewRef={viewer} key={`${record!.id}:${position}:decoded`} text={decoded.text} wrap={wrap} language={JSON_LANGUAGE} />
                : <p role="alert" className="px-4 py-3 text-sm">{decoded.error}</p>
              : body.binary
              ? showHex
                ? <Loaded what="bytes" error={bytes.error}>{bytes.bytes && <HexView key={`${record!.id}:${position}`} bytes={bytes.bytes} findRef={hexFind} />}</Loaded>
                : imageShown
                  ? <Loaded what="image" error={image.error}>{image.url && <ImagePreview key={image.url} url={image.url} type={imageType} size={size} />}</Loaded>
                  : <Loaded what="bytes" error={bytes.error}>{bytes.bytes && (special === "pdf"
                    ? <Suspense fallback={<p role="status" className="px-4 py-3 text-sm text-muted">Loading PDF…</p>}><PdfView bytes={bytes.bytes} /></Suspense>
                    : <ArchiveView bytes={bytes.bytes} />)}</Loaded>
              : <Loaded what="body" error={null}>
                {(body.loaded > 0 || !!body.error) && (rendered ?? <BodyViewer viewRef={viewer} key={`${record!.id}:${position}:${effective}`} text={effective === "pretty" ? pretty ?? body.text : body.text} wrap={wrap} language={renderer.language} />)}
              </Loaded>}
            {truncated && <p className="border-t border-border px-4 py-2 text-xs text-muted">
              Showing the first {formatBytes(VIEW_LIMIT)} of {whole ? formatBytes(size) : "the decoded body"}. Save the body to keep all of it.
            </p>}
            {shown !== "raw" && body.complete && body.text.length > PRETTY_LIMIT && <p className="border-t border-border px-4 py-2 text-xs text-muted">
              Too large to format here, so it’s shown raw.
            </p>}
          </TabPanel>
          <TabPanel id="headers"><table className="response-headers"><thead><tr><th scope="col">Name</th><th scope="col">Value</th></tr></thead><tbody>
            {response.headers.map((header, index) => <tr key={index}><th scope="row">{header.name}</th><td>{header.value}</td></tr>)}
          </tbody></table></TabPanel>
          <TabPanel id="timing"><Timing timings={call.timings} /></TabPanel>
          <TabPanel id="tests"><Assertions asserts={call.entry.asserts} /></TabPanel>
        </> : !record?.error && !record?.result?.diagnostics && <p className="px-4 py-6 text-sm text-muted">{running ? "Waiting for Hurl…" : record?.result ? "No HTTP response was returned." : "Send the file to see its response here."}</p>}
      </div>
      </Tabs>
    </section>
  );
}

/** The file's response history (Settings › Keep response history): its saved runs, newest first, each opening in the pane. */
function HistoryMenu({ path, disabled, className, onOpen, onError }: { path: string; disabled: boolean; className: string; onOpen: (id: string) => void; onError: (error: string) => void }) {
  const execution = useService(Execution);
  const [runs, setRuns] = useState<SavedRun[] | null>(null);
  return (
    <MenuTrigger onOpenChange={(open) => {
      if (!open) return;
      setRuns(null);
      execution.listHistory(path).then(setRuns, (error) => { setRuns([]); onError(String(error)); });
    }}>
      <AriaButton className={`collection-action ${className}`} aria-label="Response history" data-tooltip="Earlier responses" isDisabled={disabled}>
        <History size={14} aria-hidden="true" />
      </AriaButton>
      <Popover placement="bottom end" offset={2} className="file-context-popover">
        <Menu aria-label="Response history" className="file-context-menu" onAction={(key) => onOpen(String(key))}
          renderEmptyState={() => <p className="px-3 py-2 text-xs text-muted">{runs ? "No earlier responses yet" : "Loading…"}</p>}>
          {(runs ?? []).map((run) => (
            <MenuItem key={run.id} id={run.id} className="file-context-item">
              {new Date(run.at).toLocaleString()} · {run.status ?? "no response"} · {run.success ? "Passed" : run.failure ? failureLabel(run.failure) : "Failed"}
            </MenuItem>
          ))}
        </Menu>
      </Popover>
    </MenuTrigger>
  );
}

const failureLabel = (kind: string) => kind === "assertion" ? "Assertion failed" : `${kind[0].toUpperCase()}${kind.slice(1)} error`;

/** Save body: one button, or a menu of the decoded body and the bytes as received when Rust undid a Content-Encoding. */
function SaveButton({ encoding, onSave }: { encoding: string | null; onSave: (decoded: boolean) => void }) {
  if (!encoding) return (
    <button type="button" className="collection-action" aria-label="Save body" data-tooltip="Save body to a file" onClick={() => onSave(false)}>
      <Download size={14} aria-hidden="true" />
    </button>
  );
  return (
    <MenuTrigger>
      <AriaButton className="collection-action" aria-label="Save body" data-tooltip="Save body to a file">
        <Download size={14} aria-hidden="true" />
      </AriaButton>
      <Popover placement="bottom end" offset={2} className="file-context-popover">
        <Menu aria-label="Save body" className="file-context-menu" onAction={(key) => onSave(key === "decoded")}>
          <MenuItem id="decoded" className="file-context-item">Save decoded body</MenuItem>
          <MenuItem id="received" className="file-context-item">Save as received ({encoding})</MenuItem>
        </Menu>
      </Popover>
    </MenuTrigger>
  );
}

/**
 * Hurl's output for the run. A disclosure, not <details>: WKWebView can't animate <details> to its auto height.
 * Give it the run's id as `key`, so each run starts open only when it failed.
 */
function RunDetails({ result }: { result: RunResult }) {
  return (
    <Collapsible className="response-diagnostics" defaultExpanded={!result.success}>
      {({ isExpanded }) => <>
        <AriaButton slot="trigger" className="response-diagnostics-trigger">
          <ChevronRight size={14} aria-hidden="true" className="file-tree-chevron" style={{ transform: isExpanded ? "rotate(90deg)" : undefined }} />
          Run details{result.exitCode !== null && ` · exit ${result.exitCode}`}
        </AriaButton>
        <CollapsibleContent><pre>{result.diagnostics}</pre></CollapsibleContent>
      </>}
    </Collapsible>
  );
}

/** `children` once loaded; until then "Loading <what>…", or the error. */
function Loaded({ what, error, children }: { what: string; error: string | null; children: ReactNode }) {
  if (children) return children;
  if (error) return <p role="alert" className="px-4 py-3 text-sm">{error}</p>;
  return <p role="status" className="px-4 py-3 text-sm text-muted">Loading {what}…</p>;
}

function Assertions({ asserts }: { asserts: RunResult["entries"][number]["asserts"] }) {
  if (!asserts.length) return <p className="px-4 py-3 text-sm text-muted">No assertions reported for this entry.</p>;
  return (
    <ul className="px-4 py-3 text-sm">
      {asserts.map((assertion, index) => <li key={index} className="mb-2 whitespace-pre-wrap">{assertion.success ? "Passed" : "Failed"} · line {assertion.line}{assertion.message && ` — ${assertion.message}`}</li>)}
    </ul>
  );
}

/**
 * Whether the pane fills the window, and a toggle. A view transition morphs the pane between its slot and the window,
 * crossfading snapshots of the two layouts, so nothing reflows mid-animation (timing in App.css,
 * ::view-transition-*(response-pane)). Escape restores it only when nothing nearer took the key: a dialog or popover
 * over it, the viewer's search panel, or a field's own menu (those mark it handled, or have focus inside a dialog).
 */
function useExpanded(): [boolean, (next: boolean) => void] {
  const [expanded, setExpanded] = useState(false);
  const toggle = (next: boolean) => {
    if (!("startViewTransition" in document) || matchMedia("(prefers-reduced-motion: reduce)").matches) return setExpanded(next);
    document.startViewTransition(() => flushSync(() => setExpanded(next)));
  };
  useEffect(() => {
    if (!expanded) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      if (event.target instanceof Element && event.target.closest('dialog, [role="dialog"], [role="alertdialog"], [role="listbox"], [role="menu"]')) return;
      toggle(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [expanded]);
  return [expanded, toggle];
}

const mac = () => /Mac/.test(navigator.platform);

/** The Body tab's toolbar buttons: Find, Wrap, Copy and Save. Copy and Wrap need the whole text body. */
function BodyActions({ searchable, onFind, wrap, onWrap, body, onCopy, encoding, onSave }: {
  searchable: boolean; onFind: () => void; wrap: boolean; onWrap: (next: boolean) => void;
  body: { binary: boolean; complete: boolean; done: boolean }; onCopy: () => void; encoding: string | null; onSave: (decoded: boolean) => void;
}) {
  const text = !body.binary && body.complete;
  const copyTip = text ? "Copy body"
    : body.binary ? `Select bytes, then ${mac() ? "⌘C" : "Ctrl+C"} to copy them as hex`
    : body.done ? "Too large to copy. Save instead" : "Available once the whole body has loaded";
  return <>
    <button type="button" className="collection-action" aria-label="Find in response" aria-keyshortcuts="Meta+F Control+F" data-tooltip={searchable ? `Find in response (${mac() ? "⌘F" : "Ctrl+F"})` : "Find is available for text responses"} disabled={!searchable} onClick={onFind}>
      <Search size={14} aria-hidden="true" />
    </button>
    <button type="button" className="collection-action" aria-pressed={wrap} aria-label="Wrap lines" data-tooltip={wrap ? "Don’t wrap lines" : "Wrap lines"} disabled={!text} onClick={() => onWrap(!wrap)}>
      <WrapText size={14} aria-hidden="true" />
    </button>
    <button type="button" className="collection-action" aria-label="Copy body" data-tooltip={copyTip} disabled={!text} onClick={onCopy}>
      <Copy size={14} aria-hidden="true" />
    </button>
    <SaveButton encoding={encoding} onSave={onSave} />
  </>;
}
