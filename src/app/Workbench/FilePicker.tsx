import type { ModalProps } from "@artisansdk/workbench";
import { useWorkbench } from "@artisansdk/workbench/react";
import { useService, useSignal } from "@artisansdk/architect/react";
import { Collections } from "../Collections/Collections";
import { findFiles, type FileMatch } from "./findFiles";
import { Picker } from "./Picker";

/** Open File by Name (Cmd/Ctrl+P): the open collection's files, searched by name and path. */
export function FilePicker({ close }: ModalProps) {
  const workbench = useWorkbench();
  const collections = useService(Collections);
  const { root, directories } = useSignal(collections.state);
  const open = (match: FileMatch) => {
    close();
    workbench.activate("requests");
    void collections.openFile(match.entry);
  };
  return (
    <Picker label="Search files" placeholder={root ? "Search files by name…" : "Open a folder to search its files"} items={(query) => (root ? findFiles(directories, root, query) : [])}
      onChoose={open} empty={root ? "No matching files." : "No folder open."} footer="↑ ↓ to choose · Enter to open · Esc to close" />
  );
}
