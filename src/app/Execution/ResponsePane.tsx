import { useEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { ChevronRight, ChevronUp, Copy, Download, Maximize2, Minimize2, Minus, Search, WrapText } from "lucide-react";
import { openSearchPanel } from "@codemirror/search";
import type { EditorView } from "@codemirror/view";
import { useService, useSignal } from "@artisansdk/architect/react";
import { useWorkbench } from "@artisansdk/workbench/react";
import { invoke } from "@tauri-apps/api/core";
import { DocumentController } from "../Editor/DocumentController";
import { Execution } from "./Execution";
import { EditorSettings, type ResponseView } from "../Preferences/EditorSettings";
import { Select } from "../../components/ui/select";
import { Collapsible, CollapsibleContent } from "../../components/ui/collapsible";
import { Button as AriaButton, Menu, MenuItem, MenuTrigger, Popover, Tab, TabList, TabPanel, Tabs } from "react-aria-components";
import { ResponseRenderer, type BodyFormat } from "./renderers";
import { BodyViewer } from "./BodyViewer";
import { IMAGE_LIMIT, VIEW_LIMIT, formatBytes, useBody, useBytes, useImage, viewed } from "./useBody";
import { HexView } from "./HexView";
import { ImagePreview } from "./ImagePreview";
import { Outcome } from "./Outcome";
import { Timing } from "./Timing";
import { endTiming } from "../Workbench/timing";

/** Pretty-printing runs in the page; past this size it would stall the UI, so Raw is shown instead. */
const PRETTY_LIMIT = 8 * 1024 * 1024;

/** A filename for Save body: the URL's last path segment, given an extension from the Content-Type when it has none. */
function suggestedName(url: string, contentType: string): string {
  let name = "response";
  try { name = decodeURIComponent(new URL(url).pathname.split("/").pop() || "") || name; } catch { /* keep the default */ }
  if (name.includes(".")) return name;
  const extension = [["json", "json"], ["html", "html"], ["xml", "xml"], ["text/plain", "txt"], ["csv", "csv"]].find(([match]) => contentType.includes(match))?.[1];
  return extension ? `${name}.${extension}` : name;
}

/** The usual file extension of a body's outermost Content-Encoding, for saving it as received. */
const encodedExtension: Record<string, string> = { gzip: "gz", "x-gzip": "gz", br: "br", zstd: "zst", deflate: "zz" };

/** `minimized`: collapsed to this toolbar; `onToggleMinimized` collapses or restores the panel (DocumentWorkspace owns it). */
export function ResponsePane({ document, minimized = false, onToggleMinimized }: { document: DocumentController; minimized?: boolean; onToggleMinimized?: () => void }) {
  const execution = useService(Execution);
  const workbench = useWorkbench();
  const { running: runsInProgress, results, focus } = useSignal(execution.state);
  const { version } = useSignal(document.changes);
  const record = results[document.path];
  const [selected, setSelected] = useState(0);
  const [expanded, setExpanded] = useState(false);
  // Wrap, tab and body format are preferences (EditorSettings, saved on this device), so they survive this pane
  // unmounting (leaving for Settings, switching tabs) and restarts.
  const editorSettings = useService(EditorSettings);
  const { responseWrap: wrap, responseView: view, responseFormat: format } = useSignal(editorSettings.state);
  const setWrap = (next: boolean) => editorSettings.set({ responseWrap: next });
  const setView = (next: string) => editorSettings.set({ responseView: next as ResponseView });
  const setFormat = (next: BodyFormat) => editorSettings.set({ responseFormat: next });
  // A view transition morphs the pane between its slot and the window, crossfading snapshots of the two layouts, so
  // nothing reflows or stretches mid-animation. Timing and anchoring live in App.css (::view-transition-*(response-pane)).
  function toggle(next: boolean) {
    const page = window.document; // `document` here is the request
    if (!("startViewTransition" in page) || matchMedia("(prefers-reduced-motion: reduce)").matches) return setExpanded(next);
    page.startViewTransition(() => flushSync(() => setExpanded(next)));
  }
  useEffect(() => {
    if (!expanded) return;
    // Escape restores the pane only when nothing nearer took it: a dialog or popover over it, the viewer's search
    // panel, or a field's own menu (those mark the key handled, or have focus inside a dialog).
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      if (event.target instanceof Element && event.target.closest('dialog, [role="dialog"], [role="alertdialog"], [role="listbox"], [role="menu"]')) return;
      toggle(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [expanded]);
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
  const text = !body.binary && body.complete;
  // What the viewer shows: the decoded body when Rust undid a Content-Encoding. `whole` is false when that stopped at the limit.
  const { size, whole } = viewed(response);
  const previewable = body.binary && imageType.startsWith("image/") && size <= IMAGE_LIMIT && whole;
  const formats: { value: BodyFormat; label: string }[] = body.binary
    ? previewable ? [{ value: "rendered", label: "Preview" }, { value: "hex", label: "Hex" }] : []
    : renderer.formats;
  // The choice carries across responses when it applies; otherwise fall back to the renderer's first option.
  const shown = formats.some((option) => option.value === format) ? format : formats[0]?.value ?? "raw";
  // Binary bodies show as hex, except an image on Preview.
  const showHex = body.binary && !(previewable && shown === "rendered");
  const bytes = useBytes(record?.id, response, showHex);
  // An image loads only while Preview shows it.
  const image = useImage(record?.id, response, contentType, body.binary && !showHex);
  // Pretty and Rendered need the whole body; until it's in, or when it's too large to format, show Raw.
  const effective = shown !== "raw" && (!body.complete || body.text.length > PRETTY_LIMIT) ? "raw" : shown;
  const pretty = useMemo(() => effective === "pretty" ? renderer.pretty(body.text) : null, [effective, renderer, body.text]);
  // Rendering reparses the page, so do it once per body rather than on every toolbar change.
  const rendered = useMemo(() => effective === "rendered" && renderer.render ? renderer.render(body.text, call?.request.url) : null, [effective, renderer, body.text, call?.request.url]);
  // The text viewer is on screen, so its find panel can open.
  const searchable = showHex ? !!bytes.bytes : !body.binary && !!response?.body && size > 0 && body.loaded > 0 && !rendered;
  const find = () => {
    if (showHex) return hexFind.current?.();
    if (!viewer.current) return;
    viewer.current.focus();
    openSearchPanel(viewer.current);
  };

  /** `decoded`: the body with its Content-Encoding undone; otherwise the bytes as received. */
  async function save(decoded: boolean) {
    if (!record || !response?.body) return;
    const encoding = decoded ? response.decoded?.encoding ?? null : null;
    let name = suggestedName(call.request.url, contentType.toLowerCase());
    const outer = response.decoded && !decoded ? encodedExtension[response.decoded.encoding.split(",").pop()!.trim().toLowerCase()] : undefined;
    if (outer) name += `.${outer}`;
    try {
      if (await invoke<boolean>("save_body", { run: record.id, body: response.body, name, encoding })) {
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
        {record && !running && record.version !== version && <span className="text-xs text-muted">Source changed since this run</span>}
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
        {view === "body" && response?.body && <>
          <button type="button" className="collection-action" aria-label="Find in response" aria-keyshortcuts="Meta+F Control+F" data-tooltip={searchable ? `Find in response (${/Mac/.test(navigator.platform) ? "⌘F" : "Ctrl+F"})` : "Find is available for text responses"} disabled={!searchable} onClick={find}>
            <Search size={14} aria-hidden="true" />
          </button>
          <button type="button" className="collection-action" aria-pressed={wrap} aria-label="Wrap lines" data-tooltip={wrap ? "Don’t wrap lines" : "Wrap lines"} disabled={!text} onClick={() => setWrap(!wrap)}>
            <WrapText size={14} aria-hidden="true" />
          </button>
          <button type="button" className="collection-action" aria-label="Copy body" data-tooltip={text ? "Copy body" : body.binary ? `Select bytes, then ${/Mac/.test(navigator.platform) ? "⌘C" : "Ctrl+C"} to copy them as hex` : body.done ? "Too large to copy. Save instead" : "Available once the whole body has loaded"} disabled={!text} onClick={() => void copy()}>
            <Copy size={14} aria-hidden="true" />
          </button>
          {response.decoded ? <MenuTrigger>
            <AriaButton className="collection-action" aria-label="Save body" data-tooltip="Save body to a file">
              <Download size={14} aria-hidden="true" />
            </AriaButton>
            <Popover placement="bottom end" offset={2} className="file-context-popover">
              <Menu aria-label="Save body" className="file-context-menu" onAction={(key) => void save(key === "decoded")}>
                <MenuItem id="decoded" className="file-context-item">Save decoded body</MenuItem>
                <MenuItem id="received" className="file-context-item">Save as received ({response.decoded.encoding})</MenuItem>
              </Menu>
            </Popover>
          </MenuTrigger> : <button type="button" className="collection-action" aria-label="Save body" data-tooltip="Save body to a file" onClick={() => void save(false)}>
            <Download size={14} aria-hidden="true" />
          </button>}
        </>}
        {!expanded && onToggleMinimized && <button type="button" className={`collection-action ${response ? "" : "ml-auto"}`} aria-pressed={minimized}
          aria-label={minimized ? "Restore response panel" : "Minimize response panel"} data-tooltip={minimized ? "Restore" : "Minimize"} onClick={onToggleMinimized}>
          {minimized ? <ChevronUp size={14} aria-hidden="true" /> : <Minus size={14} aria-hidden="true" />}
        </button>}
        <button type="button" className={`collection-action ${!response && (expanded || !onToggleMinimized) ? "ml-auto" : ""}`} aria-pressed={expanded} aria-label={expanded ? "Restore response panel" : "Expand response panel"} data-tooltip={expanded ? "Restore (Esc)" : "Expand"} onClick={() => toggle(!expanded)}>
          {expanded ? <Minimize2 size={14} aria-hidden="true" /> : <Maximize2 size={14} aria-hidden="true" />}
        </button>
      </header>
      <div className="response-content">
        {record && !running && <Outcome record={record} onShowTests={() => setView("tests")} />}
        {running && record?.error && <p role="alert" className="px-4 py-3 text-sm">{record.error}</p>}
        {/* A disclosure, not <details>: WKWebView can't animate <details> to its auto height. Keyed so each run starts open only on failure. */}
        {record?.result?.diagnostics && <Collapsible key={record.id} className="response-diagnostics" defaultExpanded={!record.result.success}>
          {({ isExpanded }) => <>
            <AriaButton slot="trigger" className="response-diagnostics-trigger">
              <ChevronRight size={14} aria-hidden="true" className="file-tree-chevron" style={{ transform: isExpanded ? "rotate(90deg)" : undefined }} />
              Run details{record.result!.exitCode !== null && ` · exit ${record.result!.exitCode}`}
            </AriaButton>
            <CollapsibleContent><pre>{record.result!.diagnostics}</pre></CollapsibleContent>
          </>}
        </Collapsible>}
        {response ? <>
          <TabPanel id="body" className="flex min-h-0 flex-1 flex-col">
            {response.undecoded && <p className="border-b border-border px-4 py-2 text-xs text-muted">{response.undecoded} Showing the bytes as received.</p>}
            {body.error && <p role="alert" className="px-4 py-3 text-sm">{body.error}</p>}
            {body.binary
              ? showHex
                ? bytes.bytes
                  ? <HexView key={`${record!.id}:${position}`} bytes={bytes.bytes} findRef={hexFind} />
                  : bytes.error
                    ? <p role="alert" className="px-4 py-3 text-sm">{bytes.error}</p>
                    : <p role="status" className="px-4 py-3 text-sm text-muted">Loading bytes…</p>
                : image.url
                  ? <ImagePreview key={image.url} url={image.url} type={imageType} size={size} />
                  : image.error
                    ? <p role="alert" className="px-4 py-3 text-sm">{image.error}</p>
                    : <p role="status" className="px-4 py-3 text-sm text-muted">Loading image…</p>
              : !response.body || size === 0
                ? <p className="px-4 py-3 text-sm text-muted">Empty response body</p>
                : body.loaded === 0 && !body.error
                  ? <p role="status" className="px-4 py-3 text-sm text-muted">Loading body…</p>
                  : rendered
                    ? rendered
                    : <BodyViewer viewRef={viewer} key={`${record!.id}:${position}:${effective}`} text={effective === "pretty" ? pretty ?? body.text : body.text} wrap={wrap} language={renderer.language} />}
            {!body.binary && body.done && !body.complete && !body.error && <p className="border-t border-border px-4 py-2 text-xs text-muted">
              Showing the first {formatBytes(VIEW_LIMIT)} of {whole ? formatBytes(size) : "the decoded body"}. Save the body to keep all of it.
            </p>}
            {showHex && (size > VIEW_LIMIT || !whole) && <p className="border-t border-border px-4 py-2 text-xs text-muted">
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
          <TabPanel id="tests">{call.entry.asserts.length ? <ul className="px-4 py-3 text-sm">
            {call.entry.asserts.map((assertion, index) => <li key={index} className="mb-2 whitespace-pre-wrap">{assertion.success ? "Passed" : "Failed"} · line {assertion.line}{assertion.message && ` — ${assertion.message}`}</li>)}
          </ul> : <p className="px-4 py-3 text-sm text-muted">No assertions reported for this entry.</p>}</TabPanel>
        </> : !record?.error && !record?.result?.diagnostics && <p className="px-4 py-6 text-sm text-muted">{running ? "Waiting for Hurl…" : record?.result ? "No HTTP response was returned." : "Send the file to see its response here."}</p>}
      </div>
      </Tabs>
    </section>
  );
}
