import { useService, useSignal } from "@artisansdk/architect/react";
import { Appearance, type Theme } from "./Appearance";

const options: { value: Theme; label: string }[] = [
  { value: "system", label: "System" },
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
];

export function Settings() {
  const appearance = useService(Appearance);
  const { theme, notice } = useSignal(appearance.state);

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
    </main>
  );
}
