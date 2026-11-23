import { Button, ListBox, ListBoxItem, Popover, Select as SelectPrimitive, SelectValue } from "react-aria-components";
import { Check, ChevronDown } from "lucide-react";

// shadcn's Select, built on React Aria like the other ui/ primitives, with the context menu's popover surface.
export function Select<T extends string>({ value, onChange, options, className = "", ...props }: {
  value: T;
  onChange: (value: T) => void;
  options: { value: T; label: string }[];
  "aria-label": string;
  className?: string;
}) {
  return (
    <SelectPrimitive {...props} selectedKey={value} onSelectionChange={(key) => { if (key !== null) onChange(key as T); }} className={className}>
      <Button className="select-trigger" data-tooltip={props["aria-label"]}>
        <SelectValue className="truncate" />
        <ChevronDown size={14} aria-hidden="true" className="shrink-0 opacity-50" />
      </Button>
      <Popover className="file-context-popover select-popover">
        <ListBox className="outline-none">
          {options.map((option) => (
            <ListBoxItem key={option.value} id={option.value} textValue={option.label} className="file-context-item select-item">
              {({ isSelected }) => <>
                {option.label}
                {isSelected && <Check size={14} aria-hidden="true" className="absolute right-2" />}
              </>}
            </ListBoxItem>
          ))}
        </ListBox>
      </Popover>
    </SelectPrimitive>
  );
}
