import { useEffect, useRef, useState } from "react";
import { useService } from "@artisansdk/architect/react";
import { useWorkbench } from "@artisansdk/workbench/react";
import { SlidersHorizontal } from "lucide-react";
import { Collections } from "../Collections";
import { environmentFileKind } from "../../Environments/names";

const PREFIX = ".env.";

/**
 * Names a new environment before anything is written: starts as ".env." with the caret at the end. Enter or blur
 * creates the file at the collection root and opens it; Escape, or leaving just the prefix, creates nothing.
 * A bare name ("staging") becomes ".env.staging".
 */
export function NewEnvironmentField({ close }: { close: () => void }) {
  const collections = useService(Collections);
  const workbench = useWorkbench();
  const [name, setName] = useState(PREFIX);
  const done = useRef(false);
  const input = useRef<HTMLInputElement>(null);
  // Not autoFocus: the closing context menu holds focus during this commit (see RenameField).
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      input.current?.focus();
      input.current?.setSelectionRange(PREFIX.length, PREFIX.length);
    });
    return () => cancelAnimationFrame(frame);
  }, []);
  const finish = (save: boolean) => {
    if (done.current) return;
    done.current = true;
    const trimmed = name.trim();
    if (!save || !trimmed || trimmed === PREFIX) return close(); // ".env" alone is allowed: variables shared by every environment
    const filename = environmentFileKind(trimmed) ? trimmed : `${PREFIX}${trimmed}`;
    if (!environmentFileKind(filename)) {
      workbench.toast(`“${filename}” isn't an environment name. Use letters, numbers, dashes or dots after ".env.".`, { variant: "negative" });
      return close();
    }
    workbench.activate("requests");
    void collections.createEnvironment(filename).catch((error) => workbench.toast(String(error), { variant: "negative" })).finally(close);
  };
  return (
    <div className="file-tree-button">
      <SlidersHorizontal size={16} aria-hidden="true" className="shrink-0" />
      <input
        ref={input}
        aria-label="New environment filename"
        value={name}
        className="min-w-0 flex-1 bg-transparent p-0"
        style={{ outline: "none" }}
        onChange={(event) => setName(event.target.value)}
        onBlur={() => finish(true)}
        onKeyDown={(event) => {
          if (event.key === "Enter") { event.preventDefault(); finish(true); }
          else if (event.key === "Escape") { event.preventDefault(); finish(false); }
        }}
      />
    </div>
  );
}
