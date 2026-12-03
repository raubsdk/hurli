import { useState } from "react";
import { useService, useSignal } from "@artisansdk/architect/react";
import { invoke } from "@tauri-apps/api/core";
import { useWorkbench } from "@artisansdk/workbench/react";
import { Appearance, type Theme } from "./Appearance";
import { EditorSettings, fontSizes, type FontSize } from "./EditorSettings";
import { Select } from "../../components/ui/select";

const options: { value: Theme; label: string }[] = [
  { value: "system", label: "System" },
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
];

export function Settings() {
  const appearance = useService(Appearance);
  const { theme, notice } = useSignal(appearance.state);
  const editor = useService(EditorSettings);
  const { fontSize, wrap, autosave, history, checkUpdates, notice: editorNotice } = useSignal(editor.state);
  const workbench = useWorkbench();
  const [cleared, setCleared] = useState<string | null>(null);
  const clearHistory = () => invoke("clear_history").then(() => setCleared("Response history cleared."), (error) => setCleared(String(error)));

  return (
    <main id="workspace" tabIndex={-1} className="p-6">
      <h1 className="text-2xl font-semibold tracking-tight">Settings</h1>
      <p className="mt-2 text-sm text-muted">Preferences for this device.</p>
      <fieldset className="mt-8 max-w-lg border-t border-border pt-6" aria-describedby="appearance-description">
        <legend className="px-1 text-sm font-semibold">Appearance</legend>
        <p id="appearance-description" className="text-sm text-muted">Match your system or choose a light or dark workspace.</p>
        <div className="mt-4 flex flex-wrap gap-3">
          {options.map(({ value, label }) => (
            <label key={value} className="theme-option">
              <input type="radio" name="appearance" value={value} checked={theme === value} onChange={() => appearance.setTheme(value)} />
              {label}
            </label>
          ))}
        </div>
        {notice && <p role="status" className="mt-4 text-sm text-muted">{notice}</p>}
      </fieldset>
      <fieldset className="mt-8 max-w-lg border-t border-border pt-6" aria-describedby="editor-description">
        <legend className="px-1 text-sm font-semibold">Editor</legend>
        <p id="editor-description" className="text-sm text-muted">How requests and response bodies read.</p>
        <div className="mt-4 flex items-center gap-3 text-sm">
          <span>Font size</span>
          <Select aria-label="Font size" value={String(fontSize)} onChange={(value) => editor.set({ fontSize: Number(value) as FontSize })}
            options={fontSizes.map((size) => ({ value: String(size), label: `${size} px` }))} />
        </div>
        <label className="mt-4 flex items-center gap-2 text-sm">
          <input type="checkbox" checked={wrap} onChange={(event) => editor.set({ wrap: event.target.checked })} />
          Wrap long lines in requests
        </label>
        <label className="mt-4 flex items-center gap-2 text-sm">
          <input type="checkbox" checked={autosave} onChange={(event) => editor.set({ autosave: event.target.checked })} />
          Save automatically
        </label>
        {editorNotice && <p role="status" className="mt-4 text-sm text-muted">{editorNotice}</p>}
      </fieldset>
      <fieldset className="mt-8 max-w-lg border-t border-border pt-6">
        <legend className="px-1 text-sm font-semibold">Responses</legend>
        <label className="flex items-center gap-2 text-sm" data-tooltip="Kept on this device, outside your collection: the last 20 runs of each file">
          <input type="checkbox" checked={history} onChange={(event) => editor.set({ history: event.target.checked })} />
          Keep response history
        </label>
        <button type="button" className="request-button mt-4" onClick={() => void clearHistory()}>Clear response history</button>
        {cleared && <p role="status" className="mt-4 text-sm text-muted">{cleared}</p>}
      </fieldset>
      <fieldset className="mt-8 max-w-lg border-t border-border pt-6">
        <legend className="px-1 text-sm font-semibold">Updates</legend>
        <label className="flex items-center gap-2 text-sm" data-tooltip="Asks GitHub for the latest release when Hurli starts">
          <input type="checkbox" checked={checkUpdates} onChange={(event) => editor.set({ checkUpdates: event.target.checked })} />
          Check for updates when Hurli starts
        </label>
        <button type="button" className="request-button mt-4" onClick={() => workbench.runCommand("updates.check")}>Check now</button>
      </fieldset>
    </main>
  );
}
