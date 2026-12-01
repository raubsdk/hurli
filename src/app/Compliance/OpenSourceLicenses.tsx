import { useEffect, useState } from "react";
import type { ModalProps } from "@artisansdk/workbench";
import { Picker, type PickerItem } from "../Workbench/Picker";

interface License extends PickerItem { text: string; search: string }

/**
 * Everything Hurli ships and its license: Hurli itself, the bundled Hurl engine and its libraries
 * (src-tauri/licenses), and the Rust crates and JavaScript packages compiled in (notices.json, written by
 * scripts/notices.ts). Loaded when the list opens, so the 1.7 MB of text stays out of startup.
 */
async function load(): Promise<License[]> {
  const engine = import.meta.glob<string>("../../../src-tauri/licenses/*-LICENSE", { query: "?raw", import: "default" });
  const [hurli, notices, bundled] = await Promise.all([
    import("../../../LICENSE?raw").then((module) => module.default),
    import("./notices.json").then((module) => module.default),
    Promise.all(Object.entries(engine).map(async ([path, read]) => ({ name: path.split("/").pop()!.replace(/-LICENSE$/, ""), text: await read() }))),
  ]);
  return [
    { id: "hurli", label: "Hurli", detail: "MIT", text: hurli, search: "hurli mit" },
    ...bundled.map(({ name, text }) => ({ id: `engine:${name}`, label: name, detail: "Bundled with the Hurl engine", text, search: `${name} hurl engine` })),
    ...notices.packages.map((pkg) => ({
      id: `${pkg.ecosystem}:${pkg.name}@${pkg.version}`, label: pkg.name, detail: `${pkg.version} · ${pkg.license} · ${pkg.ecosystem}`,
      text: notices.texts[pkg.text], search: `${pkg.name} ${pkg.license} ${pkg.ecosystem}`.toLowerCase(),
    })),
  ];
}

/** Window > Compliance: the open source license list, searchable, with the chosen component's full text. */
export function OpenSourceLicenses(_props: ModalProps) {
  const [licenses, setLicenses] = useState<License[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [shown, setShown] = useState<License | undefined>();
  useEffect(() => { void load().then(setLicenses, () => setFailed(true)); }, []);
  if (failed) return <p role="alert" className="px-4 py-6 text-sm">Couldn’t load the license list. The same notices are in the licenses folder inside the app.</p>;
  if (!licenses) return <p role="status" className="px-4 py-6 text-sm text-muted">Loading licenses…</p>;
  const filter = (query: string) => (query ? licenses.filter((license) => license.search.includes(query.toLowerCase())) : licenses);
  return (
    <div className="licenses">
      <p className="border-b border-border px-4 py-3 text-xs text-muted">Hurli is MIT licensed and includes {licenses.length - 1} open source components.</p>
      <div className="licenses-panes">
        <Picker label="Search licenses" placeholder="Search by name or license…" items={filter} onChoose={setShown} onActive={setShown}
          empty="No matching components." footer="↑ ↓ to choose · Esc to close" />
        <pre className="licenses-text" tabIndex={0} aria-label={shown ? `${shown.label} license` : "License text"}>{shown?.text ?? ""}</pre>
      </div>
    </div>
  );
}
