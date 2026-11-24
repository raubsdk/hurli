import type { ReactNode } from "react";
import { useDraggable } from "@dnd-kit/react";
import { FileCode2 } from "lucide-react";
import { Button } from "../../../components/ui/button";
import type { Entry } from "../Collections";

export function DraggableFileRow({
  entry,
  method,
  parent,
  isCurrent,
  disabled,
  onOpen,
}: {
  entry: Entry;
  /** The request method, when the file holds exactly one request the grammar can read. */
  method?: string;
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
        aria-label={method ? `${entry.name}, ${method} request` : undefined}
        aria-current={isCurrent ? "true" : undefined}
        onPress={onOpen}
      >
        <FileCode2 size={16} aria-hidden="true" />
        <span className="min-w-0 truncate">{entry.name}</span>
        {method && <span className="file-tree-method" aria-hidden="true">{method}</span>}
      </Button>
    </DragSource>
  );
}

/** Makes a tree row draggable; Tree's DragDropProvider moves it into the folder it is dropped on. */
export function DragSource({ entry, parent, disabled, children }: { entry: Entry; parent: string; disabled: boolean; children: ReactNode }) {
  const { ref, isDragging } = useDraggable({ id: entry.path, data: { entry, parent }, disabled });
  return <div ref={ref} className="file-tree-drag-source" data-dragging={isDragging || undefined}>{children}</div>;
}
