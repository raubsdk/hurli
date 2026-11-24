import { Signal } from "@artisansdk/architect";
import { EditorState, type Text, type TransactionSpec } from "@codemirror/state";
import { EditorView, placeholder } from "@codemirror/view";
import { openSearchPanel, search } from "@codemirror/search";
import { basicSetup } from "codemirror";
import { hurlHighlighting } from "./HurlHighlighting";
import { envSyntax } from "./envLanguage";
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

  /** The file was read-only when opened. Editing and sending still work; saving is refused by Rust. */
  public readOnly = false;
  /** A new request with no file yet; `path` is only a tab key. Saving creates its file (see `saveAs`). */
  public untitled = false;
  /** Where an untitled request runs, so referenced files resolve: the collection root, or null for a scratch folder. */
  public directory: string | null = null;

  /**
   * "env" for an environment file (see Environments/names.ts): plain key=value editing, never sent.
   */
  public constructor(public path: string, public name: string, source: string, parser?: HurlParser, public readonly kind: "hurl" | "env" = "hurl") {
    this.state = EditorState.create({
      doc: source,
      extensions: [
        basicSetup,
        searchPanel,
        kind === "env" ? envSyntax : parser ? hurlHighlighting(parser) : [],
        placeholder(kind === "env" ? "name=value" : "GET https://example.com"),
        EditorState.languageData.of(() => [{ commentTokens: { line: "#" } }]),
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

  public mount(parent: HTMLElement): () => void {
    const view = new EditorView({ state: this.state, parent });
    this.view = view;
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
