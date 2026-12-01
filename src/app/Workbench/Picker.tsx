import { useEffect, useId, useRef, useState, type ReactNode } from "react";

export interface PickerItem {
  id: string;
  label: string;
  /** Shown before the label, 16 px. */
  icon?: ReactNode;
  /** Muted text after the label, such as a file's folder. */
  detail?: string;
}

/**
 * A search field over a list, for the command palette and Open File by Name: ↑/↓ choose, Enter picks, Esc closes
 * (the modal's own). `items` filters for the typed query; the list shows what it returns.
 */
export function Picker<T extends PickerItem>({ label, placeholder, items, onChoose, onActive, empty, footer }: {
  label: string;
  placeholder: string;
  items: (query: string) => T[];
  onChoose: (item: T) => void;
  /** The highlighted item, as it changes (arrow keys, pointer, typing); undefined when nothing matches. */
  onActive?: (item: T | undefined) => void;
  empty: string;
  footer: string;
}) {
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState(0);
  const listId = useId();
  const list = useRef<HTMLUListElement>(null);
  const shown = items(query.trim());

  useEffect(() => {
    list.current?.children[selected]?.scrollIntoView({ block: "nearest" });
  }, [selected]);
  const active = shown[selected];
  useEffect(() => { onActive?.(active); }, [active?.id]);

  return (
    <div className="flex min-h-0 flex-col">
      <input
        data-autofocus
        autoFocus // also when the picker mounts after its dialog opened (a list that loads first)
        className="command-search"
        role="combobox"
        aria-label={label}
        aria-expanded="true"
        aria-autocomplete="list"
        aria-controls={listId}
        aria-activedescendant={shown[selected] ? `${listId}-${selected}` : undefined}
        placeholder={placeholder}
        autoComplete="off"
        spellCheck={false}
        value={query}
        onChange={(event) => { setQuery(event.target.value); setSelected(0); }}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return;
          // Ctrl+N / Ctrl+P move like ↓ / ↑, as in Emacs and most pickers (Cmd and Alt combinations are left alone).
          const control = event.ctrlKey && !event.metaKey && !event.altKey ? event.key.toLowerCase() : "";
          if (event.key === "ArrowDown" || event.key === "ArrowUp" || control === "n" || control === "p") {
            event.preventDefault();
            const delta = event.key === "ArrowDown" || control === "n" ? 1 : -1;
            setSelected((value) => Math.max(0, Math.min(shown.length - 1, value + delta)));
          } else if (event.key === "Enter" && shown[selected]) {
            event.preventDefault();
            onChoose(shown[selected]);
          }
        }}
      />
      {/* A fixed height, so the dialog never resizes and the search field stays put as results change. */}
      <div className="picker-results">
        <ul ref={list} id={listId} role="listbox" aria-label={label} className="p-2">
          {shown.map((item, index) => (
            <li
              key={item.id}
              id={`${listId}-${index}`}
              role="option"
              aria-selected={index === selected}
              className="command-option"
              onPointerMove={() => setSelected(index)}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => onChoose(item)}
            >
              {item.icon && <span className="command-icon" aria-hidden="true">{item.icon}</span>}
              <span className="min-w-0 truncate">{item.label}</span>
              {item.detail && <span className="ml-2 text-xs text-muted">{item.detail}</span>}
            </li>
          ))}
        </ul>
        {shown.length === 0 && <p role="status" className="px-4 pb-6 text-sm text-muted">{empty}</p>}
      </div>
      <p className="border-t border-border px-4 py-3 text-xs text-muted">{footer}</p>
    </div>
  );
}
