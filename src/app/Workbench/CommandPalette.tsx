import { useEffect, useId, useRef, useState } from "react";
import type { Command, ModalProps } from "@artisansdk/workbench";
import { useWorkbench } from "@artisansdk/workbench/react";
import { useService, useSignal } from "@artisansdk/architect/react";
import { Collections } from "../Collections/Collections";
import { Environments } from "../Environments/Environments";

export function CommandPalette({ close }: ModalProps) {
  const workbench = useWorkbench();
  const collections = useService(Collections);
  const { recent, root } = useSignal(collections.state);
  const environments = useService(Environments);
  const { list: environmentList, selected: environment } = useSignal(environments.state);
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState(0);
  const listId = useId();
  const list = useRef<HTMLUListElement>(null);
  const needle = query.trim().toLowerCase();
  // Workbench commands are registered once at startup, so the recent folders, which change, are listed here instead.
  const recentCommands: Command[] = recent.filter((folder) => folder !== root).map((folder) => ({
    id: `recent:${folder}`,
    label: `Open recent folder: ${folder.split(/[\\/]/).filter(Boolean).pop() || folder}`,
    keywords: [folder, "folder", "collection"],
    run: () => void collections.openFolder(folder).catch((error) => workbench.toast(error instanceof Error ? error.message : String(error), { variant: "negative" })),
  }));
  const environmentCommands: Command[] = environmentList.length ? [
    ...environmentList.filter(({ id }) => id !== environment).map(({ id, label }) => ({
      id: `environment:${id}`, label: `Use environment: ${label}`, keywords: ["env", "variables", id], run: () => environments.select(id),
    })),
    ...(environment ? [{ id: "environment:none", label: "Use no environment", keywords: ["env", "variables"], run: () => environments.select(null) }] : []),
  ] : [];
  const commands = [...workbench.commands(), ...recentCommands, ...environmentCommands].filter((command) =>
    [command.label, ...(command.keywords ?? [])].some((value) => value.toLowerCase().includes(needle)),
  );

  useEffect(() => {
    list.current?.children[selected]?.scrollIntoView({ block: "nearest" });
  }, [selected]);

  function run(command: Command) {
    close();
    if (workbench.getCommand(command.id)) workbench.runCommand(command.id);
    else command.run?.();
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
            run(commands[selected]);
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
            onClick={() => run(command)}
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
