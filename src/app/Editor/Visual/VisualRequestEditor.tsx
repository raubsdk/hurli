import { useEffect, useRef, useState } from "react";
import { useService, useSignal } from "@artisansdk/architect/react";
import { invoke } from "@tauri-apps/api/core";
import { Plus } from "lucide-react";
import type { DocumentController } from "../DocumentController";
import type { EntryProjection } from "../projection";
import { EntryCard } from "./EntryCard";
import { Execution } from "../../Execution/Execution";
import { runsByEntry } from "./runs";
import { VariablesContext } from "./VariableInput";
import { variablesFor } from "../variables";

interface Diagnostic { line: number | null; message: string }


/**
 * The Visual editor: every request in the file as a card, top to bottom like a flow. It reads a projection of the
 * current text after each change and writes through DocumentController.applyVisual; the source stays the only model.
 * hurlfmt validates (never formats) shortly after typing stops, and a stale answer is dropped.
 */
export function VisualRequestEditor({ document, onEditInRaw }: { document: DocumentController; onEditInRaw: (from: number, to: number) => void }) {
  const { version } = useSignal(document.changes);
  const execution = useService(Execution);
  const { active, results } = useSignal(execution.state);
  const record = results[document.path];
  const running = active?.path === document.path;
  const [projection, setProjection] = useState<{ version: number; entries: EntryProjection[] | null } | null>(null);
  const [diagnostic, setDiagnostic] = useState<{ version: number; value: Diagnostic | null } | null>(null);
  /** The entry count before Add request, so the card that appears after it takes focus. */
  const [added, setAdded] = useState<number | null>(null);
  const addRequest = () => {
    const before = projection?.entries?.length ?? 0;
    void document.applyVisual({ kind: "addEntry", method: "GET", url: "https://example.com" }).then((result) => { if (result === "applied") setAdded(before); });
  };
  // A file with no requests shows one empty form. Nothing is written until a URL is typed: the first keystroke creates
  // the request (with the chosen method), later ones edit it. applyVisual runs edits in order, so they queue behind it.
  const [draftMethod, setDraftMethod] = useState("GET");
  const creating = useRef(false);
  const draftUrl = (url: string) => {
    if (!url.trim()) return;
    if (creating.current) return void document.applyVisual({ kind: "url", entry: 0, value: url });
    creating.current = true;
    void document.applyVisual({ kind: "addEntry", method: draftMethod, url });
  };
  const addButton = (
    <button type="button" className="add-request" onClick={addRequest}>
      <Plus size={14} aria-hidden="true" /> Add request
    </button>
  );

  useEffect(() => {
    let live = true;
    void document.parser?.project(document.state.doc.toString()).then((entries) => { if (live) setProjection({ version, entries }); });
    return () => { live = false; };
  }, [document, version]);

  useEffect(() => {
    let live = true;
    const timer = setTimeout(() => {
      void invoke<Diagnostic | null>("check_hurl", { source: document.state.doc.toString() })
        .then((value) => { if (live && document.changes.get().version === version) setDiagnostic({ version, value }); }, () => {});
    }, 400);
    return () => { live = false; clearTimeout(timer); };
  }, [document, version]);

  if (!projection) return <div className="visual-editor" />;
  if (!projection.entries) return <p className="visual-editor text-sm text-muted">This file is too large for the visual editor. Use Raw.</p>;
  if (projection.entries.length) creating.current = false; // the next empty state starts a fresh draft
  const draft: EntryProjection = {
    index: 0, range: { from: 0, to: 0 }, method: { from: 0, to: 0, text: draftMethod }, url: { from: 0, to: 0, text: "" },
    headers: [], params: [], paramsSection: null, form: [], formSection: null, multipart: [], multipartSection: null, headerInsert: 0, body: null, bodyInsert: 0, captures: [], capturesSection: null, response: null, captureInsert: 0, basicAuth: null, options: null, asserts: [], assertsSection: null, assertInsert: 0, status: null, urlParams: [], queryStart: null, editable: true, draft: true,
  };
  const entries = projection.entries.length ? projection.entries : [draft];

  // hurlfmt reports a 1-based line; the card whose source contains it shows the message.
  const problem = diagnostic?.version === version && diagnostic.value ? diagnostic.value : null;
  const problemAt = problem?.line && problem.line <= document.state.doc.lines ? document.state.doc.line(problem.line).from : null;
  const owner = problemAt === null ? -1 : projection.entries.findIndex((entry) => problemAt >= entry.range.from && problemAt < entry.range.to);
  const runs = record?.result && !running ? runsByEntry(record.result, record.version !== version) : null;
  return (
    // Cmd/Ctrl+Z and Shift+Cmd/Ctrl+Z reach the document's history here too; inside a field they stay the field's own.
    <div className="visual-editor" onKeyDown={(event) => {
      if (event.key.toLowerCase() !== "z" || !(event.metaKey || event.ctrlKey) || event.altKey) return;
      if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement) return;
      if (document.history(event.shiftKey ? "redo" : "undo")) event.preventDefault();
    }}>
      {problem && owner < 0 && <p role="alert" className="entry-card-problem whitespace-pre-wrap">{problem.message}</p>}
      {entries.map((entry) => (
        <VariablesContext.Provider key={entry.index} value={() => variablesFor(projection.entries ?? [], entry.index, document.environmentVariables())}>
          <EntryCard document={document} entry={entry} run={runs ? runs.get(entry.index) ?? "not-run" : null} running={!!active}
            inRun={running && (active!.toEntry === null || entry.index < active!.toEntry)}
            onRunToHere={() => void execution.send(document, entry.index + 1)} onShowResponse={() => execution.showEntry(document.path, entry.index + 1)} problem={owner === entry.index ? problem!.message.split("\n")[0].replace(/^error:\s*/, "") : null} onEditInRaw={onEditInRaw} isNew={added === entry.index}
            onDraftMethod={setDraftMethod} onDraftUrl={draftUrl} />
        </VariablesContext.Provider>
      ))}
      {!entries[0].draft && addButton}
    </div>
  );
}
