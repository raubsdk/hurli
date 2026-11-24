import { useService, useSignal } from "@artisansdk/architect/react";
import { useWorkbench } from "@artisansdk/workbench/react";
import { Folder, FolderOpen, RotateCcwClock } from "lucide-react";
import { Button, Menu, MenuItem, MenuTrigger, Popover } from "react-aria-components";
import { Collections } from "../Collections";

export function HeaderActions() {
  const collections = useService(Collections);
  const { root, opening, recent } = useSignal(collections.state);
  const workbench = useWorkbench();
  if (!root) return null;
  const others = recent.filter((folder) => folder !== root);
  const open = (folder?: string) => void collections.openFolder(folder)
    .catch((error) => workbench.toast(error instanceof Error ? error.message : String(error), { variant: "negative" }));
  return (
    <>
      <button type="button" className="collection-action ml-auto" aria-label="Open folder" aria-keyshortcuts="Meta+O Control+O"
        data-tooltip={`Open folder (${/Mac/.test(navigator.platform) ? "⌘O" : "Ctrl+O"})`} disabled={opening} onClick={() => open()}>
        <FolderOpen size={16} aria-hidden="true" />
      </button>
      <MenuTrigger>
        <Button className="collection-action" aria-label="Recent folders" data-tooltip="Recent folders" isDisabled={opening}>
          <RotateCcwClock size={16} aria-hidden="true" />
        </Button>
        <Popover placement="bottom end" offset={2} className="file-context-popover">
          <Menu aria-label="Recent folders" className="file-context-menu" onAction={(key) => open(String(key))}
            renderEmptyState={() => <p className="px-2 py-1.5 text-sm text-muted">No other recent folders</p>}>
            {others.map((folder) => (
              <MenuItem key={folder} id={folder} textValue={folder} className="file-context-item">
                <Folder size={14} aria-hidden="true" className="shrink-0" />
                <span className="min-w-0 truncate" title={folder}>{folder.split(/[\\/]/).filter(Boolean).pop() || folder}</span>
              </MenuItem>
            ))}
          </Menu>
        </Popover>
      </MenuTrigger>
    </>
  );
}
