import { useContext, useEffect, useRef, useState } from "react";
import { EditorState, Prec } from "@codemirror/state";
import { Decoration, EditorView, MatchDecorator, ViewPlugin, keymap, placeholder, type DecorationSet, type ViewUpdate } from "@codemirror/view";
import { syntaxHighlighting } from "@codemirror/language";
import { indentWithTab } from "@codemirror/commands";
import { json } from "@codemirror/lang-json";
import { basicSetup } from "codemirror";
import { classHighlighter } from "@lezer/highlight";
import { Select } from "../../../components/ui/select";
import { Button } from "../../../components/ui/button";
import { prettifyBody } from "../bodyFormatting";
import { searchPanel, type DocumentController } from "../DocumentController";
import { unfinishedTemplate } from "../patches";
import { templateCompletion } from "../variables";
import { VariablesContext } from "./VariableInput";
import { RowsEditor } from "./RowsEditor";
import { useKept, type CardView } from "./cardView";
import type { EntryProjection } from "../projection";

type BodyType = "none" | "json" | "graphql" | "text" | "form" | "multipart";

/** Raw JSON as Hurl reads it: templates may stand in for values, so they're swapped for a number before parsing. */
function isJson(text: string): boolean {
  try {
    JSON.parse(text.replace(/\{\{[^}]*\}\}/g, "0"));
    return true;
  } catch {
    return false;
  }
}

/** A GraphQL body's `variables { … }` block (Hurl's, after the query) must be JSON, or the file doesn't parse. */
const unfinishedVariables = (text: string) => {
  const variables = /^variables\s*(\{[\s\S]*)$/m.exec(text)?.[1];
  return variables !== undefined && !isJson(variables);
};

/** The fence word each text body type writes. */
const FENCE: Partial<Record<BodyType, string>> = { json: "json", graphql: "graphql", text: "" };

/**
 * A request's body. New bodies are fenced (```json or ```), so every keystroke is safe to write: fenced text never
 * breaks the grammar. An existing raw JSON body is written only while it parses (otherwise the text waits, marked
 * unfinished), so a half-typed object can't turn the request into a syntax error. Other kinds show read-only.
 */
export function BodyEditor({ document, entry, onEditInRaw, view }: { document: DocumentController; entry: EntryProjection; onEditInRaw: () => void; view?: CardView }) {
  const body = entry.body;
  const disabled = !entry.editable || !!entry.draft;
  // At most one kind of body is offered at a time: a text body, a [Form], or a [Multipart] section.
  const section: BodyType | null = entry.formSection ? "form" : entry.multipartSection ? "multipart" : null;
  const form = !!section;
  const shown: BodyType = section ?? (!body ? "none" : body.kind === "json" || body.lang === "json" ? "json" : body.lang === "graphql" ? "graphql" : "text");
  // With no body, the chosen type waits locally until something is typed (or a form field is added).
  const [chosen, setChosen] = useKept<BodyType>(view, "body type", "none");
  const type = body || form ? shown : chosen;
  const value = body?.content.text ?? "";
  const [unfinished, setUnfinished] = useState<string | null>(null);
  const editorRef = useRef<EditorView | null>(null);
  const [formatting, setFormatting] = useState(false);
  const [formatError, setFormatError] = useState<string | null>(null);

  if (body?.kind === "other") {
    return (
      <div className="flex flex-col gap-2">
        <pre className="visual-body visual-body-readonly">{body.content.text}</pre>
        <p className="text-xs text-muted">This kind of body is edited in Raw. <button type="button" className="underline" onClick={onEditInRaw}>Edit in Raw</button></p>
      </div>
    );
  }
  const write = (next: string) => {
    setFormatError(null);
    if (unfinishedTemplate(next)) return setUnfinished("Unfinished {{template}}, not saved yet");
    if (body?.kind === "json" && !isJson(next)) return setUnfinished("Unfinished JSON, not saved yet");
    if (type === "graphql" && unfinishedVariables(next)) return setUnfinished("Unfinished GraphQL variables, not saved yet");
    setUnfinished(null);
    void document.applyVisual({ kind: "body", entry: entry.index, value: next, lang: FENCE[type] ?? "" });
  };
  const prettify = async () => {
    const editor = editorRef.current;
    if (!editor || disabled || (type !== "json" && type !== "graphql" && type !== "text")) return;
    const original = editor.state.doc;
    setFormatting(true);
    setFormatError(null);
    try {
      const next = await prettifyBody(original.toString(), type);
      if (editorRef.current !== editor || editor.state.doc !== original) return;
      if (next !== original.toString()) editor.dispatch({ changes: { from: 0, to: original.length, insert: next }, userEvent: "input.format" });
    } catch {
      if (editorRef.current === editor && editor.state.doc === original) setFormatError(`Could not prettify ${type === "graphql" ? "GraphQL" : "JSON"}. Check the body syntax.`);
    } finally {
      setFormatting(false);
    }
  };
  // A form and a text body don't mix: with one present, switching to the other goes through None.
  const options = [
    { value: "none", label: "None" },
    ...(form ? [] : [{ value: "json", label: "JSON" }, { value: "graphql", label: "GraphQL" }, { value: "text", label: body?.kind === "fenced" && body.lang && body.lang !== "json" && body.lang !== "graphql" ? `Text (${body.lang})` : "Text" }]),
    ...(body || section === "multipart" ? [] : [{ value: "form", label: "Form" }]),
    ...(body || section === "form" ? [] : [{ value: "multipart", label: "Multipart" }]),
  ];
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center gap-2">
        <Select aria-label={`Request ${entry.index + 1} body type`} value={type} isDisabled={disabled} options={options as { value: BodyType; label: string }[]}
          onChange={(next) => {
            setFormatError(null);
            if (next === section) return;
            if (body || form) void document.applyVisual({ kind: "bodyType", entry: entry.index, type: next as "none" | "json" | "graphql" | "text" });
            else setChosen(next);
          }} />
        {(type === "json" || type === "graphql" || type === "text") && <Button style={{ width: "fit-content", flexShrink: 0 }} aria-label={`Prettify request ${entry.index + 1} body`} isDisabled={disabled || formatting} onPress={() => void prettify()}>{formatting ? "Prettifying…" : "Prettify"}</Button>}
        {unfinished && <span role="status" className="text-xs text-muted">{unfinished}</span>}
      </div>
      {formatError && <p role="alert" className="text-xs text-muted">{formatError}</p>}
      {type === "form" && <RowsEditor view={view} document={document} entry={entry} list="form" />}
      {type === "multipart" && <RowsEditor view={view} document={document} entry={entry} list="multipart" />}
      {(type === "json" || type === "graphql" || type === "text") && (
        <CodeField key={`${type}-${disabled}`} editorRef={editorRef} label={`Request ${entry.index + 1} body`} value={value} json={type === "json"} disabled={disabled}
          placeholder={type === "json" ? '{\n  "name": "{{name}}"\n}' : type === "graphql" ? 'query {\n  user(id: "{{id}}") { name }\n}' : "Request body"} onChange={write} onSynced={() => setUnfinished(null)}
          onHistory={(direction) => document.history(direction)} />
      )}
    </div>
  );
}

