import { useEffect, useRef, useState, type ReactNode } from "react";
import { Menu, MenuItem, Popover } from "react-aria-components";
import { useService, useSignal } from "@artisansdk/architect/react";
import { useWorkbench } from "@artisansdk/workbench/react";
import { Copy, FileCode2, FilePlus2, Folder, FolderPlus, FolderSearch, Play, Pencil, SlidersHorizontal, Trash2 } from "lucide-react";
import { revealItemInDir } from "@tauri-apps/plugin-opener";
import { environmentFileKind } from "../../Environments/names";
import { Collections, type Entry } from "../Collections";
import { Execution } from "../../Execution/Execution";
import { RenameField } from "./RenameField";

/**
 * `onCreated` receives a request or folder made inside a folder from this menu, so the tree can start naming it.
 * `onNewEnvironment` opens the tree's root-level "New environment" name field.
 */
export function FileContextMenu({ entry, children, disabled, startRenaming = false, onRenameEnd, onCreated, onNewEnvironment }: { entry: Entry; children: ReactNode; disabled: boolean; startRenaming?: boolean; onRenameEnd?: () => void; onCreated?: (path: string) => void; onNewEnvironment?: () => void }) {
  const collections = useService(Collections);
  const execution = useService(Execution);
  const { running } = useSignal(execution.state);
  // Moves and deletes wait for every run (Rust refuses them meanwhile); Run waits only for this file's own.
  const busy = Object.keys(running).length > 0;
  const workbench = useWorkbench();
  const anchor = useRef<HTMLSpanElement>(null);
  // Environment files open and rename like requests, but don't run or duplicate.
  const hurl = !entry.isDirectory && !environmentFileKind(entry.name);
  const revealLabel = /Mac/.test(navigator.platform) ? "Reveal in Finder" : /Win/.test(navigator.platform) ? "Show in Explorer" : "Show in folder";
  const row = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState<{ x: number; y: number } | null>(null);
  const [renaming, setRenaming] = useState(false);
  useEffect(() => { if (startRenaming) setRenaming(true); }, [startRenaming]);
  const close = () => { setRenaming(false); onRenameEnd?.(); row.current?.querySelector<HTMLButtonElement>("button")?.focus(); };
  const open = async (run: boolean) => {
    workbench.activate("requests");
    await collections.openFile(entry);
    const document = collections.state.get().document;
    if (run && document?.path === entry.path) await execution.send(document);
  };
  const remove = async () => {
    try {
      const deletion = await collections.delete(entry.path);
      let settled = false;
      let undoing = false;
      const undo = async () => {
        if (settled || undoing) return;
        undoing = true;
        clearTimeout(timer);
        try {
          await deletion.undo();
          settled = true;
          workbench.dismissToast(toast);
          workbench.toast(`“${entry.name}” restored.`, { variant: "positive" });
        } catch (error) {
          workbench.toast(String(error), { id: toast, variant: "negative", duration: Infinity, action: { label: "Retry undo", onClick: () => void undo() } });
        } finally { undoing = false; }
      };
      const toast = workbench.toast(`“${entry.name}” deleted.`, {
        duration: 8000,
        action: { label: "Undo", onClick: () => void undo() },
      });
      // Owned by the operation: deleting its row unmounts this component.
      const timer = setTimeout(() => {
        if (settled || undoing) return;
        settled = true;
        workbench.dismissToast(toast);
        void deletion.commit().catch((error) => workbench.toast(String(error), { variant: "negative" }));
      }, 8000);
    } catch (error) {
      workbench.toast(String(error), { variant: "negative" });
    }
  };
  return <div ref={row} onDoubleClick={() => { if (!entry.isDirectory && !disabled && !busy) setRenaming(true); }} onContextMenu={(event) => {
    event.preventDefault(); event.stopPropagation();
    if (disabled) return;
    row.current?.querySelector<HTMLButtonElement>("button")?.focus();
    setPosition({ x: event.clientX, y: event.clientY });
  }} onKeyDown={(event) => {
    if (event.key === "F2" && !renaming && !disabled && !busy) {
      event.preventDefault();
      setRenaming(true);
    } else if (event.key === "ContextMenu" || (event.shiftKey && event.key === "F10")) {
      event.preventDefault(); event.stopPropagation();
      if (disabled) return;
      const bounds = event.currentTarget.getBoundingClientRect();
      setPosition({ x: bounds.left, y: bounds.bottom });
    }
  }}>
    {renaming ? (
      <div className="file-tree-button">
        {entry.isDirectory ? <><span aria-hidden="true" className="w-4 shrink-0" /><Folder size={16} aria-hidden="true" /></> : <FileCode2 size={16} aria-hidden="true" />}
        <RenameField path={entry.path} name={entry.name} directory={entry.isDirectory} className="p-0" close={close} />
      </div>
    ) : children}
    <span ref={anchor} aria-hidden="true" style={{ position: "fixed", left: position?.x ?? 0, top: position?.y ?? 0, width: 1, height: 1, pointerEvents: "none" }} />
    <Popover triggerRef={anchor} isOpen={position !== null} onOpenChange={(value) => { if (!value) setPosition(null); }} placement="bottom start" offset={2} className="file-context-popover">
      <Menu aria-label={`Actions for ${entry.name}`} autoFocus="first" className="file-context-menu" onAction={(key) => {
        setPosition(null);
        if (key === "open" || key === "run") void open(key === "run");
        else if (key === "delete") void remove();
        else if (key === "new-request") void collections.createUntitled(entry.path).then((path) => { workbench.activate("requests"); onCreated?.(path); }).catch((error) => workbench.toast(String(error), { variant: "negative" }));
        else if (key === "new-environment") onNewEnvironment?.();
        else if (key === "reveal") void revealItemInDir(entry.path).catch((error) => workbench.toast(String(error), { variant: "negative" }));
        else if (key === "new-folder") void collections.createFolder(entry.path).then((path) => onCreated?.(path)).catch((error) => workbench.toast(String(error), { variant: "negative" }));
        else if (key === "duplicate") void collections.duplicateFile(entry.path).then(() => workbench.activate("requests")).catch((error) => workbench.toast(String(error), { variant: "negative" }));
        else setRenaming(true);
      }}>
        {entry.isDirectory && <MenuItem id="new-request" textValue="New request" className="file-context-item"><FilePlus2 size={16} aria-hidden="true" />New request</MenuItem>}
        {onNewEnvironment && <MenuItem id="new-environment" textValue="New environment" className="file-context-item"><SlidersHorizontal size={16} aria-hidden="true" />New environment</MenuItem>}
        {entry.isDirectory && <MenuItem id="new-folder" textValue="New folder" className="file-context-item"><FolderPlus size={16} aria-hidden="true" />New folder</MenuItem>}
        {!entry.isDirectory && <MenuItem id="open" textValue="Open" className="file-context-item"><FileCode2 size={16} aria-hidden="true" />Open</MenuItem>}
        {hurl && <MenuItem id="run" textValue="Run" isDisabled={!!running[entry.path]} className="file-context-item"><Play size={16} aria-hidden="true" />Run</MenuItem>}
        <MenuItem id="rename" textValue="Rename" isDisabled={busy} className="file-context-item"><Pencil size={16} aria-hidden="true" />Rename</MenuItem>
        {hurl && <MenuItem id="duplicate" textValue="Duplicate" className="file-context-item"><Copy size={16} aria-hidden="true" />Duplicate</MenuItem>}
        <MenuItem id="reveal" textValue={revealLabel} className="file-context-item"><FolderSearch size={16} aria-hidden="true" />{revealLabel}</MenuItem>
        <MenuItem id="delete" textValue="Delete" isDisabled={busy} className="file-context-item" data-variant="destructive"><Trash2 size={16} aria-hidden="true" />Delete</MenuItem>
      </Menu>
    </Popover>
  </div>;
}
