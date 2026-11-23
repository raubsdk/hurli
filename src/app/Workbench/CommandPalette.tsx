import { useEffect, useId, useRef, useState } from "react";
import type { ModalProps } from "@artisansdk/workbench";
import { useWorkbench } from "@artisansdk/workbench/react";

export function CommandPalette({ close }: ModalProps) {
  const workbench = useWorkbench();
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState(0);
  const listId = useId();
  const list = useRef<HTMLUListElement>(null);
  const needle = query.trim().toLowerCase();
  const commands = workbench.commands().filter((command) =>
    [command.label, ...(command.keywords ?? [])].some((value) => value.toLowerCase().includes(needle)),
  );

  useEffect(() => {
    list.current?.children[selected]?.scrollIntoView({ block: "nearest" });
  }, [selected]);

  function run(id: string) {
    close();
    workbench.runCommand(id);
  }

  return (
    <div className="flex min-h-0 flex-col">
      <input
        data-autofocus
        className="command-search"
        role="combobox"
        aria-label="Search commands"
        aria-expanded="true"
        aria-autocomplete="list"
        aria-controls={listId}
        aria-activedescendant={commands[selected] ? `${listId}-${selected}` : undefined}
        placeholder="Search commands…"
        autoComplete="off"
        value={query}
        onChange={(event) => { setQuery(event.target.value); setSelected(0); }}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return;
          if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault();
            const delta = event.key === "ArrowDown" ? 1 : -1;
            setSelected((value) => Math.max(0, Math.min(commands.length - 1, value + delta)));
          } else if (event.key === "Enter" && commands[selected]) {
            event.preventDefault();
            run(commands[selected].id);
          }
        }}
      />
      <ul ref={list} id={listId} role="listbox" aria-label="Commands" className="overflow-y-auto p-2">
        {commands.map((command, index) => (
          <li
            key={command.id}
            id={`${listId}-${index}`}
            role="option"
            aria-selected={index === selected}
            className="command-option"
            onPointerMove={() => setSelected(index)}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => run(command.id)}
          >
            {command.label}
          </li>
        ))}
      </ul>
      {commands.length === 0 && <p role="status" className="px-4 pb-6 text-sm text-muted">No matching commands.</p>}
      <p className="border-t border-border px-4 py-3 text-xs text-muted">↑ ↓ to choose · Enter to run · Esc to close</p>
    </div>
  );
}
