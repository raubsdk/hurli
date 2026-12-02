import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { ChevronDown, ChevronUp, X } from "lucide-react";
import { useWorkbench } from "@artisansdk/workbench/react";
import { Select } from "../../components/ui/select";
import { findBytes, needle, scrollScale, toHex } from "./hex";

const ROW = 16;
const ROW_HEIGHT = 20;

const hex = (value: number, width: number) => value.toString(16).padStart(width, "0");

/**
 * Offset, hex and ASCII columns for a binary body, drawing only the rows on screen. Click, drag, Shift+click or
 * Shift+arrows select bytes; Cmd/Ctrl+C copies them as hex. Find (Cmd/Ctrl+F, or `findRef`) takes hex bytes or text.
 *
 * 64 MB is 4 million rows, taller than a browser will scroll, so the scroll range is capped and scaled onto the rows
 * (`scrollScale`): a sticky window over a spacer shows the rows at the scaled offset. ponytail: past about 12 MB a wheel
 * or trackpad moves proportionally faster (5.6x at 64 MB); keyboard and Find still go row by row.
 */
export function HexView({ bytes, findRef }: { bytes: Uint8Array; findRef?: { current: (() => void) | null } }) {
  const workbench = useWorkbench();
  const scroller = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const dragging = useRef(false);
  const status = useId();
  const [cursor, setCursor] = useState(0);
  const [anchor, setAnchor] = useState(0);
  const [finding, setFinding] = useState(false);
  const [query, setQuery] = useState("");
  const [mode, setMode] = useState<"hex" | "text">("hex");
  const [missing, setMissing] = useState(false);
  const [scroll, setScroll] = useState({ top: 0, height: 0 });
  const rows = Math.ceil(bytes.length / ROW);
  const { height, ratio } = scrollScale(rows * ROW_HEIGHT, scroll.height);
  const offset = scroll.top * ratio; // the content pixel at the top of the view
  const first = Math.floor(offset / ROW_HEIGHT);
  const shown = Array.from({ length: Math.min(rows - first, Math.ceil(scroll.height / ROW_HEIGHT) + 1) }, (_, k) => first + k);
  const measure = () => { const view = scroller.current; if (view) setScroll({ top: view.scrollTop, height: view.clientHeight }); };
  useLayoutEffect(() => {
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(scroller.current!);
    return () => observer.disconnect();
  }, []);

  /** Scrolls `row` into view: the least distance, or centred. Rounds toward the row, since scrollTop may be whole pixels. */
  const reveal = (row: number, center = false) => {
    const view = scroller.current;
    if (!view) return;
    const { ratio } = scrollScale(rows * ROW_HEIGHT, view.clientHeight);
    const now = view.scrollTop * ratio;
    const top = row * ROW_HEIGHT;
    if (center) view.scrollTop = Math.round((top - (view.clientHeight - ROW_HEIGHT) / 2) / ratio);
    else if (top < now) view.scrollTop = Math.floor(top / ratio);
    else if (top + ROW_HEIGHT > now + view.clientHeight) view.scrollTop = Math.ceil((top + ROW_HEIGHT - view.clientHeight) / ratio);
  };
  const from = Math.min(anchor, cursor);
  const to = Math.max(anchor, cursor);
  const target = needle(query, mode);

  const openFind = () => {
    setFinding(true);
    requestAnimationFrame(() => field.current?.select());
  };
  useEffect(() => {
    if (!findRef) return;
    findRef.current = openFind;
    return () => { findRef.current = null; };
  }, [findRef]);

  const select = (at: number, extend: boolean) => {
    const next = Math.max(0, Math.min(bytes.length - 1, at));
    setCursor(next);
    if (!extend) setAnchor(next);
    reveal(Math.floor(next / ROW));
  };

  const find = (backward: boolean) => {
    if (!target) return;
    // Next skips the match already selected; a fresh search starts at the cursor.
    const selected = to - from + 1 === target.length && findBytes(bytes.subarray(from, to + 1), target, 0) === 0;
    const at = findBytes(bytes, target, backward ? from - 1 : from + (selected ? 1 : 0), backward);
    setMissing(at < 0);
    if (at < 0) return;
    setAnchor(at);
    setCursor(at + target.length - 1);
    reveal(Math.floor(at / ROW), true);
  };

  const copy = () => navigator.clipboard.writeText(toHex(bytes.subarray(from, to + 1))).then(
    () => workbench.toast(`Copied ${(to - from + 1).toLocaleString()} ${to === from ? "byte" : "bytes"} as hex.`, { variant: "positive" }),
    () => workbench.toast("Could not copy to the clipboard.", { variant: "negative" }),
  );

  const byteAt = (event: React.MouseEvent) => {
    const at = (event.target as Element).closest("[data-at]")?.getAttribute("data-at");
    return at == null ? null : Number(at);
  };

  return (
    <div className="hex-pane">
      {finding && <div className="hex-find" role="search">
        <input ref={field} className="visual-input" aria-label="Find bytes" spellCheck={false} value={query}
          placeholder={mode === "hex" ? "Hex bytes, e.g. 89 50 4e 47" : "Text"} aria-invalid={(!!query && !target) || undefined}
          onChange={(event) => { setQuery(event.target.value); setMissing(false); }}
          onKeyDown={(event) => {
            if (event.key === "Enter") { event.preventDefault(); find(event.shiftKey); }
            if (event.key === "Escape") { event.preventDefault(); setFinding(false); scroller.current?.focus(); }
          }} />
        <Select aria-label="Find as" value={mode} onChange={(next) => { setMode(next); setMissing(false); }} options={[{ value: "hex", label: "Hex" }, { value: "text", label: "Text" }]} />
        <button type="button" className="collection-action" aria-label="Previous match" data-tooltip="Previous (Shift+Enter)" disabled={!target} onClick={() => find(true)}>
          <ChevronUp size={14} aria-hidden="true" />
        </button>
        <button type="button" className="collection-action" aria-label="Next match" data-tooltip="Next (Enter)" disabled={!target} onClick={() => find(false)}>
          <ChevronDown size={14} aria-hidden="true" />
        </button>
        {missing && <span role="status" className="text-xs text-muted">No match</span>}
        <button type="button" className="collection-action ml-auto" aria-label="Close find" data-tooltip="Close (Esc)" onClick={() => { setFinding(false); scroller.current?.focus(); }}>
          <X size={14} aria-hidden="true" />
        </button>
      </div>}
      <div ref={scroller} className="hex-view" tabIndex={0} role="region" aria-label="Response bytes" aria-describedby={status} onScroll={measure}
        onMouseDown={(event) => {
          const at = byteAt(event);
          if (at === null || event.button !== 0) return;
          event.preventDefault(); // keeps the browser's own text selection out of it
          scroller.current?.focus();
          dragging.current = true;
          select(at, event.shiftKey);
        }}
        onMouseMove={(event) => {
          if (!dragging.current || !(event.buttons & 1)) return void (dragging.current = false);
          const at = byteAt(event);
          if (at !== null && at !== cursor) select(at, true);
        }}
        onMouseUp={() => { dragging.current = false; }}
        onKeyDown={(event) => {
          const command = event.metaKey || event.ctrlKey;
          const page = Math.max(1, Math.floor((scroller.current?.clientHeight ?? 0) / ROW_HEIGHT) - 1) * ROW;
          const moves: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -ROW, ArrowDown: ROW, PageUp: -page, PageDown: page };
          const key = event.key.toLowerCase();
          if (event.key in moves) select(cursor + moves[event.key], event.shiftKey);
          else if (event.key === "Home") select(command ? 0 : cursor - (cursor % ROW), event.shiftKey);
          else if (event.key === "End") select(command ? bytes.length - 1 : cursor - (cursor % ROW) + ROW - 1, event.shiftKey);
          else if (command && key === "c") void copy();
          else if (command && key === "a") { setAnchor(0); setCursor(bytes.length - 1); }
          else if (command && key === "f") openFind();
          else return;
          event.preventDefault();
        }}>
        <div style={{ height }}>
          <div className="hex-window" style={{ height: scroll.height }}>
            <div style={{ transform: `translateY(${first * ROW_HEIGHT - offset}px)` }}>
              {shown.map((index) => {
                const start = index * ROW;
                const row = Array.from(bytes.subarray(start, start + ROW), (byte, at) => ({ byte, at: start + at }));
                const marks = (at: number) => ({ "data-at": at, "data-selected": (at >= from && at <= to) || undefined, "data-cursor": at === cursor || undefined });
                return (
                  <div key={index} className="hex-row">
                    <span className="hex-offset">{hex(start, 8)}</span>
                    <span className="hex-bytes">{row.map(({ byte, at }) => <span key={at} {...marks(at)}>{hex(byte, 2)}</span>)}</span>
                    <span className="hex-text">{row.map(({ byte, at }) => <span key={at} {...marks(at)}>{byte >= 0x20 && byte < 0x7f ? String.fromCharCode(byte) : "."}</span>)}</span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
      <p id={status} role="status" className="hex-status">
        Offset 0x{hex(cursor, 8)} · {hex(bytes[cursor] ?? 0, 2)}{to > from && ` · ${(to - from + 1).toLocaleString()} bytes selected`}
      </p>
    </div>
  );
}
