import { createContext, useContext, useEffect, useId, useLayoutEffect, useRef, useState, type ReactElement, type ReactNode } from "react";
import { isTauri } from "@tauri-apps/api/core";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { DragDropProvider, useDroppable } from "@dnd-kit/react";
import { Accessibility, Feedback, PointerActivationConstraints, PointerSensor } from "@dnd-kit/dom";
import { pointerIntersection } from "@dnd-kit/collision";
import { useService, useSignal } from "@artisansdk/architect/react";
import { useWorkbench } from "@artisansdk/workbench/react";
import { Menu, MenuItem, Popover } from "react-aria-components";
import { Button } from "../../../components/ui/button";
import { Collapsible, CollapsibleContent } from "../../../components/ui/collapsible";
import { ChevronRight, FilePlus2, Folder, FolderOpen, FolderPlus, SlidersHorizontal, X } from "lucide-react";
import { FileIcon } from "./FileIcon";
import { NewEnvironmentField } from "./NewEnvironmentField";
import { FileContextMenu } from "./FileContextMenu";
import { DraggableFileRow, DragSource } from "./DraggableFileRow";
import { Collections, within, type Entry } from "../Collections";

// ponytail: pointer events (dnd-kit), because WKWebView never delivers HTML5 dragover/drop/dragend.
// Mouse/touch only; add a "Move to…" context-menu item if keyboard moves are needed. Rows are buttons, which dnd-kit
// won't drag from by default, so activation is allowed anywhere after 4px of movement.
const sensors = [PointerSensor.configure({
  activationConstraints: [new PointerActivationConstraints.Distance({ value: 4 })],
  preventActivation: () => false,
})];

/** The folder files dragged in from the file manager would be copied into, while they're over the tree. */
const ImportTarget = createContext<string | null>(null);

/** A drop region for `directory`. Folders nest, so the deepest region under the pointer wins (priority = depth). */
function DropDir({ directory, depth, className, children }: { directory: string; depth: number; className?: string; children: ReactNode }) {
  const { ref } = useDroppable({ id: useId(), data: { directory }, collisionPriority: depth, collisionDetector: pointerIntersection });
  const importing = useContext(ImportTarget) === directory;
  return <div ref={ref} className={className} data-directory={directory} data-import-target={importing || undefined}>{children}</div>;
}

type Dragged = { entry: Entry; parent: string }; // a DragSource's data

