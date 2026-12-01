import { Button, ListBox, ListBoxItem, Popover, Select as SelectPrimitive, SelectValue } from "react-aria-components";
import { ChevronDown } from "lucide-react";

// shadcn's Select, built on React Aria like the other ui/ primitives, with the context menu's popover surface.
export function Select<T extends string>({ value, onChange, options, className = "", placeholder, ...props }: {
  /** null shows `placeholder`: a picker that acts on choice and keeps no value (e.g. "Add filter"). */
  value: T | null;
  placeholder?: string;
  onChange: (value: T) => void;
  /** `className` and `data-*` go on that option's row, e.g. to colour it. */
  options: { value: T; label: string; className?: string; data?: Record<`data-${string}`, string> }[];
  "aria-label": string;
  className?: string;
  isDisabled?: boolean;
  /** Passed to the root, e.g. `data-method` for styling. */
  [data: `data-${string}`]: string | undefined;
}) {
  return (
    <SelectPrimitive {...props} placeholder={placeholder} selectedKey={value} onSelectionChange={(key) => { if (key !== null) onChange(key as T); }} className={className}>
      <Button className="select-trigger" data-tooltip={props["aria-label"]}>
        <SelectValue className="truncate" />
        <ChevronDown size={14} aria-hidden="true" className="shrink-0 opacity-50" />
      </Button>
      <Popover className="file-context-popover select-popover">
        <ListBox className="outline-none">
          {options.map((option) => (
            <ListBoxItem key={option.value} id={option.value} textValue={option.label} className={`file-context-item select-item ${option.className ?? ""}`} {...option.data}>
              {option.label}
            </ListBoxItem>
          ))}
        </ListBox>
      </Popover>
    </SelectPrimitive>
  );
}
