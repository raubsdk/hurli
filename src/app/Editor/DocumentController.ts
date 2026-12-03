import { Signal } from "@artisansdk/architect";
import { EditorState, type Text, type TransactionSpec } from "@codemirror/state";
import { EditorView, placeholder } from "@codemirror/view";
import { openSearchPanel, search } from "@codemirror/search";
import { redo, undo } from "@codemirror/commands";
import { basicSetup } from "codemirror";
import { hurlHighlighting } from "./HurlHighlighting";
import { envSyntax } from "./envLanguage";
import { patch, type Intent } from "./patches";
import type { EntryProjection } from "./projection";
import type { CardView } from "./Visual/cardView";
import { templateCompletion, variablesFor } from "./variables";

export type VisualResult = "applied" | "unchanged" | "refused";
import type { HurlParser } from "./HurlParser";
import { invoke } from "@tauri-apps/api/core";
import { readFile } from "@tauri-apps/plugin-fs";

/** Search sits at the top, nearest the tabs and toolbar, and speaks in Hurli's sentence case. Styling lives in App.css. */
export const searchPanel = [
  search({ top: true }),
  EditorState.phrases.of({
    "Find": "Find",
    "Replace": "Replace",
    "next": "Next",
    "previous": "Previous",
    "all": "Select all",
    "match case": "Match case",
    "regexp": "Regex",
    "by word": "Whole word",
    "replace": "Replace",
    "replace all": "Replace all",
    "close": "Close search",
  }),
];

export class DocumentController {
  public readonly changes = new Signal({ version: 0, dirty: false });
  public readonly persistence = new Signal<{ saving: boolean; error: string | null }>({ saving: false, error: null });
  public moving = false;
  /** The file's source on disk when it was edited outside Hurli; null while it matches the last load or save. */
  public readonly external = new Signal<string | null>(null);
  /** True when the file is gone from disk; the editor keeps its contents. */
  public readonly deleted = new Signal(false);
  public state: EditorState;
  protected original: Text;
  protected savedSource: string;
  protected view: EditorView | null = null;

  /** The chosen environment's variable names, for `{{` completion; Collections sets it. */
  public environmentVariables: () => string[] = () => [];

  /** Each Visual card's tab, expansion and half-typed rows by request index. Kept here, not in the Visual editor, so
   *  they survive switching to Raw and back. */
  public readonly cardViews = new Map<number, CardView>();

  /** The file was read-only when opened. Editing and sending still work; saving is refused by Rust. */
  public readOnly = false;
  /** A new request with no file yet; `path` is only a tab key. Saving creates its file (see `saveAs`). */
  public untitled = false;
  /** Where an untitled request runs, so referenced files resolve: the collection root, or null for a scratch folder. */
  public directory: string | null = null;

  /**
   * "env" for an environment file (see Environments/names.ts): plain key=value editing, never sent.
   */
  public constructor(public path: string, public name: string, source: string, public readonly parser?: HurlParser, public readonly kind: "hurl" | "env" = "hurl") {
    this.state = EditorState.create({
      doc: source,
      extensions: [
        basicSetup,
        searchPanel,
        kind === "env" ? envSyntax : parser ? hurlHighlighting(parser) : [],
        placeholder(kind === "env" ? "name=value" : "GET https://example.com"),
        EditorState.languageData.of(() => [{
          commentTokens: { line: "#" },
          // `{{` offers the environment's names and the captures of the requests above the cursor.
          ...(kind === "hurl" && parser ? { autocomplete: templateCompletion(async (state, pos) => {
            const entries = (await parser.project(state.doc.toString())) ?? [];
            const index = Math.max(0, entries.filter((entry) => entry.range.from <= pos).length - 1);
            return variablesFor(entries, index, this.environmentVariables());
          }) } : {}),
        }]),
        // Uniform CRLF uses CodeMirror's separator. Mixed endings retain literal CR
        // characters so opening or changing a method never rewrites other lines.
        EditorState.lineSeparator.of(source.includes("\r\n") && !/(?<!\r)\n/.test(source) ? "\r\n" : "\n"),
        EditorView.contentAttributes.of({ "aria-label": `${this.name} source`, spellcheck: "false" }),
        EditorView.updateListener.of((update) => {
          this.state = update.state;
          if (update.docChanged) this.changes.update(({ version }) => ({ version: version + 1, dirty: !this.state.doc.eq(this.original) }));
        }),
      ],
    });
    this.original = this.state.doc;
    this.savedSource = source;
  }

  /** A range to select and scroll to when the raw editor mounts (Visual's "Edit in Raw"). */
  protected pendingReveal: { from: number; to: number } | null = null;
  /** Visual edits run one at a time, each against a projection of the text it applies to. */
  protected visualQueue: Promise<unknown> = Promise.resolve();

  public mount(parent: HTMLElement): () => void {
    const view = new EditorView({ state: this.state, parent });
    this.view = view;
    if (this.pendingReveal) {
      const { from, to } = this.pendingReveal;
      this.pendingReveal = null;
      view.dispatch({ selection: { anchor: from, head: to }, scrollIntoView: true });
      view.focus();
    }
    return () => {
      this.state = view.state;
      view.destroy();
      if (this.view === view) this.view = null;
    };
  }

  /** Focuses the editor and opens its search panel. False when the editor isn't on screen. */
  public find(): boolean {
    if (!this.view) return false;
    this.view.focus();
    return openSearchPanel(this.view);
  }

  public edit(spec: TransactionSpec): void {
    if (this.view) {
      this.view.dispatch(spec);
    } else {
      this.state = this.state.update(spec).state;
      this.changes.update(({ version }) => ({ version: version + 1, dirty: !this.state.doc.eq(this.original) }));
    }
  }

