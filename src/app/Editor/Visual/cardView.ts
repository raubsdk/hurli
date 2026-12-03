import { useState, type SetStateAction } from "react";
import type { Key } from "react-aria-components";

/** What a card shows, kept per card in DocumentController.cardViews so it survives the card or the whole Visual editor
 *  unmounting (see useKept). */
export interface CardView { expanded: boolean; tab: Key; kept: Record<string, unknown> }

/**
 * useState for what a card's editors hold before it is in the file (a half-typed new row, a chosen body type). It is
 * kept in the card's CardView too, so a card that scrolls out of the mounted range comes back with it.
 */
export function useKept<T>(view: CardView | undefined, key: string, initial: T) {
  const [value, setValue] = useState<T>(() => (view && key in view.kept ? view.kept[key] as T : initial));
  const set = (next: SetStateAction<T>) => setValue((current) => {
    const value = typeof next === "function" ? (next as (current: T) => T)(current) : next;
    if (view) view.kept[key] = value;
    return value;
  });
  return [value, set] as const;
}
