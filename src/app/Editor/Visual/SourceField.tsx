import { useEffect, useRef, useState } from "react";
import type { VisualResult } from "../DocumentController";
import { unfinishedTemplate } from "../patches";
import { VariableInput } from "./VariableInput";

/**
 * A one-line input over a span of source text. It shows the text as written (templates and escapes included) and
 * reports every change; while focused it keeps its own text, so a projection arriving mid-typing never moves the caret.
 * Text that would break the request (an unclosed `{{`, or an edit the document refused) isn't written: it stays
 * here, marked, until it reads again. `{{` offers variable names (see VariableInput).
 */
export function SourceField({ value, onChange, label, placeholder, disabled, autoFocus, valid, invalid, className = "" }: {
  value: string;
  /** Applies the text; a VisualResult of "refused" marks the field until a later edit goes through. */
  onChange: (value: string) => Promise<VisualResult> | void;
  label: string;
  placeholder?: string;
  disabled?: boolean;
  /** Focus and select the text on mount (a request just added). */
  autoFocus?: boolean;
  /** Text that fails this is held, marked, without being written (a status that isn't three digits, say). */
  valid?: (text: string) => boolean;
  /** The marked field's tooltip when `valid` fails. */
  invalid?: string;
  className?: string;
}) {
  const [text, setText] = useState(value);
  const [refused, setRefused] = useState(false);
  const focused = useRef(false);
  const input = useRef<HTMLInputElement>(null);
  const typed = useRef(0); // the latest keystroke, so an older result can't mark newer text
  useEffect(() => {
    if (autoFocus) input.current?.select();
  }, [autoFocus]);
  useEffect(() => {
    if (!focused.current) { setText(value); setRefused(false); }
  }, [value]);
  const held = unfinishedTemplate(text) || refused || (valid ? !valid(text) : false);
  const write = (next: string) => {
    setText(next);
    const keystroke = ++typed.current;
    if (unfinishedTemplate(next) || (valid && !valid(next))) return setRefused(false);
    void onChange(next)?.then((result) => { if (keystroke === typed.current) setRefused(result === "refused"); });
  };
  return (
    <VariableInput
      inputRef={input}
      aria-label={label}
      placeholder={placeholder}
      disabled={disabled}
      value={text}
      spellCheck={false}
      className={`visual-input ${className}`}
      aria-invalid={held || undefined}
      title={held ? (refused ? "Not saved: this would be a syntax error. Finish it, or edit in Raw." : valid && !valid(text) ? invalid ?? "Not saved: this isn't valid here" : "Close the {{template}} to save this") : undefined}
      onFocus={() => { focused.current = true; }}
      onBlur={() => { focused.current = false; if (!held) setText(value); }}
      onValueChange={write}
    />
  );
}
