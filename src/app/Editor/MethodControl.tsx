import { useEffect, useState } from "react";
import { useService, useSignal } from "@artisansdk/architect/react";
import { DocumentController } from "./DocumentController";
import { HurlParser, type MethodProjection } from "./HurlParser";

const methods = ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"];

export function MethodControl({ document }: { document: DocumentController }) {
  const parser = useService(HurlParser);
  const { version } = useSignal(document.changes);
  const [projection, setProjection] = useState<{ version: number; value: MethodProjection } | null>(null);
  const [hint, setHint] = useState("Reading request…");
  useEffect(() => {
    let active = true;
    setProjection(null);
    setHint("Reading request…");
    const timer = window.setTimeout(() => {
      void parser.projectMethod(document.state.doc.toString()).then((value) => {
        if (!active) return;
        setProjection(value ? { version, value } : null);
        setHint(value ? "" : "Edit this request in the source below.");
      }).catch(() => { if (active) setHint("Method control unavailable. You can still edit and send the source."); });
    }, 150);
    return () => { active = false; window.clearTimeout(timer); };
  }, [document, parser, version]);

  const current = projection?.version === version ? projection.value : null;
  return (
    <div className="method-control">
      <select
        aria-label="Request method"
        data-tooltip="Request method"
        value={current?.method ?? ""}
        disabled={!current}
        onChange={(event) => {
          if (!current || projection?.version !== document.changes.get().version) return;
          if (document.state.sliceDoc(current.from, current.to) !== current.method) return;
          document.edit({ changes: { from: current.from, to: current.to, insert: event.target.value }, userEvent: "input.method" });
        }}
      >
        {!current && <option value="">Method</option>}
        {current && !methods.includes(current.method) && <option>{current.method}</option>}
        {methods.map((method) => <option key={method}>{method}</option>)}
      </select>
      <span className="min-w-0 truncate text-xs text-muted" data-tooltip={current?.url}>{current?.url ?? hint}</span>
    </div>
  );
}
