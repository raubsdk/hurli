import type { CompletionSource } from "@codemirror/autocomplete";
import type { EditorState } from "@codemirror/state";
import type { EntryProjection } from "./projection";

/** A name `{{…}}` can use, with where it comes from ("environment", "capture · request 1", "function"). */
export interface Variable {
  name: string;
  detail: string;
}

/** Hurl's built-in generators. */
const functions = ["newDate", "newUuid"];

/**
 * The names request `index` can use: the chosen environment's, the captures of the requests before it (a later
 * capture of the same name wins, as when Hurl runs), and Hurl's functions.
 */
export function variablesFor(entries: EntryProjection[], index: number, environment: string[]): Variable[] {
  const found = new Map<string, Variable>();
  for (const name of environment) found.set(name, { name, detail: "environment" });
  for (const entry of entries.slice(0, index)) {
    for (const row of entry.captures) if (row.enabled) found.set(row.key.text, { name: row.key.text, detail: `capture · request ${entry.index + 1}` });
  }
  for (const name of functions) if (!found.has(name)) found.set(name, { name, detail: "function" });
  return [...found.values()];
}

/** An open template right before the caret; group 1 is the name typed so far. */
export const openTemplate = /\{\{\s*([\w-]*)$/;

/** Inserts `name` for the typed part, closing the template unless `}}` already follows (closeBrackets adds them). */
export function completeTemplate(text: string, from: number, to: number, name: string): { text: string; caret: number } {
  const closed = text.startsWith("}}", to);
  return { text: text.slice(0, from) + name + (closed ? "" : "}}") + text.slice(to), caret: from + name.length + 2 };
}

/** CodeMirror completion after `{{`, for the raw editor and Visual bodies. */
export function templateCompletion(variables: (state: EditorState, pos: number) => Variable[] | Promise<Variable[]>): CompletionSource {
  return async (context) => {
    const before = context.matchBefore(/\{\{\s*[\w-]*/);
    if (!before) return null;
    const typed = openTemplate.exec(before.text)?.[1] ?? "";
    const list = await variables(context.state, context.pos);
    if (context.aborted || !list.length) return null;
    return {
      from: context.pos - typed.length,
      validFor: /^[\w-]*$/,
      options: list.map(({ name, detail }) => ({
        label: name,
        detail,
        type: detail === "function" ? "function" : "variable",
        apply: (view, _completion, from, to) => {
          const closed = view.state.sliceDoc(to, to + 2) === "}}";
          view.dispatch({ changes: { from, to, insert: closed ? name : `${name}}}` }, selection: { anchor: from + name.length + 2 } });
        },
      })),
    };
  };
}