  /** Undo or redo the last change through CodeMirror's history, also when the raw editor isn't shown (Visual). */
  public history(direction: "undo" | "redo"): boolean {
    const target = this.view ?? { state: this.state, dispatch: (transaction: TransactionSpec) => this.edit(transaction) };
    return (direction === "undo" ? undo : redo)(target as EditorView);
  }

  /** Selects `from`–`to` in the raw editor now, or when it next mounts. */
  public reveal(from: number, to: number): void {
    const end = this.state.doc.length;
    const range = { from: Math.min(from, end), to: Math.min(to, end) };
    if (!this.view) {
      this.pendingReveal = range;
      return;
    }
    this.view.dispatch({ selection: { anchor: range.from, head: range.to }, scrollIntoView: true });
    this.view.focus();
  }

  /**
   * Applies a visual edit as one undoable source change. The target is looked up in a projection of the current text,
   * and if the text changes while that projection is being made, it is made again; a second change in between refuses
   * the edit. Stale offsets are never applied. Resolves whether the source changed.
   */
  /**
   * "refused" when the edit would turn a readable request into a syntax error (a half-typed capture query, say):
   * nothing is written, and the field keeps the text, marked, until it reads again.
   */
  public applyVisual(intent: Intent): Promise<VisualResult> {
    const run = async (): Promise<VisualResult> => {
      if (!this.parser || this.kind !== "hurl") return "unchanged";
      for (let attempt = 0; attempt < 2; attempt++) {
        const version = this.changes.get().version;
        const source = this.state.doc.toString();
        const entries = await this.parser.project(source);
        if (!entries) return "unchanged";
        if (version !== this.changes.get().version) continue; // edited meanwhile: project again
        const change = patch(entries, source, this.state.lineBreak, intent);
        if (!change) return "unchanged";
        const after = await this.parser.project(this.state.update({ changes: change }).state.doc.toString());
        if (version !== this.changes.get().version) continue;
        const readOnly = (list: EntryProjection[]) => list.filter((entry) => !entry.editable).length;
        const count = entries.length + (intent.kind === "addEntry" ? 1 : intent.kind === "removeEntry" ? -1 : 0);
        if (!after || after.length !== count || readOnly(after) > readOnly(entries)) return "refused";
        this.edit({ changes: change, userEvent: "input.visual" });
        return "applied";
      }
      return "unchanged";
    };
    const result = this.visualQueue.then(run, run);
    this.visualQueue = result;
    return result;
  }

  public snapshot(): string {
    return this.state.sliceDoc();
  }

  public async checkDisk(): Promise<void> {
    if (this.untitled || this.moving || this.persistence.get().saving) return;
    let bytes: Uint8Array;
    try {
      bytes = await readFile(this.path);
    } catch {
      // ponytail: any read failure counts as deleted; check exists() if permission errors start showing up here.
      this.deleted.set(true);
      this.external.set(null);
      return;
    }
    this.deleted.set(false);
    try {
      const source = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
      this.external.set(source === this.savedSource ? null : source);
    } catch {
      // Rewritten as non-UTF-8 outside Hurli: nothing the editor can reload.
    }
  }

  /** Replaces the editor's contents with the version on disk, as one undoable edit. */
  public reload(): void {
    const source = this.external.get();
    if (source === null) return;
    this.edit({ changes: { from: 0, to: this.state.doc.length, insert: source } });
    this.original = this.state.doc;
    this.savedSource = source;
    this.external.set(null);
    this.changes.update((value) => ({ ...value, dirty: false }));
    this.persistence.update((value) => ({ ...value, error: null }));
  }

  /** First save of an untitled request into a new, empty file (from create_document). The tab becomes that file. */
  public async saveAs(path: string, name: string): Promise<boolean> {
    if (this.persistence.get().saving) return false;
    const saved = this.state;
    const source = saved.sliceDoc();
    this.persistence.set({ saving: true, error: null });
    try {
      await invoke("save_document", { path, source, expectedSource: "" });
      this.path = path;
      this.name = name;
      this.untitled = false;
      this.directory = null;
      this.savedSource = source;
      this.original = saved.doc;
      this.changes.update((value) => ({ ...value, dirty: !this.state.doc.eq(this.original) }));
      return true;
    } catch (error) {
      this.persistence.set({ saving: true, error: error instanceof Error ? error.message : String(error) });
      return false;
    } finally {
      this.persistence.update((value) => ({ ...value, saving: false }));
    }
  }

  /**
   * Saves only if the disk still holds the last loaded or saved text, unless `overwrite` is the user's explicit choice.
   * Resolves "conflict" when the disk changed; the buffer is kept either way.
   */
  public async save(overwrite = false): Promise<"saved" | "skipped" | "conflict" | "failed"> {
    if (this.moving || this.persistence.get().saving || !this.changes.get().dirty) return "skipped";
    const saved = this.state;
    const source = saved.sliceDoc();
    this.persistence.set({ saving: true, error: null });
    try {
      await invoke("save_document", { path: this.path, source, expectedSource: overwrite ? null : this.savedSource });
      this.savedSource = source;
      this.original = saved.doc;
      this.external.set(null);
      this.changes.update((value) => ({ ...value, dirty: !this.state.doc.eq(this.original) }));
      return "saved";
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const conflict = message.startsWith("CONFLICT: ");
      this.persistence.set({ saving: true, error: conflict ? message.slice(10) : message });
      return conflict ? "conflict" : "failed";
    } finally {
      this.persistence.update((value) => ({ ...value, saving: false }));
    }
  }
}
