import { useEffect, useState, type FormEvent } from "react";
import type { ModalProps } from "@artisansdk/workbench";
import { useService, useSignal } from "@artisansdk/architect/react";
import { invoke } from "@tauri-apps/api/core";
import { KeyRound, Trash2 } from "lucide-react";
import { Environments } from "./Environments";

/**
 * The chosen environment's secrets in the OS keychain (Rust's keychain.rs). They override its secrets files. Names are
 * listed; values are only ever written, never read back here.
 */
export function KeychainSecrets(_: ModalProps) {
  const environments = useService(Environments);
  const { root, list, selected } = useSignal(environments.state);
  const environment = list.find((item) => item.id === selected);
  const [names, setNames] = useState<string[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [name, setName] = useState("");
  const [value, setValue] = useState("");
  const target = root && selected ? { root, environment: selected } : null;

  const load = async () => {
    if (!target) return;
    try {
      setNames(await invoke<string[]>("keychain_names", target));
    } catch (reason) {
      setError(String(reason));
    }
  };
  useEffect(() => { void load(); }, [root, selected]); // eslint-disable-line react-hooks/exhaustive-deps -- reload per environment

  async function change(command: "keychain_set" | "keychain_remove", args: Record<string, string>): Promise<boolean> {
    setBusy(true);
    setError(null);
    try {
      await invoke(command, { ...target, ...args });
      await load();
      void environments.loadVariables(); // `{{` completion offers the new names
      return true;
    } catch (reason) {
      setError(String(reason));
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    if (await change("keychain_set", { name: name.trim(), value })) {
      setName("");
      setValue("");
    }
  }

  if (!target || !environment) return <p className="p-4 text-sm text-muted">Choose an environment first.</p>;
  return (
    <div className="p-4 text-sm">
      <h3 className="font-medium">{environment.label}</h3>
      {names === null ? <p role="status" className="mt-3 text-muted">Reading the keychain…</p>
        : names.length === 0 ? <p className="mt-3 text-muted">No keychain secrets</p>
        : <ul className="mt-3" aria-label="Keychain secrets">
          {names.map((secret) => (
            <li key={secret} className="flex items-center gap-2 py-1">
              <KeyRound size={14} aria-hidden="true" className="shrink-0 text-muted" />
              <span className="min-w-0 flex-1 truncate font-mono">{secret}</span>
              <button type="button" className="collection-action" aria-label={`Remove ${secret}`} data-tooltip="Remove from the keychain" disabled={busy}
                onClick={() => void change("keychain_remove", { name: secret })}>
                <Trash2 size={14} aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>}
      <form className="mt-4 flex items-center gap-2" onSubmit={(event) => void save(event)}>
        <input className="visual-input min-w-0 flex-1" aria-label="Secret name" placeholder="name" spellCheck={false} autoComplete="off" data-autofocus
          value={name} onChange={(event) => setName(event.target.value)} />
        <input className="visual-input min-w-0 flex-1" type="password" aria-label="Secret value" placeholder="value" autoComplete="off"
          value={value} onChange={(event) => setValue(event.target.value)} />
        <button type="submit" className="request-button" disabled={busy || !name.trim() || !value} data-tooltip="Add it, or replace the value of a secret with this name">Save</button>
      </form>
      {error && <p role="alert" className="mt-3">{error}</p>}
    </div>
  );
}
