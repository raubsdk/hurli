import { Decoration, EditorView, ViewPlugin, type DecorationSet, type ViewUpdate } from "@codemirror/view";
import type { HurlParser } from "./HurlParser";

/**
 * Colours the editor from the tree-sitter grammar. Each mark carries its capture name as data-hl, styled in App.css.
 * Only CodeMirror's viewport (the visible lines plus a margin) is coloured, again when it scrolls; the parse itself is
 * incremental (HurlParser.treeFor), so a keystroke costs about what changed plus the visible captures.
 */
export function hurlHighlighting(parser: HurlParser) {
  return ViewPlugin.fromClass(class {
    public decorations: DecorationSet = Decoration.none;
    protected run = 0;

    public constructor(protected view: EditorView) {
      this.parse();
    }

    public update(update: ViewUpdate): void {
      if (!update.docChanged && !update.viewportChanged) return;
      if (update.docChanged) this.decorations = this.decorations.map(update.changes); // keep colours in place until the new parse lands
      this.parse();
    }

    public destroy(): void {
      this.run = -1;
    }

    protected parse(): void {
      const run = ++this.run;
      void parser.highlight(this.view.state.doc.toString(), this.view.viewport).then((spans) => {
        if (run !== this.run || !spans) return;
        this.decorations = Decoration.set(spans.map(({ from, to, name }) => Decoration.mark({ attributes: { "data-hl": name } }).range(from, to)), true);
        this.view.dispatch({});
      });
    }
  }, { decorations: (plugin) => plugin.decorations });
}