/** {{templates}} in a body, coloured as the raw editor colours Hurl variables. */
const templates = new MatchDecorator({ regexp: /\{\{[^}]*\}\}/g, decoration: Decoration.mark({ attributes: { "data-hl": "variable" } }) });
const templateHighlighting = ViewPlugin.fromClass(class {
  decorations: DecorationSet;
  constructor(view: EditorView) { this.decorations = templates.createDeco(view); }
  update(update: ViewUpdate) { this.decorations = templates.updateDeco(update, this.decorations); }
}, { decorations: (plugin) => plugin.decorations });

/**
 * CodeMirror body field, set up like the raw editor (basicSetup, same palette, same wrap setting). Cmd/Ctrl+Z skips the field's own history and undoes the document, as everywhere in Visual, and the new value comes back here as a minimal change so the cursor stays put.
 */
function CodeField({ editorRef, label, value, json: isJsonBody, disabled, placeholder: hint, onChange, onSynced, onHistory }: {
  editorRef: { current: EditorView | null };
  label: string; value: string; json: boolean; disabled: boolean; placeholder: string; onChange: (text: string) => void; onSynced: () => void; onHistory: (direction: "undo" | "redo") => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const variables = useContext(VariablesContext);
  const handlers = useRef({ onChange, onSynced, onHistory, variables });
  handlers.current = { onChange, onSynced, onHistory, variables };
  const initial = useRef(value);
  const sent = useRef<string[]>([]); // texts written but not yet back as `value`

  useEffect(() => {
    const editor = new EditorView({
      parent: host.current!,
      state: EditorState.create({
        doc: initial.current,
        extensions: [
          Prec.highest(keymap.of([
            { key: "Mod-z", run: () => { handlers.current.onHistory("undo"); return true; } },
            { key: "Mod-Shift-z", run: () => { handlers.current.onHistory("redo"); return true; } },
            { key: "Mod-y", run: () => { handlers.current.onHistory("redo"); return true; } },
          ])),
          basicSetup,
          searchPanel,
          keymap.of([indentWithTab]),
          isJsonBody ? json() : [],
          syntaxHighlighting(classHighlighter),
          templateHighlighting,
          EditorState.languageData.of(() => [{ autocomplete: templateCompletion(() => handlers.current.variables()) }]),
          placeholder(hint),
          EditorView.editable.of(!disabled),
          EditorView.contentAttributes.of({ "aria-label": label, spellcheck: "false" }),
          EditorView.updateListener.of((update) => {
            if (update.docChanged && update.transactions.some((tr) => tr.isUserEvent("input") || tr.isUserEvent("delete") || tr.isUserEvent("move"))) {
              const text = update.state.doc.toString();
              sent.current.push(text);
              handlers.current.onChange(text);
            }
          }),
        ],
      }),
    });
    view.current = editor;
    editorRef.current = editor;
    return () => { editor.destroy(); view.current = null; editorRef.current = null; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps -- remounted by key when the type or disabled state changes

  // The document changed (undo, Raw, another field): write it in as the smallest edit.
  useEffect(() => {
    const editor = view.current;
    if (!editor) return;
    // Our own keystroke coming back (maybe behind newer ones): nothing to do.
    const own = sent.current.indexOf(value);
    if (own >= 0) { sent.current.splice(0, own + 1); return handlers.current.onSynced(); }
    sent.current = [];
    const current = editor.state.doc.toString();
    if (current !== value) {
      let from = 0;
      while (from < current.length && from < value.length && current[from] === value[from]) from++;
      let end = 0;
      while (end < current.length - from && end < value.length - from && current[current.length - 1 - end] === value[value.length - 1 - end]) end++;
      editor.dispatch({ changes: { from, to: current.length - end, insert: value.slice(from, value.length - end) } });
    }
    handlers.current.onSynced();
  }, [value]);

  return <div ref={host} className="hurl-editor request-editor visual-body" />;
}
