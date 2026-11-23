import { useService, useSignal } from "@artisansdk/architect/react";
import { FolderOpen } from "lucide-react";
import { Collections } from "../Collections";

export function HeaderActions() {
  const collections = useService(Collections);
  const { root, opening } = useSignal(collections.state);
  if (!root) return null;
  return (
    <button type="button" className="collection-action ml-auto" aria-label="Open folder" data-tooltip="Open folder" disabled={opening} onClick={() => void collections.openFolder()}>
      <FolderOpen size={16} aria-hidden="true" />
    </button>
  );
}
