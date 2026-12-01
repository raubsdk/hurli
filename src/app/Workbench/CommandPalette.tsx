import type { Command, ModalProps } from "@artisansdk/workbench";
import { useWorkbench } from "@artisansdk/workbench/react";
import { useService, useSignal } from "@artisansdk/architect/react";
import { Collections } from "../Collections/Collections";
import { Environments } from "../Environments/Environments";
import { Picker } from "./Picker";
import { CircleSlash2, RotateCcwClock, SlidersHorizontal } from "lucide-react";

export function CommandPalette({ close }: ModalProps) {
  const workbench = useWorkbench();
  const collections = useService(Collections);
  const { recent, root } = useSignal(collections.state);
  const environments = useService(Environments);
  const { list: environmentList, selected: environment } = useSignal(environments.state);
  // Workbench commands are registered once at startup, so the recent folders, which change, are listed here instead.
  const recentCommands: Command[] = recent.filter((folder) => folder !== root).map((folder) => ({
    id: `recent:${folder}`,
    label: `Open recent folder: ${folder.split(/[\\/]/).filter(Boolean).pop() || folder}`,
    icon: <RotateCcwClock size={16} />,
    keywords: [folder, "folder", "collection"],
    run: () => void collections.openFolder(folder).catch((error) => workbench.toast(error instanceof Error ? error.message : String(error), { variant: "negative" })),
  }));
  const environmentCommands: Command[] = environmentList.length ? [
    ...environmentList.filter(({ id }) => id !== environment).map(({ id, label }) => ({
      id: `environment:${id}`, label: `Use environment: ${label}`, icon: <SlidersHorizontal size={16} />, keywords: ["env", "variables", id], run: () => environments.select(id),
    })),
    ...(environment ? [{ id: "environment:none", label: "Use no environment", icon: <CircleSlash2 size={16} />, keywords: ["env", "variables"], run: () => environments.select(null) }] : []),
  ] : [];
  const commands = (needle: string) => [...workbench.commands(), ...recentCommands, ...environmentCommands].filter((command) =>
    command.id !== "commands" && [command.label, ...(command.keywords ?? [])].some((value) => value.toLowerCase().includes(needle.toLowerCase())),
  );

  function run(command: Command) {
    close();
    if (workbench.getCommand(command.id)) workbench.runCommand(command.id);
    else command.run?.();
  }

  return <Picker label="Search commands" placeholder="Search commands…" items={commands} onChoose={run} empty="No matching commands." footer="↑ ↓ to choose · Enter to run · Esc to close" />;
}
