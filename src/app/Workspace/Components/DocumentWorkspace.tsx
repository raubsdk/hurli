import { useEffect, useState } from "react";
import { useService, useSignal } from "@artisansdk/architect/react";
import { useWorkbench } from "@artisansdk/workbench/react";
import { confirm } from "@tauri-apps/plugin-dialog";
import { Lock, Play, RefreshCw, Save, Search, Square } from "lucide-react";
import { Group, Panel, Separator, useDefaultLayout, usePanelRef } from "react-resizable-panels";
import { Collections } from "../../Collections/Collections";
import { RenameField } from "../../Collections/Components/RenameField";
import { DocumentController } from "../../Editor/DocumentController";
import { RawHurlEditor } from "../../Editor/RawHurlEditor";
import { Execution } from "../../Execution/Execution";
import { ResponsePane } from "../../Execution/ResponsePane";
import { EnvironmentPicker } from "../../Environments/EnvironmentPicker";
import { FileIcon } from "../../Collections/Components/FileIcon";
import { VisualRequestEditor } from "../../Editor/Visual/VisualRequestEditor";
import { EditorSettings } from "../../Preferences/EditorSettings";

export function DocumentWorkspace({ document }: { document: DocumentController }) {
  const { dirty } = useSignal(document.changes);
  const { saving, error } = useSignal(document.persistence);
  const execution = useService(Execution);
  const collections = useService(Collections);
  const split = useDefaultLayout({ id: "hurli.request-response", storage: localStorage });
  const running = !!useSignal(execution.state).running[document.path];
  const workbench = useWorkbench();
  const external = useSignal(document.external);
  const deleted = useSignal(document.deleted);
  // The response panel minimizes to its toolbar (its − button, or dragging it below its minimum) and restores.
  const responsePanel = usePanelRef();
  const [minimized, setMinimized] = useState(false);
  const toggleMinimized = () => {
    const panel = responsePanel.current;
    if (panel?.isCollapsed()) panel.expand();
    else panel?.collapse();
  };
  const editorSettings = useService(EditorSettings);
  const { mode, autosave } = useSignal(editorSettings.state);
  const { version } = useSignal(document.changes);
  // Save automatically a second after typing stops, and when leaving the tab or the window.
  useEffect(() => {
    if (!autosave || !dirty) return;
    const timer = setTimeout(() => void collections.autosave(document), 1000);
    return () => clearTimeout(timer);
  }, [autosave, dirty, version, document, collections]);
  useEffect(() => {
    if (!autosave) return;
    const save = () => void collections.autosave(document);
    window.addEventListener("blur", save);
    return () => {
      window.removeEventListener("blur", save);
      save(); // a closed tab is skipped: closing asked about its edits already
    };
  }, [autosave, document, collections]);
  // Environment files are always Raw. Switching only swaps the view: it never touches the source.
  const visual = document.kind === "hurl" && mode === "visual";
  const editInRaw = (from: number, to: number) => {
    editorSettings.set({ mode: "raw" });
    document.reveal(from, to);
  };
  const find = () => {
    if (!visual) return void document.find();
    editorSettings.set({ mode: "raw" }); // Find searches the source, which only Raw shows
    requestAnimationFrame(() => document.find());
  };
  const [renaming, setRenaming] = useState(false);

  async function reload() {
    if (document.changes.get().dirty && !await confirm("Reloading replaces your unsaved edits with the version on disk.", {
      title: `Reload “${document.name}”?`, kind: "warning", okLabel: "Reload", cancelLabel: "Keep my edits",
    })) return;
    document.reload();
  }

  useEffect(() => {
    if (external === null) return;
    const toast = workbench.toast(`“${document.name}” was changed outside Hurli.`, { duration: Infinity, action: { label: "Reload", onClick: () => void reload() } });
    return () => { workbench.dismissToast(toast); };
  }, [document, external, workbench]);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="flex min-h-12 items-center gap-3 border-b border-border px-4 text-sm">
        <FileIcon name={document.name} size={16} />
        <h1 className="flex min-w-0 font-medium">
          {document.untitled ? (
            <span className="min-w-0 truncate py-0.5" tabIndex={0} data-tooltip="Not saved yet. Saving creates it at the collection’s top level, where you can rename it">{document.name}</span>
          ) : renaming ? <RenameField path={document.path} name={document.name} className="-mx-1 px-1 py-0.5 font-medium" close={() => setRenaming(false)} /> : (
            <button type="button" disabled={deleted} className={`-mx-1 min-w-0 truncate rounded px-1 py-0.5 text-left enabled:cursor-text enabled:hover:bg-[var(--selected)] ${deleted ? "text-muted line-through" : ""}`} data-tooltip={deleted ? `${document.path} (deleted)` : `${document.path}\nClick to rename`} onClick={() => setRenaming(true)}>
              {document.name}{deleted && <span className="sr-only"> (deleted)</span>}
            </button>
          )}
        </h1>
        {external !== null && <button type="button" className="collection-action" aria-label={`Reload ${document.name} from disk`} data-tooltip="Changed outside Hurli. Reload from disk" onClick={() => void reload()}>
          <RefreshCw size={14} aria-hidden="true" />
        </button>}
        {document.readOnly && <span className="inline-flex items-center gap-1 text-xs text-muted" data-tooltip="This file was read-only when opened. You can edit and send it; saving will fail unless its permissions change.">
          <Lock size={12} aria-hidden="true" /> Read-only
        </span>}
        {dirty && <span className="text-xs text-muted">Unsaved changes</span>}
        {document.kind === "hurl" && <div className="mode-switch ml-auto" role="group" aria-label="Editor">
          <button type="button" aria-pressed={visual} data-tooltip="Edit requests as forms" onClick={() => editorSettings.set({ mode: "visual" })}>Visual</button>
          <button type="button" aria-pressed={!visual} data-tooltip="Edit the Hurl source" onClick={() => editorSettings.set({ mode: "raw" })}>Raw</button>
        </div>}
        <button type="button" className={`collection-action ${document.kind === "hurl" ? "" : "ml-auto"}`} aria-label="Find in request" aria-keyshortcuts="Meta+F Control+F" data-tooltip={`Find in request (${/Mac/.test(navigator.platform) ? "⌘F" : "Ctrl+F"})`} onClick={find}>
          <Search size={14} aria-hidden="true" />
        </button>
        <button type="button" className="request-button" disabled={!dirty || saving} aria-keyshortcuts="Meta+S Control+S" data-tooltip="Save current file (Cmd+S or Ctrl+S)" onClick={() => void collections.save(document)}>
          <Save size={14} aria-hidden="true" /> {saving ? "Saving…" : "Save"}
        </button>
        {document.kind === "hurl" && <EnvironmentPicker />}
        {document.kind === "env" ? null : running ? <button type="button" className="request-button" onClick={() => void execution.cancel(document.path)}>
          <Square size={14} aria-hidden="true" /> Cancel
        </button> : <button type="button" className="request-button" aria-keyshortcuts="Meta+Enter Control+Enter" data-tooltip="Send current source (Cmd/Meta+Enter or Ctrl+Enter)" onClick={() => void execution.send(document)}>
          <Play size={14} aria-hidden="true" /> Send
          <kbd aria-hidden="true" className="ml-2 inline-flex items-center gap-1 self-center text-base leading-none text-muted">
            <span>⌘</span><span className="text-xs">+</span><span className="relative -top-px">↵</span>
          </kbd>
        </button>}
      </header>
      {error && <p role="alert" className="border-b border-border px-4 py-2 text-sm">{error}</p>}
      {/* Environment files are edited, never sent, so they get the editor alone. */}
      {document.kind === "env" ? <div className="flex min-h-0 flex-1 flex-col"><RawHurlEditor document={document} /></div> :
      <Group orientation="vertical" className="min-h-0 flex-1" id="request-response" defaultLayout={split.defaultLayout} onLayoutChanged={split.onLayoutChanged}>
        <Panel id="request-source" defaultSize="64%" minSize={80} className="flex min-h-0 flex-col">
          {visual ? <VisualRequestEditor document={document} onEditInRaw={editInRaw} /> : <RawHurlEditor document={document} />}
        </Panel>
        <Separator className="response-divider" aria-label="Resize response panel" data-tooltip="Resize response panel" />
        {/* Collapsed: the response toolbar (32 px buttons + 6 px padding each side + 1 px border = 45 px) and 4 px below it. */}
        <Panel id="request-response-body" defaultSize="36%" minSize={100} collapsible collapsedSize={49} panelRef={responsePanel}
          onResize={() => setMinimized(responsePanel.current?.isCollapsed() ?? false)}>
          <ResponsePane key={document.path} document={document} minimized={minimized} onToggleMinimized={toggleMinimized} />
        </Panel>
      </Group>}
    </div>
  );
}
