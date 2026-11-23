import { Decoration, EditorView, ViewPlugin, type DecorationSet, type ViewUpdate } from "@codemirror/view";
import type { HurlParser } from "./HurlParser";

/** Colours the editor from the tree-sitter grammar. Each mark carries its capture name as data-hl, styled in App.css. */
export function hurlHighlighting(parser: HurlParser) {
  return ViewPlugin.fromClass(class {
    public decorations: DecorationSet = Decoration.none;
    protected run = 0;

    public constructor(protected view: EditorView) {
      this.parse();
    }

    public update(update: ViewUpdate): void {
      if (!update.docChanged) return;
      this.decorations = this.decorations.map(update.changes); // keep colours in place until the new parse lands
      this.parse();
    }

    public destroy(): void {
      this.run = -1;
    }

    // ponytail: full reparse per change; feed tree.edit() into an incremental parse if large files feel slow.
    protected parse(): void {
      const run = ++this.run;
      void parser.highlight(this.view.state.doc.toString()).then((spans) => {
        if (run !== this.run || !spans) return;
        this.decorations = Decoration.set(spans.map(({ from, to, name }) => Decoration.mark({ attributes: { "data-hl": name } }).range(from, to)), true);
        this.view.dispatch({});
      });
    }
  }, { decorations: (plugin) => plugin.decorations });
}
