import { Signal } from "@artisansdk/architect";
import { EditorState, type Text, type TransactionSpec } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { basicSetup } from "codemirror";
import { hurlHighlighting } from "./HurlHighlighting";
import type { HurlParser } from "./HurlParser";
import { invoke } from "@tauri-apps/api/core";
import { readFile } from "@tauri-apps/plugin-fs";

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

  public constructor(public path: string, public name: string, source: string, parser?: HurlParser) {
    this.state = EditorState.create({
      doc: source,
      extensions: [
        basicSetup,
        parser ? hurlHighlighting(parser) : [],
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
    if (this.moving || this.persistence.get().saving) return;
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
  }

  public async save(): Promise<void> {
    if (this.moving || this.persistence.get().saving || !this.changes.get().dirty) return;
    const saved = this.state;
    const source = saved.sliceDoc();
    this.persistence.set({ saving: true, error: null });
    try {
      await invoke("save_document", { path: this.path, source, expectedSource: this.savedSource });
      this.savedSource = source;
      this.original = saved.doc;
      this.changes.update((value) => ({ ...value, dirty: !this.state.doc.eq(this.original) }));
    } catch (error) {
      this.persistence.set({ saving: true, error: error instanceof Error ? error.message : String(error) });
    } finally {
      this.persistence.update((value) => ({ ...value, saving: false }));
    }
  }
}
