import { useRef } from "react";
import { useService, useSignal } from "@artisansdk/architect/react";
import { X } from "lucide-react";
import { Collections } from "../../Collections/Collections";
import type { DocumentController } from "../../Editor/DocumentController";

/** Open files as an accessible tablist: arrows, Home and End move between tabs; Cmd/Ctrl+W or middle-click closes one. */
export function Tabs() {
  const collections = useService(Collections);
  const { tabs, document } = useSignal(collections.state);
  const list = useRef<HTMLDivElement>(null);
  if (!tabs.length) return null;

  function select(index: number) {
    collections.activate(tabs[(index + tabs.length) % tabs.length]);
    requestAnimationFrame(() => list.current?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]')?.focus());
  }

  return (
    <div ref={list} role="tablist" aria-label="Open files" className="request-tabs" onKeyDown={(event) => {
      const index = document ? tabs.indexOf(document) : 0;
      const keys: Record<string, number> = { ArrowRight: index + 1, ArrowLeft: index - 1, Home: 0, End: tabs.length - 1 };
      const next = keys[event.key];
      if (next === undefined) return;
      event.preventDefault();
      select(next);
    }}>
      {tabs.map((tab) => <Tab key={tab.path} document={tab} selected={tab === document} />)}
    </div>
  );
}

function Tab({ document, selected }: { document: DocumentController; selected: boolean }) {
  const collections = useService(Collections);
  const { dirty } = useSignal(document.changes);
  const deleted = useSignal(document.deleted);
  const close = () => void collections.close(document);
  return (
    <div className="request-tab" data-selected={selected || undefined} data-dirty={dirty || undefined}>
      <button
        type="button"
        role="tab"
        id={`tab-${document.path}`}
        aria-selected={selected}
        aria-controls={selected ? "request-panel" : undefined}
        tabIndex={selected ? 0 : -1}
        data-tooltip={document.path}
        className={deleted ? "line-through" : undefined}
        onClick={() => collections.activate(document)}
        onAuxClick={(event) => { if (event.button === 1) close(); }}
      >
        {document.name}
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
