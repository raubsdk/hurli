import { useService, useSignal } from "@artisansdk/architect/react";
import { useWorkbench } from "@artisansdk/workbench/react";
import { FolderOpen } from "lucide-react";
import { Button, Menu, MenuItem, MenuTrigger, Popover, Separator } from "react-aria-components";
import { Collections } from "../Collections";

export function HeaderActions() {
  const collections = useService(Collections);
  const { root, opening, recent } = useSignal(collections.state);
  const workbench = useWorkbench();
  if (!root) return null;
  const others = recent.filter((folder) => folder !== root);
  return (
    <MenuTrigger>
      <Button className="collection-action ml-auto" aria-label="Open folder" data-tooltip="Open folder or a recent one" isDisabled={opening}>
        <FolderOpen size={16} aria-hidden="true" />
      </Button>
      <Popover placement="bottom end" offset={2} className="file-context-popover">
        <Menu aria-label="Open folder" className="file-context-menu" onAction={(key) => void collections.openFolder(key === "open" ? undefined : String(key))
          .catch((error) => workbench.toast(error instanceof Error ? error.message : String(error), { variant: "negative" }))}>
          <MenuItem id="open" textValue="Open folder…" className="file-context-item">
            Open folder…
            <kbd className="ml-auto pl-6 text-xs text-muted">{/Mac/.test(navigator.platform) ? "⌘O" : "Ctrl+O"}</kbd>
          </MenuItem>
          {others.length > 0 && <Separator className="my-1 border-t border-border" />}
          {others.map((folder) => (
            <MenuItem key={folder} id={folder} textValue={folder} className="file-context-item">
              <span className="min-w-0 truncate" title={folder}>{folder.split(/[\\/]/).filter(Boolean).pop() || folder}</span>
            </MenuItem>
          ))}
        </Menu>
      </Popover>
    </MenuTrigger>
  );
}
