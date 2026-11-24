import type { ReactNode } from "react";
import { useDraggable } from "@dnd-kit/react";
import { FileIcon } from "./FileIcon";
import { Button } from "../../../components/ui/button";
import type { Entry } from "../Collections";

export function DraggableFileRow({
  entry,
  parent,
  isCurrent,
  disabled,
  onOpen,
}: {
  entry: Entry;
  parent: string;
  isCurrent: boolean;
  disabled: boolean;
  onOpen: () => void;
}) {
  return (
    <DragSource entry={entry} parent={parent} disabled={disabled}>
      <Button
        data-tooltip={entry.name}
        data-path={entry.path}
        data-name={entry.name}
        aria-current={isCurrent ? "true" : undefined}
        onPress={onOpen}
      >
        <FileIcon name={entry.name} size={16} />
        <span className="min-w-0 truncate">{entry.name}</span>
      </Button>
    </DragSource>
  );
}

/** Makes a tree row draggable; Tree's DragDropProvider moves it into the folder it is dropped on. */
export function DragSource({ entry, parent, disabled, children }: { entry: Entry; parent: string; disabled: boolean; children: ReactNode }) {
  const { ref, isDragging } = useDraggable({ id: entry.path, data: { entry, parent }, disabled });
  return <div ref={ref} className="file-tree-drag-source" data-dragging={isDragging || undefined}>{children}</div>;
}
