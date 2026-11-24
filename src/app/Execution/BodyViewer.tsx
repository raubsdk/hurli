import { useEffect, useRef, useState } from "react";
import { Menu, MenuItem, Popover } from "react-aria-components";
import { useWorkbench } from "@artisansdk/workbench/react";
import { Copy } from "lucide-react";
import { Compartment, EditorState, type Extension } from "@codemirror/state";
import { ensureSyntaxTree, language as languageFacet, syntaxHighlighting } from "@codemirror/language";
import { classHighlighter } from "@lezer/highlight";
import { EditorView, highlightActiveLine, keymap, lineNumbers } from "@codemirror/view";
import { highlightSelectionMatches, searchKeymap } from "@codemirror/search";
import { searchPanel } from "../Editor/DocumentController";
import { jsonAssert, jsonPath, xpath, xpathAssert } from "./nodePath";

/** What the context menu offers at one spot: paths to the node there, and an assert on it (per body language). */
type MenuState = { x: number; y: number; items: { id: string; label: string; text: string }[] };

function menuItems(view: EditorView, pos: number): MenuState["items"] {
  const { state } = view;
  const items: MenuState["items"] = [];
  const kind = state.facet(languageFacet)?.name;
  const tree = ensureSyntaxTree(state, pos, 200); // parsed lazily; on-screen text is normally parsed already
  if (!tree) return items;
  const read = (from: number, to: number) => state.sliceDoc(from, to);
  const add = (id: string, label: string, text: string | null) => { if (text) items.push({ id, label, text }); };
  if (kind === "json") {
    add("jsonpath", "Copy JSONPath", jsonPath(tree, read, pos));
    add("assert", "Copy as Hurl assert", jsonAssert(tree, read, pos));
  }
  if (kind === "xml" || kind === "html") {
    const html = kind === "html";
    add("xpath", "Copy XPath", xpath(tree, read, pos, { html }));
    add("full-xpath", "Copy full XPath", xpath(tree, read, pos, { html, full: true }));
    add("assert", "Copy as Hurl assert", xpathAssert(tree, read, pos, { html }));
  }
  return items;
}

/**
 * Read-only CodeMirror view of a response body. It draws only the visible lines, so multi-megabyte bodies stay
 * responsive, and brings the editor's find panel (Cmd/Ctrl+F while focused). `text` only grows for one viewer:
 * give the component a new `key` to replace it, as with `language`, which is read once.
 * Colours come from tok-* classes (styled in App.css), and CodeMirror parses only as far as the visible lines need.
 */
export function BodyViewer({ text, wrap, language = [], viewRef }: { text: string; wrap: boolean; language?: Extension; viewRef?: { current: EditorView | null } }) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const shown = useRef(0); // text length already appended; CodeMirror's own length counts CRLF as one
  const wrapping = useRef(new Compartment());
  const workbench = useWorkbench();
  const anchor = useRef<HTMLSpanElement>(null);
  const [menu, setMenu] = useState<MenuState | null>(null);

  // Right-click (or the Menu key / Shift+F10 at the cursor) offers the paths to the node under it.
  function openMenu(event: React.MouseEvent | React.KeyboardEvent, x: number, y: number, pos: number | null) {
    const editor = view.current;
    if (!editor || pos === null) return;
    const items = menuItems(editor, pos);
    if (!items.length) return; // nothing to offer: leave the native menu
    event.preventDefault();
    setMenu({ x, y, items });
  }

  useEffect(() => {
    const editor = new EditorView({
      parent: host.current!,
      state: EditorState.create({
        extensions: [
          lineNumbers(),
          highlightActiveLine(),
          highlightSelectionMatches(),
          searchPanel,
          language,
          syntaxHighlighting(classHighlighter),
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

  return (
    <>
      <div ref={host} className="hurl-editor response-viewer"
        onContextMenu={(event) => openMenu(event, event.clientX, event.clientY, view.current?.posAtCoords({ x: event.clientX, y: event.clientY }) ?? null)}
        onKeyDown={(event) => {
          if (event.key !== "ContextMenu" && !(event.shiftKey && event.key === "F10")) return;
          const head = view.current?.state.selection.main.head ?? 0;
          const coords = view.current?.coordsAtPos(head);
          if (coords) openMenu(event, coords.left, coords.bottom, head);
        }} />
      <span ref={anchor} aria-hidden="true" style={{ position: "fixed", left: menu?.x ?? 0, top: menu?.y ?? 0, width: 1, height: 1, pointerEvents: "none" }} />
      <Popover triggerRef={anchor} isOpen={menu !== null} onOpenChange={(open) => { if (!open) setMenu(null); }} placement="bottom start" offset={2} className="file-context-popover">
        <Menu aria-label="Response body actions" autoFocus="first" className="file-context-menu" onAction={(key) => {
          const item = menu?.items.find(({ id }) => id === key);
          setMenu(null);
          if (!item) return;
          void navigator.clipboard.writeText(item.text).then(
            () => workbench.toast(`Copied ${item.text}`, { variant: "positive" }),
            () => workbench.toast("Could not copy to the clipboard.", { variant: "negative" }),
          );
        }}>
          {(menu?.items ?? []).map(({ id, label }) => (
            <MenuItem key={id} id={id} textValue={label} className="file-context-item"><Copy size={16} aria-hidden="true" />{label}</MenuItem>
          ))}
        </Menu>
      </Popover>
    </>
  );
}