export function Tree() {
  const collections = useService(Collections);
  const { root, directories, expanded, opening, error, document, recent } = useSignal(collections.state);
  const workbench = useWorkbench();
  const [dragged, setDragged] = useState<{ path: string; parent: string; isDirectory: boolean } | null>(null);
  const [moving, setMoving] = useState(false);
  const [creating, setCreating] = useState(false);
  const [untitled, setUntitled] = useState<string | null>(null); // new file or folder waiting for its first name
  const entries = root ? directories[root] ?? [] : [];
  const name = root?.split(/[\\/]/).filter(Boolean).pop() || root;

  const [dropTarget, setDropTarget] = useState<string | null>(null);
  const expandTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hoverTarget = useRef<string | null>(null);

  // FLIP: note where every row sits before the silhouette moves, then slide each from there to its new place.
  const tree = useRef<HTMLDivElement>(null);
  const before = useRef<Map<Element, number> | null>(null);
  const rows = () => Array.from(tree.current?.querySelectorAll<HTMLElement>(".file-tree-silhouette, .file-tree-drag-source:not([data-dnd-placeholder], [data-dnd-dragging])") ?? []);
  useLayoutEffect(() => {
    const first = before.current;
    before.current = null;
    if (!first || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    for (const row of rows()) {
      const top = first.get(row);
      if (top === undefined) continue; // new rows (the silhouette in another list) fade in through CSS
      row.getAnimations().forEach((animation) => animation.cancel()); // measure the real spot, not a mid-slide one
      const delta = top - row.getBoundingClientRect().top;
      if (delta) row.animate([{ transform: `translateY(${delta}px)` }, { transform: "none" }], { duration: 150, easing: "ease-out" });
    }
  }, [dropTarget]);

  function setTarget(directory: string | null) {
    if (hoverTarget.current === directory) return;
    before.current = new Map(rows().map((row) => [row, row.getBoundingClientRect().top]));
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
  const justDragged = useRef(false);
  const typed = useRef({ text: "", at: 0 });
  const toastError = (error: unknown) => workbench.toast(error instanceof Error ? error.message : String(error), { variant: "negative" });
  // New request / New folder at the collection root, from the header buttons or a right-click on the tree's empty space.
  // New environment never creates a placeholder file: it asks for the name first, at the root (see NewEnvironmentField).
  const [naming, setNaming] = useState(false);
  const newEnvironment = () => setNaming(true);
  function create(kind: "file" | "folder") {
    setCreating(true);
    const made = kind === "file" ? collections.createUntitled().then((path) => { workbench.activate("requests"); return path; }) : collections.createFolder();
    void made.then(setUntitled).catch(toastError).finally(() => setCreating(false));
  }
  const menuAnchor = useRef<HTMLSpanElement>(null);
  const [menuAt, setMenuAt] = useState<{ x: number; y: number } | null>(null);

  // Tree keys over the visible rows: arrows, Home/End, Right/Left to expand, collapse or reach the parent, and typeahead.
  function navigate(event: React.KeyboardEvent<HTMLElement>) {
    const target = event.target as HTMLElement;
    if (!(target instanceof HTMLButtonElement) || !target.dataset.path || event.metaKey || event.ctrlKey || event.altKey) return;
    const rows = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>("button[data-path]")).filter((row) => row.offsetParent !== null);
    const index = rows.indexOf(target);
    const open = target.getAttribute("aria-expanded");
    let next: HTMLButtonElement | null | undefined;
    if (event.key === "ArrowDown") next = rows[index + 1];
    else if (event.key === "ArrowUp") next = rows[index - 1];
    else if (event.key === "Home") next = rows[0];
    else if (event.key === "End") next = rows[rows.length - 1];
    else if (event.key === "ArrowRight") {
      if (open === "false") collections.setExpanded(target.dataset.path, true);
      else if (open === "true") next = rows[index + 1];
    } else if (event.key === "ArrowLeft") {
      if (open === "true") collections.setExpanded(target.dataset.path, false);
      else next = target.closest(".react-aria-DisclosurePanel")?.parentElement?.querySelector<HTMLButtonElement>("button[data-path]");
    } else if (event.key.length === 1 && event.key !== " ") {
      const now = event.timeStamp;
      typed.current = { text: (now - typed.current.at < 700 ? typed.current.text : "") + event.key.toLowerCase(), at: now };
      const { text } = typed.current;
      const start = text.length === 1 ? index + 1 : index; // a fresh letter moves on to the next match
      next = [...rows.slice(start), ...rows.slice(0, start)].find((row) => row.dataset.name?.toLowerCase().startsWith(text));
    } else return;
    event.preventDefault();
    next?.focus();
  }

  useEffect(clearHover, [root]);

  // Files dropped from the file manager copy into the folder under the pointer, or the collection's top level when
  // they're over the tree but no folder. Drops anywhere else are ignored.
  const [importTarget, setImportTarget] = useState<string | null>(null);
  useEffect(() => {
    if (!root || !isTauri()) return;
    const at = ({ x, y }: { x: number; y: number }) => {
      const element = window.document.elementFromPoint(x, y);
      if (!element || !tree.current?.contains(element)) return null;
      return element.closest<HTMLElement>("[data-directory]")?.dataset.directory || root;
    };
    let stop: (() => void) | null = null;
    let disposed = false;
    void getCurrentWebview().onDragDropEvent(({ payload }) => {
      if (payload.type === "leave") return setImportTarget(null);
      const target = at(payload.position.toLogical(window.devicePixelRatio));
      if (payload.type !== "drop") return setImportTarget(target);
      setImportTarget(null);
      if (!target) return;
      const folder = target === root ? name : target.split(/[\\/]/).pop();
      collections.importFiles(payload.paths, target).then(
        (count) => workbench.toast(`Copied ${count === 1 ? "1 item" : `${count} items`} into ${folder}.`, { variant: "positive" }),
        toastError,
      );
    }).then((unlisten) => { if (disposed) unlisten(); else stop = unlisten; });
    return () => {
      disposed = true;
      stop?.();
    };
  }, [root]); // eslint-disable-line react-hooks/exhaustive-deps -- one listener per collection
  // The whole collection is loaded up front, but a folder's rows mount only once it has been opened (and stay, so it
  // can animate closed). Mounting every collapsed folder made each state change, like opening a file, re-render the
  // entire collection with its drag hooks.
  const opened = useRef(new Set<string>());
  useEffect(() => { opened.current.clear(); }, [root]);
  useEffect(() => () => {
    if (expandTimer.current !== null) clearTimeout(expandTimer.current);
  }, []);

  // Where the item would land: the folder under the pointer, or where it already is when that folder is the item itself
  // (or inside it) or the pointer is off the tree.
  function targetOf(source: Dragged | undefined, directory: string | undefined) {
    if (!source) return null;
    return directory && !within(directory, source.entry.path) ? directory : source.parent;
  }

  function silhouette(indent = false) {
    if (!dragged) return null;
    const label = dragged.path.split(/[\\/]/).pop();
    return (
      <div key="drop-silhouette" className={`file-tree-button file-tree-silhouette${indent ? " ml-4" : ""}`} aria-hidden="true">
        {dragged.isDirectory ? <><ChevronRight size={16} /><Folder size={16} /></> : <FileIcon name={label ?? ""} size={16} />}
        <span className="min-w-0 truncate">{label}</span>
      </div>
    );
  }

  // Folders come first and each group is sorted by name, so the silhouette sits where the item will land after the move.
  function renderChildren(directory: string, items: Entry[], depth: number) {
    // A new file stays at the bottom until it is named, then sorts normally.
    // (A new folder already sorts among the folders.)
    const pending = items.find((entry) => entry.path === untitled && !entry.isDirectory);
    const ordered = pending ? [...items.filter((entry) => entry !== pending), pending] : items;
    const nodes = ordered.map((entry) => renderEntry(entry, directory, depth));
    if (dragged && dropTarget === directory) {
      const filename = dragged.path.split(/[\\/]/).pop() ?? "";
      const index = items.findIndex((entry) => entry.isDirectory === dragged.isDirectory && entry.name.localeCompare(filename, undefined, { numeric: true }) > 0);
      const end = dragged.isDirectory ? items.filter((entry) => entry.isDirectory).length : items.length;
      nodes.splice(index < 0 ? end : index, 0, silhouette()!);
    }
    return nodes;
  }

  function renderEntry(entry: Entry, parent: string, depth: number): ReactElement {
    const children = directories[entry.path];
    if (entry.isDirectory) {
      const isOpen = expanded.includes(entry.path);
      if (isOpen) opened.current.add(entry.path);
      const mounted = opened.current.has(entry.path);
      return (
        <Collapsible
          key={entry.path}
          isExpanded={isOpen}
          onExpandedChange={(open) => { if (!justDragged.current) collections.setExpanded(entry.path, open); }}
        >
          <FileContextMenu entry={entry} disabled={moving} startRenaming={entry.path === untitled} onRenameEnd={() => setUntitled(null)} onCreated={setUntitled} onNewEnvironment={newEnvironment}>
            <DropDir directory={entry.path} depth={depth + 1} className="file-tree-drop-zone"><DragSource entry={entry} parent={parent} disabled={moving}>
              <Button slot="trigger" data-tooltip={entry.name} data-path={entry.path} data-name={entry.name}>
                <ChevronRight size={16} aria-hidden="true" className="file-tree-chevron" style={{ transform: isOpen ? "rotate(90deg)" : undefined }} />
                <Folder size={16} aria-hidden="true" />
                <span className="min-w-0 truncate">{entry.name}</span>
              </Button>
            </DragSource></DropDir>
          </FileContextMenu>
          {!isOpen && dropTarget === entry.path && silhouette(true)}
          <CollapsibleContent>
            <DropDir directory={entry.path} depth={depth + 1} className="ml-4 flex min-w-0 flex-col">
              {mounted && children && renderChildren(entry.path, children, depth + 1)}
              {mounted && children?.length === 0 && <p className="px-2 py-2 text-xs text-muted">Empty folder</p>}
              {mounted && !children && !error && <p role="status" className="px-2 py-2 text-xs text-muted">Loading…</p>}
            </DropDir>
          </CollapsibleContent>
        </Collapsible>
      );
    }
    return (
      <FileContextMenu key={entry.path} entry={entry} disabled={moving} startRenaming={entry.path === untitled} onRenameEnd={() => setUntitled(null)} onNewEnvironment={newEnvironment}>
        <DraggableFileRow
          entry={entry}
          parent={parent}
          isCurrent={document?.path === entry.path}
          disabled={moving}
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
    <ImportTarget.Provider value={importTarget}>
    <DragDropProvider
      sensors={sensors}
      // The silhouette replaces dnd-kit's placeholder (hidden in CSS), so there is no slot to animate the drop back to.
      // Accessibility is left out: it makes each drag wrapper a focusable role="button" for keyboard dragging, which
      // the pointer-only sensors don't do, so every file's button sat inside a second, unnamed one and an extra Tab stop.
      plugins={(defaults) => [...defaults.filter((plugin) => plugin !== Accessibility), Feedback.configure({ dropAnimation: null })]}
      onDragStart={({ operation: { source } }) => {
        if (!source) return;
        const { entry, parent } = source.data as Dragged;
        justDragged.current = true;
        setDragged({ path: entry.path, parent, isDirectory: entry.isDirectory });
        setTarget(parent); // the silhouette starts in the item's own slot
      }}
      onDragOver={({ operation }) => setTarget(targetOf(operation.source?.data as Dragged | undefined, operation.target?.data.directory))}
      onDragEnd={({ operation: { source }, canceled }) => {
        setTimeout(() => { justDragged.current = false; }); // after the row's onPress has been skipped
        const directory = hoverTarget.current; // where the silhouette was
        clearHover();
        if (canceled || !directory || !source || directory === (source.data as Dragged).parent) return setDragged(null);
        setMoving(true);
        void collections.move(String(source.id), directory).catch((reason) => workbench.toast(String(reason), { variant: "negative" })).finally(() => { setMoving(false); setDragged(null); });
      }}
    >
    {/* min-h-full so a right-click anywhere below the rows still reaches the tree. Rows stop their own right-clicks. */}
    <div ref={tree} className="min-h-full py-4 text-sm" data-tree-dragging={dragged ? true : undefined} onContextMenu={(event) => {
      if (!root || creating || opening) return;
      event.preventDefault();
      setMenuAt({ x: event.clientX, y: event.clientY });
    }}>
      <DropDir directory={root ?? ""} depth={0} className="file-tree-drop-zone flex min-w-0 items-center gap-2">
        <p className="min-w-0 flex-1 truncate font-medium" tabIndex={root ? 0 : undefined} data-tooltip={root ?? undefined} data-tooltip-place="bottom">{name ?? "No collection open"}</p>
        {root && <button type="button" className="collection-action" data-tooltip="New request" aria-label="New request" disabled={creating || opening} onClick={() => create("file")}>
          <FilePlus2 size={16} aria-hidden="true" />
        </button>}
        {root && <button type="button" className="collection-action" data-tooltip="New folder" aria-label="New folder" disabled={creating || opening} onClick={() => create("folder")}>
          <FolderPlus size={16} aria-hidden="true" />
        </button>}
      </DropDir>
      {!root && <button type="button" className="folder-button mt-3" onClick={() => void collections.openFolder().catch(toastError)} disabled={opening}>
        <FolderOpen size={16} aria-hidden="true" />
        {opening ? "Opening…" : "Open folder"}
      </button>}
      {error && <p role="alert" className="mt-3 text-sm text-muted">{error}</p>}
      {!root && recent.length > 0 && (
        <section className="mt-6" aria-labelledby="recent-folders">
          <h2 id="recent-folders" className="px-2 text-xs font-medium text-muted">Recent</h2>
          <ul className="mt-1">
            {recent.map((folder) => {
              const label = folder.split(/[\\/]/).filter(Boolean).pop() || folder;
              return (
                <li key={folder} className="flex min-w-0 items-center">
                  <button type="button" className="file-tree-button" data-tooltip={folder} disabled={opening} onClick={() => void collections.openFolder(folder).catch(toastError)}>
                    <Folder size={16} aria-hidden="true" />
                    <span className="min-w-0 truncate">{label}</span>
                  </button>
                  <button type="button" className="collection-action" aria-label={`Remove ${label} from Recent`} data-tooltip="Remove from Recent" onClick={() => collections.forgetRecent(folder)}>
                    <X size={14} aria-hidden="true" />
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      )}
      {root && (
        <nav aria-label="Collection files" className="mt-4" onKeyDown={navigate}>
          <DropDir directory={root} depth={0} className="flex min-w-0 flex-col">
            {naming && <NewEnvironmentField close={() => setNaming(false)} />}
            {entries.length ? renderChildren(root, entries, 0) : !naming && <p className="py-4 text-muted">No Hurl files in this folder.</p>}
          </DropDir>
        </nav>
      )}
      <span ref={menuAnchor} aria-hidden="true" style={{ position: "fixed", left: menuAt?.x ?? 0, top: menuAt?.y ?? 0, width: 1, height: 1, pointerEvents: "none" }} />
      <Popover triggerRef={menuAnchor} isOpen={menuAt !== null} onOpenChange={(open) => { if (!open) setMenuAt(null); }} placement="bottom start" offset={2} className="file-context-popover">
        <Menu aria-label="Collection actions" autoFocus="first" className="file-context-menu" onAction={(key) => { setMenuAt(null); if (key === "environment") newEnvironment(); else create(key === "folder" ? "folder" : "file"); }}>
          <MenuItem id="file" textValue="New request" className="file-context-item"><FilePlus2 size={16} aria-hidden="true" />New request</MenuItem>
          <MenuItem id="environment" textValue="New environment" className="file-context-item"><SlidersHorizontal size={16} aria-hidden="true" />New environment</MenuItem>
          <MenuItem id="folder" textValue="New folder" className="file-context-item"><FolderPlus size={16} aria-hidden="true" />New folder</MenuItem>
        </Menu>
      </Popover>
    </div>
    </DragDropProvider>
    </ImportTarget.Provider>
  );
}
