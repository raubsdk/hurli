import { useEffect, useRef, useState, type ReactElement } from "react";
import { useService, useSignal } from "@artisansdk/architect/react";
import { useWorkbench } from "@artisansdk/workbench/react";
import { Button } from "../../../components/ui/button";
import { Collapsible, CollapsibleContent } from "../../../components/ui/collapsible";
import { ChevronRight, FilePlus2, Folder, FolderOpen } from "lucide-react";
import { FileContextMenu } from "./FileContextMenu";
import { DraggableFileRow } from "./DraggableFileRow";
import { Collections, within, type Entry } from "../Collections";

export function Tree() {
  const collections = useService(Collections);
  const { root, directories, expanded, opening, error, document } = useSignal(collections.state);
  const workbench = useWorkbench();
  const [dragged, setDragged] = useState<{ path: string; parent: string; isDirectory: boolean } | null>(null);
  const [moving, setMoving] = useState(false);
  const [creating, setCreating] = useState(false);
  const [untitled, setUntitled] = useState<string | null>(null); // new file waiting for its first name
  const entries = root ? directories[root] ?? [] : [];
  const name = root?.split(/[\\/]/).filter(Boolean).pop() || root;

  const [dropTarget, setDropTarget] = useState<string | null>(null);
  const expandTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hoverTarget = useRef<string | null>(null);

  function setTarget(directory: string | null) {
    if (hoverTarget.current === directory) return;
    if (expandTimer.current !== null) clearTimeout(expandTimer.current);
    expandTimer.current = null;
    hoverTarget.current = directory;
    setDropTarget(directory);
    if (directory && directory !== root && !expanded.includes(directory)) {
      expandTimer.current = setTimeout(() => {
        expandTimer.current = null;
        collections.setExpanded(directory, true);
      }, 600);
    }
  }
  const clearHover = () => setTarget(null);
  // Window listeners outlive the render that attached them; always call the latest setTarget.
  const latestSetTarget = useRef(setTarget);
  latestSetTarget.current = setTarget;
  const cancelDrag = useRef<(() => void) | null>(null);
  const justDragged = useRef(false);

  useEffect(() => {
    cancelDrag.current?.();
    clearHover();
  }, [root]);
  useEffect(() => () => {
    cancelDrag.current?.();
    if (expandTimer.current !== null) clearTimeout(expandTimer.current);
  }, []);

  // ponytail: pointer events instead of HTML5 drag-and-drop, which never delivers dragover/drop/dragend in Tauri's WKWebView.
  // Mouse/touch only; add a "Move to…" context-menu item if keyboard moves are needed.
  function startDrag(event: React.PointerEvent, { path, isDirectory }: Entry, parent: string) {
    justDragged.current = false;
    if (event.button !== 0 || moving) return;
    const startX = event.clientX;
    const startY = event.clientY;
    let active = false;

    const move = (pointer: PointerEvent) => {
      if (!active) {
        if (Math.hypot(pointer.clientX - startX, pointer.clientY - startY) < 4) return;
        active = true;
        justDragged.current = true;
        setDragged({ path, parent, isDirectory });
      }
      pointer.preventDefault();
      const directory = window.document.elementFromPoint(pointer.clientX, pointer.clientY)?.closest("[data-drop-dir]")?.getAttribute("data-drop-dir") ?? null;
      latestSetTarget.current(directory && directory !== parent && !within(directory, path) ? directory : null); // a folder can't go inside itself
    };
    const finish = (drop: boolean) => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", cancel);
      window.removeEventListener("keydown", key);
      cancelDrag.current = null;
      if (!active) return;
      setTimeout(() => { justDragged.current = false; }); // after the row's onPress has been skipped
      const directory = hoverTarget.current;
      latestSetTarget.current(null);
      if (!drop || !directory) return setDragged(null);
      setMoving(true);
      void collections.move(path, directory).catch((reason) => workbench.toast(String(reason), { variant: "negative" })).finally(() => { setMoving(false); setDragged(null); });
    };
    const up = () => finish(true);
    const cancel = () => finish(false);
    const key = (keyboard: KeyboardEvent) => { if (keyboard.key === "Escape") finish(false); };

    cancelDrag.current = cancel;
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", cancel);
    window.addEventListener("keydown", key);
  }

  // Folders come first and each group is sorted by name, so the line marks where the item will land after the move.
  function renderChildren(directory: string, items: Entry[]) {
    // A new file stays at the bottom until it is named, then sorts normally.
    const ordered = untitled ? [...items.filter((entry) => entry.path !== untitled), ...items.filter((entry) => entry.path === untitled)] : items;
    const nodes = ordered.map((entry) => renderEntry(entry, directory));
    if (dragged && dropTarget === directory) {
      const filename = dragged.path.split(/[\\/]/).pop() ?? "";
      const index = items.findIndex((entry) => entry.isDirectory === dragged.isDirectory && entry.name.localeCompare(filename, undefined, { numeric: true }) > 0);
      const end = dragged.isDirectory ? items.filter((entry) => entry.isDirectory).length : items.length;
      nodes.splice(index < 0 ? end : index, 0, <div key="drop-line" className="file-tree-drop-line" aria-hidden="true" />);
    }
    return nodes;
  }

  function renderEntry(entry: Entry, parent: string): ReactElement {
    const children = directories[entry.path];
    if (entry.isDirectory) {
      const isOpen = expanded.includes(entry.path);
      return (
        <Collapsible
          key={entry.path}
          isExpanded={isOpen}
          onExpandedChange={(open) => { if (!justDragged.current) collections.setExpanded(entry.path, open); }}
        >
          <FileContextMenu entry={entry} disabled={moving}>
            <div className="file-tree-drop-zone file-tree-drag-source" data-drop-dir={entry.path} data-dragging={dragged?.path === entry.path || undefined}
              onPointerDownCapture={(event) => startDrag(event, entry, parent) /* capture: react-aria's Button stops pointerdown from bubbling */}>
              <Button slot="trigger" data-tooltip={entry.name}>
                <ChevronRight size={16} aria-hidden="true" className="file-tree-chevron" style={{ transform: isOpen ? "rotate(90deg)" : undefined }} />
                <Folder size={16} aria-hidden="true" />
                <span className="min-w-0 truncate">{entry.name}</span>
              </Button>
            </div>
          </FileContextMenu>
          {!isOpen && dragged && dropTarget === entry.path && <div className="file-tree-drop-line ml-4" aria-hidden="true" />}
          <CollapsibleContent>
            <div className="ml-4 flex min-w-0 flex-col" data-drop-dir={entry.path}>
              {children && renderChildren(entry.path, children)}
              {children?.length === 0 && <p className="px-2 py-2 text-xs text-muted">Empty folder</p>}
              {!children && !error && <p role="status" className="px-2 py-2 text-xs text-muted">Loading…</p>}
            </div>
          </CollapsibleContent>
        </Collapsible>
      );
    }
    return (
      <FileContextMenu key={entry.path} entry={entry} disabled={moving} startRenaming={entry.path === untitled} onRenameEnd={() => setUntitled(null)}>
        <DraggableFileRow
          entry={entry}
          isCurrent={document?.path === entry.path}
          isDragging={dragged?.path === entry.path}
          onPointerDown={(event) => startDrag(event, entry, parent)}
          onOpen={() => {
          if (justDragged.current) return;
          workbench.activate("requests");
          void collections.openFile(entry);
        }}
        />
      </FileContextMenu>
    );
  }

  return (
    <div className="py-4 text-sm" data-tree-dragging={dragged ? true : undefined}>
      <div className="file-tree-drop-zone flex min-w-0 items-center gap-2" data-drop-dir={root ?? undefined}>
        <p className="min-w-0 flex-1 truncate font-medium" tabIndex={root ? 0 : undefined} data-tooltip={root ?? undefined} data-tooltip-place="bottom">{name ?? "No collection open"}</p>
        {root && <button type="button" className="collection-action" data-tooltip="New file" aria-label="New file" disabled={creating || opening} onClick={() => {
          setCreating(true);
          void collections.createUntitled().then((path) => {
            workbench.activate("requests");
            setUntitled(path);
          }).catch((reason) => workbench.toast(reason instanceof Error ? reason.message : String(reason), { variant: "negative" })).finally(() => setCreating(false));
        }}>
          <FilePlus2 size={16} aria-hidden="true" />
        </button>}
      </div>
      {!root && <button type="button" className="folder-button mt-3" onClick={() => void collections.openFolder()} disabled={opening}>
        <FolderOpen size={16} aria-hidden="true" />
        {opening ? "Opening…" : "Open folder"}
      </button>}
      {error && <p role="alert" className="mt-3 text-sm text-muted">{error}</p>}
      {root && (
        <nav aria-label="Collection files" className="mt-4 flex min-w-0 flex-col" data-drop-dir={root}>
          {entries.length ? renderChildren(root, entries) : <p className="py-4 text-muted">No Hurl files in this folder.</p>}
        </nav>
      )}
    </div>
  );
}
