import { useEffect, useRef, useState } from "react";
import { useService } from "@artisansdk/architect/react";
import { useWorkbench } from "@artisansdk/workbench/react";
import { Collections } from "../Collections";
import { environmentFileKind, isEditableName } from "../../Environments/names";

// Inline file or folder name editor: Enter or blur renames, Escape cancels. No border or focus ring; it should read as the name itself.
export function RenameField({ path, name: current, directory = false, className = "", close }: { path: string; name: string; directory?: boolean; className?: string; close: () => void }) {
  const collections = useService(Collections);
  const workbench = useWorkbench();
  const [name, setName] = useState(current);
  const done = useRef(false);
  const input = useRef<HTMLInputElement>(null);
  // Not autoFocus: when opened from the context menu, React Aria keeps focus inside the closing
  // menu during this commit and would pull it back. One frame later the menu is gone.
  useEffect(() => {
    const frame = requestAnimationFrame(() => input.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, []);
  const finish = (save: boolean) => {
    if (done.current) return;
    done.current = true;
    const trimmed = name.trim();
    if (!save || !trimmed || trimmed === current) return close();
    // A bare name keeps the file's kind: "staging" renames an environment file to .env.staging, a request to staging.hurl.
    const filename = directory || isEditableName(trimmed) ? trimmed : environmentFileKind(current) ? `.env.${trimmed}` : `${trimmed}.hurl`;
    // Execution follows the open tabs, so a renamed file keeps its last result.
    void collections.rename(path, filename).catch((error) => workbench.toast(String(error), { variant: "negative" })).finally(close);
  };
  return (
    <input
      ref={input}
      aria-label={directory ? "Folder name" : "Filename"}
      value={name}
      className={`min-w-0 flex-1 bg-transparent ${className}`}
      style={{ outline: "none" }} // beats the global :focus-visible ring, which outranks Tailwind's layered outline-none
      onFocus={(event) => event.currentTarget.setSelectionRange(...nameRange(name, directory))}
      onChange={(event) => setName(event.target.value)}
      onBlur={() => finish(true)}
      onKeyDown={(event) => {
        if (event.key === "Enter") { event.preventDefault(); finish(true); }
        else if (event.key === "Escape") { event.preventDefault(); finish(false); }
      }}
    />
  );
}

/** The part of a filename worth retyping: "new" in .env.new, "local" in local.env, the name before .hurl. */
function nameRange(name: string, directory: boolean): [number, number] {
  if (directory) return [0, name.length];
  if (name.startsWith(".env.")) return [name.lastIndexOf(".") + 1, name.length];
  if (environmentFileKind(name)) return [0, name.length - ".env".length];
  return [0, name.toLowerCase().endsWith(".hurl") ? name.length - 5 : name.length];
}
