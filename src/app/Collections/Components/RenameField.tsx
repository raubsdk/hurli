import { useEffect, useRef, useState } from "react";
import { useService } from "@artisansdk/architect/react";
import { useWorkbench } from "@artisansdk/workbench/react";
import { Collections } from "../Collections";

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
    const filename = directory || trimmed.toLowerCase().endsWith(".hurl") ? trimmed : `${trimmed}.hurl`;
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
      onFocus={(event) => event.currentTarget.setSelectionRange(0, !directory && name.toLowerCase().endsWith(".hurl") ? name.length - 5 : name.length)}
      onChange={(event) => setName(event.target.value)}
      onBlur={() => finish(true)}
      onKeyDown={(event) => {
        if (event.key === "Enter") { event.preventDefault(); finish(true); }
        else if (event.key === "Escape") { event.preventDefault(); finish(false); }
      }}
    />
  );
}
