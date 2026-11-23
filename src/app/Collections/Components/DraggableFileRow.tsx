import { FileCode2 } from "lucide-react";
import { Button } from "../../../components/ui/button";
import type { Entry } from "../Collections";

export function DraggableFileRow({
  entry,
  method,
  isCurrent,
  isDragging,
  onPointerDown,
  onOpen,
}: {
  entry: Entry;
  /** The request method, when the file holds exactly one request the grammar can read. */
  method?: string;
  isCurrent: boolean;
  isDragging: boolean;
  onPointerDown: (event: React.PointerEvent) => void;
  onOpen: () => void;
}) {
  return (
    <div className="file-tree-drag-source" data-dragging={isDragging || undefined} onPointerDownCapture={onPointerDown /* capture: react-aria's Button stops pointerdown from bubbling */}>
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
    </div>
  );
}
