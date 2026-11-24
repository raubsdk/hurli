import { useService, useSignal } from "@artisansdk/architect/react";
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
  const { fontSize, wrap, notice: editorNotice } = useSignal(editor.state);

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
        {editorNotice && <p role="status" className="mt-4 text-sm text-muted">{editorNotice}</p>}
      </fieldset>
    </main>
  );
}
