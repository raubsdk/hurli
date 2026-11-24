import { useRef, useState } from "react";
import { DragDropProvider } from "@dnd-kit/react";
import { isSortable, useSortable } from "@dnd-kit/react/sortable";
import { PointerActivationConstraints, PointerSensor } from "@dnd-kit/dom";
import { RestrictToHorizontalAxis } from "@dnd-kit/abstract/modifiers";
import { useService, useSignal } from "@artisansdk/architect/react";
import { useWorkbench } from "@artisansdk/workbench/react";
import { Command, LoaderCircle, Plus, X } from "lucide-react";
import { Collections } from "../../Collections/Collections";
import type { DocumentController } from "../../Editor/DocumentController";
import { Execution } from "../../Execution/Execution";

// Pointer only: the keyboard sensor would claim Space/Enter, which activate a tab; Alt+←/→ reorders instead.
// The 4px distance keeps clicks as clicks, and drags never start on the close button.
const sensors = [PointerSensor.configure({
  activationConstraints: [new PointerActivationConstraints.Distance({ value: 4 })],
  preventActivation: (event) => event.target instanceof Element && event.target.closest(".request-tab-close") !== null,
})];

const isMac = /Mac|iPhone|iPad/.test(navigator.platform);
// The Command icon stands in for ⌘ on macOS, so the label only adds the key.
const commandKey = isMac ? "K" : "Ctrl K";

/**
 * Open files as an accessible tablist: arrows, Home and End move between tabs; Cmd/Ctrl+W or middle-click closes one.
 * Drag a tab, or press Alt/Option+←/→ on it, to reorder.
 * New request follows the last tab; Commands sits at the strip's right edge. There is always at least one tab (see
 * Collections.ensureTab).
 */
export function Tabs() {
  const collections = useService(Collections);
  const workbench = useWorkbench();
  const { tabs, document } = useSignal(collections.state);
  const list = useRef<HTMLDivElement>(null);
  const [dragging, setDragging] = useState(false);

  const focusSelected = () => requestAnimationFrame(() => list.current?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]')?.focus());

  function select(index: number) {
    collections.activate(tabs[(index + tabs.length) % tabs.length]);
    focusSelected();
  }

  return (
    <div className="request-tabs" data-tabs-dragging={dragging || undefined}>
      {tabs.length > 0 && <DragDropProvider
        sensors={sensors}
        modifiers={[RestrictToHorizontalAxis]}
        onDragStart={() => setDragging(true)}
        onDragEnd={({ operation: { source }, canceled }) => {
          setDragging(false);
          // dnd-kit reorders the DOM during the drag and reverts it on cancel (Escape); commit the final slot here.
          const tab = tabs.find((candidate) => candidate.path === source?.id);
          if (!canceled && tab && isSortable(source)) collections.moveTab(tab, source.index);
        }}
      ><div ref={list} role="tablist" aria-label="Open files" className="request-tablist" onKeyDown={(event) => {
        const index = document ? tabs.indexOf(document) : 0;
        if (event.altKey && document && (event.key === "ArrowLeft" || event.key === "ArrowRight")) {
          event.preventDefault();
          collections.moveTab(document, index + (event.key === "ArrowRight" ? 1 : -1));
          focusSelected(); // the moved tab's element may lose focus when React reorders it
          return;
        }
        const keys: Record<string, number> = { ArrowRight: index + 1, ArrowLeft: index - 1, Home: 0, End: tabs.length - 1 };
        const next = keys[event.key];
        if (next === undefined) return;
        event.preventDefault();
        select(next);
      }}>
        {tabs.map((tab, index) => <Tab key={tab.path} document={tab} index={index} selected={tab === document} />)}
      </div></DragDropProvider>}
      {/* Right after the last tab, outside the tablist so arrow keys still move only between tabs. */}
      <button type="button" className="tab-action tab-new" aria-label="New request" aria-keyshortcuts="Meta+N Control+N" data-tooltip={`New request (${isMac ? "⌘N" : "Ctrl+N"})`} onClick={() => collections.newRequest()}>
        <Plus size={14} aria-hidden="true" />
      </button>
      <div className="tab-actions">
        <button type="button" className="tab-commands" aria-label="Show commands" aria-keyshortcuts="Meta+K Control+K" data-tooltip="Commands" onClick={() => workbench.openModal("commands")}>
          <Command size={14} aria-hidden="true" />
          <kbd>{commandKey}</kbd>
        </button>
      </div>
    </div>
  );
}

function Tab({ document, index, selected }: { document: DocumentController; index: number; selected: boolean }) {
  const collections = useService(Collections);
  const { ref, isDragging } = useSortable({ id: document.path, index });
  const { dirty } = useSignal(document.changes);
  const deleted = useSignal(document.deleted);
  const running = useSignal(useService(Execution).state).active?.path === document.path;
  const close = () => void collections.close(document);
  return (
    <div ref={ref} className="request-tab" data-selected={selected || undefined} data-dirty={dirty || undefined} data-dragging={isDragging || undefined}>
      <button
        type="button"
        role="tab"
        id={`tab-${document.path}`}
        aria-selected={selected}
        aria-controls={selected ? "request-panel" : undefined}
        tabIndex={selected ? 0 : -1}
        aria-keyshortcuts="Alt+ArrowLeft Alt+ArrowRight"
        data-tooltip={document.untitled ? "Not saved yet. Saving creates it at the collection’s top level" : document.path}
        className={deleted ? "line-through" : undefined}
        onClick={() => collections.activate(document)}
        onAuxClick={(event) => { if (event.button === 1) close(); }}
      >
        {running && <LoaderCircle size={12} aria-hidden="true" className="mr-1.5 inline align-[-2px] motion-safe:animate-spin" />}
        {document.name}
        {running && <span className="sr-only"> (running)</span>}
        {dirty && <span className="sr-only"> (unsaved)</span>}
      </button>
      {/* Not in the tab order: the tablist is one stop, and Cmd/Ctrl+W closes from the keyboard. */}
      <button type="button" tabIndex={-1} className="request-tab-close" aria-label={`Close ${document.name}`} data-tooltip={dirty ? "Unsaved changes. Close tab" : "Close tab"} onClick={close}>
        <span className="request-tab-dirty" aria-hidden="true" />
        <X size={14} aria-hidden="true" className="request-tab-x" />
      </button>
    </div>
  );
}
