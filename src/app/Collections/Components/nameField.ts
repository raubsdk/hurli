import { useEffect, useRef, type KeyboardEvent } from "react";

/**
 * An inline name field: focused a frame after it mounts, and finished once, by Enter or blur (save) or Escape (cancel).
 * Not autoFocus: when opened from a context menu, React Aria keeps focus inside the closing menu during this commit and
 * would pull it back; one frame later the menu is gone. `focus` can also place the caret.
 */
export function useNameField(finish: (save: boolean) => void, focus: (input: HTMLInputElement) => void = (input) => input.focus()) {
  const ref = useRef<HTMLInputElement>(null);
  const done = useRef(false);
  useEffect(() => {
    const frame = requestAnimationFrame(() => { if (ref.current) focus(ref.current); });
    return () => cancelAnimationFrame(frame);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps -- once, on mount
  const end = (save: boolean) => {
    if (done.current) return;
    done.current = true;
    finish(save);
  };
  return {
    ref,
    onBlur: () => end(true),
    onKeyDown: (event: KeyboardEvent) => {
      if (event.key === "Enter") { event.preventDefault(); end(true); }
      else if (event.key === "Escape") { event.preventDefault(); end(false); }
    },
  };
}
