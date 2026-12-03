import { useEffect } from "react";
import { useService, useSignal } from "@artisansdk/architect/react";
import { useWorkbench } from "@artisansdk/workbench/react";
import { KeyRound, TriangleAlert } from "lucide-react";
import { Select } from "../../components/ui/select";
import { Environments } from "./Environments";

const NONE = "none";

/** Chooses the environment every request in this collection runs with. Hidden when the collection has none. */
export function EnvironmentPicker() {
  const environments = useService(Environments);
  const { list, selected, dropped, error } = useSignal(environments.state);
  const workbench = useWorkbench();
  useEffect(() => {
    if (!dropped && !error) return;
    if (dropped) workbench.toast(`The “${dropped}” environment is gone, so requests now run without one.`, { variant: "negative" });
    if (error) workbench.toast(error, { variant: "negative" });
    environments.acknowledge();
  }, [dropped, error, environments, workbench]);
  if (!list.length) return null;
  const chosen = list.find((environment) => environment.id === selected);
  const warning = chosen?.secretsStatus === "tracked"
    ? `Git doesn't ignore this environment's secrets files: ${chosen.unprotected.map(([path]) => path.split(/[\\/]/).pop()).join(", ")}`
    : chosen?.secretsStatus === "unknown" ? "Hurli can't tell whether git ignores this environment's secrets files" : null;
  return (
    <>
      {warning && <span className="inline-flex text-[var(--destructive)]" tabIndex={0} role="img" aria-label={warning} data-tooltip={warning}>
        <TriangleAlert size={14} aria-hidden="true" />
      </span>}
      <Select aria-label="Environment" className="header-select" value={chosen ? `env:${chosen.id}` : NONE}
        onChange={(value) => environments.select(value === NONE ? null : value.slice("env:".length))}
        options={[{ value: NONE, label: "No environment" }, ...list.map((environment) => ({ value: `env:${environment.id}`, label: environment.label }))]} />
      {chosen && <button type="button" className="collection-action" aria-label="Keychain secrets" data-tooltip="Keychain secrets for this environment" onClick={() => workbench.openModal("keychain")}>
        <KeyRound size={14} aria-hidden="true" />
      </button>}
    </>
  );
}
