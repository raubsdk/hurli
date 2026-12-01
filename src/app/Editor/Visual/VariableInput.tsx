import { createContext, useContext, useId, useLayoutEffect, useRef, useState, type InputHTMLAttributes, type Ref } from "react";
import { Popover } from "react-aria-components";
import { completeTemplate, openTemplate, type Variable } from "../variables";

/** The names a card's fields can complete: its request's (see variablesFor), read when `{{` is typed. */
export const VariablesContext = createContext<() => Variable[]>(() => []);

type Menu = { from: number; to: number; options: Variable[]; active: number };

/** The text with its `{{templates}}` marked, coloured like the raw editor's variables. */
function highlighted(text: string) {
  return text.split(/(\{\{[^{}]*\}\})/).map((part, index) => (index % 2 ? <span key={index} data-hl="variable">{part}</span> : part));
}

/**
 * A text input that offers variable names after `{{`, like the raw editor: arrows choose, Enter or Tab inserts and
 * closes the template, Escape dismisses. Focus stays in the input (the list is aria-activedescendant).
 * Its text is drawn by a mirror behind the (transparent-text) input, so templates can be coloured; `className` styles
 * the box around both.
 */
export function VariableInput({ value, onValueChange, inputRef, onKeyDown, onBlur, onScroll, className = "", ...props }: Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "onChange"> & {
  value: string;
  onValueChange: (text: string) => void;
  inputRef?: Ref<HTMLInputElement>;
}) {
  const variables = useContext(VariablesContext);
  const input = useRef<HTMLInputElement>(null);
  const caret = useRef<number | null>(null);
  const mirror = useRef<HTMLSpanElement>(null);
  const follow = () => { if (mirror.current && input.current) mirror.current.scrollLeft = input.current.scrollLeft; };
  const [menu, setMenu] = useState<Menu | null>(null);
  const id = useId();

  useLayoutEffect(() => {
    if (caret.current !== null) {
      input.current?.setSelectionRange(caret.current, caret.current);
      caret.current = null;
    }
    follow();
  });

  const look = (text: string, at: number | null) => {
    const match = at === null ? null : openTemplate.exec(text.slice(0, at));
    const typed = match?.[1].toLowerCase() ?? "";
    const options = match ? variables().filter(({ name }) => name.toLowerCase().startsWith(typed)) : [];
    setMenu(match && options.length ? { from: at! - match[1].length, to: at!, options, active: 0 } : null);
  };
  const choose = (variable: Variable) => {
    if (!menu) return;
    const next = completeTemplate(value, menu.from, menu.to, variable.name);
    caret.current = next.caret;
    setMenu(null);
    onValueChange(next.text);
  };

  return (
    <span className={`variable-field ${className}`}>
      <span ref={mirror} className="variable-field-mirror" aria-hidden="true">{highlighted(value)}{"\u200b"}</span>
      <input
        {...props}
        onScroll={(event) => { follow(); onScroll?.(event); }}
        onSelect={follow}
        ref={(node) => {
          input.current = node;
          if (typeof inputRef === "function") inputRef(node);
          else if (inputRef) inputRef.current = node;
        }}
        value={value}
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={!!menu}
        aria-controls={menu ? id : undefined}
        aria-activedescendant={menu ? `${id}-${menu.active}` : undefined}
        onChange={(event) => { onValueChange(event.target.value); look(event.target.value, event.target.selectionStart); }}
        onBlur={(event) => { setMenu(null); onBlur?.(event); }}
        onKeyDown={(event) => {
          if (menu) {
            const step = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
            if (step) {
              event.preventDefault();
              return setMenu({ ...menu, active: (menu.active + step + menu.options.length) % menu.options.length });
            }
            if (event.key === "Enter" || event.key === "Tab") {
              event.preventDefault();
              event.stopPropagation();
              return choose(menu.options[menu.active]);
            }
            if (event.key === "Escape") {
              event.stopPropagation();
              event.preventDefault(); // handled: an expanded response pane stays open (ResponsePane)
              return setMenu(null);
            }
            if (event.key === "ArrowLeft" || event.key === "ArrowRight" || event.key === "Home" || event.key === "End") setMenu(null);
          }
          onKeyDown?.(event);
        }}
      />
      <Popover triggerRef={input} isOpen={!!menu} isNonModal placement="bottom start" offset={2} onOpenChange={(open) => { if (!open) setMenu(null); }} className="file-context-popover completion-popover">
        <div role="listbox" id={id} aria-label="Variables">
          {menu?.options.map((variable, index) => (
            <div key={variable.name} id={`${id}-${index}`} role="option" aria-selected={index === menu.active} className="file-context-item"
              data-focused={index === menu.active || undefined}
              onMouseDown={(event) => { event.preventDefault(); choose(variable); }}>
              <span className="font-mono">{variable.name}</span>
              <span className="ml-auto pl-4 text-xs text-muted">{variable.detail}</span>
            </div>
          ))}
        </div>
      </Popover>
    </span>
  );
}
