import { useState } from "react";
import { useService } from "@artisansdk/architect/react";
import { useWorkbench } from "@artisansdk/workbench/react";
import { SlidersHorizontal } from "lucide-react";
import { Collections } from "../Collections";
import { environmentFileKind } from "../../Environments/names";
import { useNameField } from "./nameField";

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
  const field = useNameField((save) => {
    const trimmed = name.trim();
    if (!save || !trimmed || trimmed === PREFIX) return close(); // ".env" alone is allowed: variables shared by every environment
    const filename = environmentFileKind(trimmed) ? trimmed : `${PREFIX}${trimmed}`;
    if (!environmentFileKind(filename)) {
      workbench.toast(`“${filename}” isn't an environment name. Use letters, numbers, dashes or dots after ".env.".`, { variant: "negative" });
      return close();
    }
    workbench.activate("requests");
    void collections.createEnvironment(filename).catch((error) => workbench.toast(String(error), { variant: "negative" })).finally(close);
  }, (input) => {
    input.focus();
    input.setSelectionRange(PREFIX.length, PREFIX.length);
  });
  return (
    <div className="file-tree-button">
      <SlidersHorizontal size={16} aria-hidden="true" className="shrink-0" />
      <input
        {...field}
        aria-label="New environment filename"
        value={name}
        className="min-w-0 flex-1 bg-transparent p-0"
        style={{ outline: "none" }}
        onChange={(event) => setName(event.target.value)}
      />
    </div>
  );
}
