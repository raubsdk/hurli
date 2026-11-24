import { useEffect, useRef } from "react";
import { Compartment, EditorState } from "@codemirror/state";
import { EditorView, highlightActiveLine, keymap, lineNumbers } from "@codemirror/view";
import { highlightSelectionMatches, searchKeymap } from "@codemirror/search";
import { searchPanel } from "../Editor/DocumentController";

/**
 * Read-only CodeMirror view of a response body. It draws only the visible lines, so multi-megabyte bodies stay
 * responsive, and brings the editor's find panel (Cmd/Ctrl+F while focused). `text` only grows for one viewer:
 * give the component a new `key` to replace it.
 */
export function BodyViewer({ text, wrap, viewRef }: { text: string; wrap: boolean; viewRef?: { current: EditorView | null } }) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const shown = useRef(0); // text length already appended; CodeMirror's own length counts CRLF as one
  const wrapping = useRef(new Compartment());

  useEffect(() => {
    const editor = new EditorView({
      parent: host.current!,
      state: EditorState.create({
        extensions: [
          lineNumbers(),
          highlightActiveLine(),
          highlightSelectionMatches(),
          searchPanel,
          keymap.of(searchKeymap),
          EditorState.readOnly.of(true),
          wrapping.current.of([]),
          EditorView.contentAttributes.of({ "aria-label": "Response body", "aria-readonly": "true" }),
        ],
      }),
    });
    view.current = editor;
    if (viewRef) viewRef.current = editor;
    shown.current = 0;
    return () => {
      editor.destroy();
      view.current = null;
      if (viewRef?.current === editor) viewRef.current = null;
    };
  }, [viewRef]);

  useEffect(() => {
    const editor = view.current;
    if (!editor || text.length <= shown.current) return;
    // ponytail: a CRLF split across two chunks shows one extra blank line here; Copy and Save use the exact bytes.
    editor.dispatch({ changes: { from: editor.state.doc.length, insert: text.slice(shown.current) } });
    shown.current = text.length;
  }, [text]);

  useEffect(() => {
    view.current?.dispatch({ effects: wrapping.current.reconfigure(wrap ? EditorView.lineWrapping : []) });
  }, [wrap]);

  return <div ref={host} className="hurl-editor response-viewer" />;
}
