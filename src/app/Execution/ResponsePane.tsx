import { useEffect, useMemo, useState } from "react";
import { Maximize2, Minimize2 } from "lucide-react";
import { useService, useSignal } from "@artisansdk/architect/react";
import { DocumentController } from "../Editor/DocumentController";
import { Execution } from "./Execution";
import { Select } from "../../components/ui/select";
import { ResponseRenderer, type BodyFormat } from "./renderers";

export function ResponsePane({ document }: { document: DocumentController }) {
  const execution = useService(Execution);
  const { active, results } = useSignal(execution.state);
  const { version } = useSignal(document.changes);
  const record = results[document.path];
  const [selected, setSelected] = useState(0);
  const [view, setView] = useState("body");
  const [format, setFormat] = useState<BodyFormat>("rendered");
  const [expanded, setExpanded] = useState(false);
  useEffect(() => {
    if (!expanded) return;
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") setExpanded(false); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [expanded]);
  const running = active?.path === document.path;
  const calls = record?.result?.entries.flatMap((entry) => entry.calls.map((call, index) => ({ ...call, entry, index }))) ?? [];
  const call = calls[Math.min(selected, calls.length - 1)];
  const response = call?.response;
  const preview = response?.preview ?? null;
  const renderer = ResponseRenderer.for(preview === null ? undefined : [...(response?.headers ?? [])].reverse().find((header) => header.name.toLowerCase() === "content-type")?.value);
  const formats = preview === null ? [] : renderer.formats;
  // The choice carries across responses when it applies; otherwise fall back to the renderer's first option.
  const shown = formats.some((option) => option.value === format) ? format : formats[0]?.value ?? "raw";
  const body = useMemo(() => {
    if (preview === null || shown === "rendered") return preview;
    return shown === "pretty" ? renderer.pretty(preview) ?? renderer.raw(preview) : renderer.raw(preview);
  }, [preview, renderer, shown]);

  return (
    <section className="response-pane" aria-label="Response" aria-busy={running} data-expanded={expanded || undefined}>
      <header className="response-toolbar">
        <h2 className="font-medium">Response</h2>
        {response && <span className="font-mono text-xs">{response.status} · {call.entry.time} ms · {response.size.toLocaleString()} B</span>}
        {running && <span role="status" className="text-xs text-muted">Sending…</span>}
        {record?.result && <span className="text-xs text-muted" role="status">{record.result.success ? "Completed" : "Failed"}</span>}
        {record && !running && record.version !== version && <span className="text-xs text-muted">Source changed since this run</span>}
        {calls.length > 1 && (
          <select aria-label="Response entry" data-tooltip="Response entry" value={Math.min(selected, calls.length - 1)} onChange={(event) => setSelected(Number(event.target.value))}>
            {calls.map((item, index) => <option key={index} value={index}>Entry {item.entry.index}, call {item.index + 1} · {item.response.status}</option>)}
          </select>
        )}
        {view === "body" && formats.length > 0 && <Select aria-label="Body formatting" value={shown} onChange={setFormat} options={formats} />}
        {response && <Select className="ml-auto" aria-label="Response view" value={view} onChange={setView} options={[
          { value: "body", label: "Body" }, { value: "headers", label: "Headers" }, { value: "tests", label: "Tests" },
        ]} />}
        <button type="button" className={`collection-action ${response ? "" : "ml-auto"}`} aria-pressed={expanded} aria-label={expanded ? "Restore response panel" : "Expand response panel"} data-tooltip={expanded ? "Restore (Esc)" : "Expand"} onClick={() => setExpanded(!expanded)}>
          {expanded ? <Minimize2 size={14} aria-hidden="true" /> : <Maximize2 size={14} aria-hidden="true" />}
        </button>
      </header>
      <div className="response-content">
        {record?.error && <p role="alert" className="px-4 py-3 text-sm">{record.error}</p>}
        {record?.result?.diagnostics && <details className="response-diagnostics" open={!record.result.success}>
          <summary>Run details{record.result.exitCode !== null && ` · exit ${record.result.exitCode}`}</summary>
          <pre>{record.result.diagnostics}</pre>
        </details>}
        {response ? <>
          {view === "body" && (response.binary
            ? <p className="px-4 py-3 text-sm text-muted">Binary response · {response.size.toLocaleString()} bytes. Preview unavailable.</p>
            : shown === "rendered" && preview !== null && renderer.render
              ? renderer.render(preview)
              : <pre className="response-body">{body || (response.size === 0 ? "Empty response body" : "Preview unavailable")}</pre>)}
          {view === "body" && response.truncated && <p className="px-4 py-2 text-xs text-muted">Preview clipped. This sprint shows up to 256 KB per response and 1 MB per run.</p>}
          {view === "headers" && <table className="response-headers"><thead><tr><th scope="col">Name</th><th scope="col">Value</th></tr></thead><tbody>
            {response.headers.map((header, index) => <tr key={index}><th scope="row">{header.name}</th><td>{header.value}</td></tr>)}
          </tbody></table>}
          {view === "tests" && (call.entry.asserts.length ? <ul className="px-4 py-3 text-sm">
            {call.entry.asserts.map((assertion, index) => <li key={index} className="mb-2 whitespace-pre-wrap">{assertion.success ? "Passed" : "Failed"} · line {assertion.line}{assertion.message && ` — ${assertion.message}`}</li>)}
          </ul> : <p className="px-4 py-3 text-sm text-muted">No assertions reported for this entry.</p>)}
        </> : !record?.error && !record?.result?.diagnostics && <p className="px-4 py-6 text-sm text-muted">{running ? "Waiting for Hurl…" : record?.result ? "No HTTP response was returned." : "Send the file to see its response here."}</p>}
      </div>
    </section>
  );
}
