import { useEffect, useState } from "react";
import { useService, useSignal } from "@artisansdk/architect/react";
import { useWorkbench } from "@artisansdk/workbench/react";
import { confirm } from "@tauri-apps/plugin-dialog";
import { FileCode2, Play, RefreshCw, Save, Square } from "lucide-react";
import { Group, Panel, Separator } from "react-resizable-panels";
import { RenameField } from "../../Collections/Components/RenameField";
import { DocumentController } from "../../Editor/DocumentController";
import { RawHurlEditor } from "../../Editor/RawHurlEditor";
import { MethodControl } from "../../Editor/MethodControl";
import { Execution } from "../../Execution/Execution";
import { ResponsePane } from "../../Execution/ResponsePane";

export function DocumentWorkspace({ document }: { document: DocumentController }) {
  const { dirty } = useSignal(document.changes);
  const { saving, error } = useSignal(document.persistence);
  const execution = useService(Execution);
  const { active } = useSignal(execution.state);
  const workbench = useWorkbench();
  const external = useSignal(document.external);
  const deleted = useSignal(document.deleted);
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

  useEffect(() => {
    const onShortcut = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey || event.isComposing) return;
      const save = event.key.toLowerCase() === "s";
      if (event.key !== "Enter" && !save) return;
      if (workbench.activeScreenId !== "requests" || workbench.activeModalId) return;
      event.preventDefault();
      event.stopPropagation();
      if (!event.repeat) {
        if (save) void document.save();
        else void execution.send(document);
      }
    };
    // Capture before CodeMirror or the webview handles the shortcut.
    window.addEventListener("keydown", onShortcut, true);
    return () => window.removeEventListener("keydown", onShortcut, true);
  }, [document, execution, workbench]);
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="flex min-h-12 items-center gap-3 border-b border-border px-4 text-sm">
        <FileCode2 size={16} aria-hidden="true" />
        <h1 className="flex min-w-0 font-medium">
          {renaming ? <RenameField path={document.path} name={document.name} className="-mx-1 px-1 py-0.5 font-medium" close={() => setRenaming(false)} /> : (
            <button type="button" disabled={deleted} className={`-mx-1 min-w-0 truncate rounded px-1 py-0.5 text-left enabled:cursor-text enabled:hover:bg-[var(--selected)] ${deleted ? "text-muted line-through" : ""}`} data-tooltip={deleted ? `${document.path} (deleted)` : `${document.path}\nClick to rename`} onClick={() => setRenaming(true)}>
              {document.name}{deleted && <span className="sr-only"> (deleted)</span>}
            </button>
          )}
        </h1>
        {external !== null && <button type="button" className="collection-action" aria-label={`Reload ${document.name} from disk`} data-tooltip="Changed outside Hurli. Reload from disk" onClick={() => void reload()}>
          <RefreshCw size={14} aria-hidden="true" />
        </button>}
        {dirty && <span className="text-xs text-muted">Unsaved changes</span>}
        <button type="button" className="request-button ml-auto" disabled={!dirty || saving} aria-keyshortcuts="Meta+S Control+S" data-tooltip="Save current file (Cmd+S or Ctrl+S)" onClick={() => void document.save()}>
          <Save size={14} aria-hidden="true" /> {saving ? "Saving…" : "Save"}
        </button>
        {active ? <button type="button" className="request-button" onClick={() => void execution.cancel()}>
          <Square size={14} aria-hidden="true" /> Cancel{active.path !== document.path && " run"}
        </button> : <button type="button" className="request-button" aria-keyshortcuts="Meta+Enter Control+Enter" data-tooltip="Send current source (Cmd/Meta+Enter or Ctrl+Enter)" onClick={() => void execution.send(document)}>
          <Play size={14} aria-hidden="true" /> Send
          <kbd aria-hidden="true" className="ml-2 inline-flex items-center gap-1 self-center text-base leading-none text-muted">
            <span>⌘</span><span className="text-xs">+</span><span className="relative -top-px">↵</span>
          </kbd>
        </button>}
      </header>
      {error && <p role="alert" className="border-b border-border px-4 py-2 text-sm">{error}</p>}
      <MethodControl key={document.path} document={document} />
      <Group orientation="vertical" className="min-h-0 flex-1" id="request-response">
        <Panel id="request-source" defaultSize="64%" minSize={80} className="flex min-h-0 flex-col">
          <RawHurlEditor document={document} />
        </Panel>
        <Separator className="response-divider" aria-label="Resize response panel" data-tooltip="Resize response panel" />
        <Panel id="request-response-body" defaultSize="36%" minSize={100}>
          <ResponsePane key={document.path} document={document} />
        </Panel>
      </Group>
    </div>
  );
}
