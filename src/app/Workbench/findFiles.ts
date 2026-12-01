import { createElement } from "react";
import type { Entry } from "../Collections/Collections";
import { FileIcon } from "../Collections/Components/FileIcon";
import type { PickerItem } from "./Picker";

/** At most this many matches are listed; typing more narrows them. */
const SHOWN = 50;

export interface FileMatch extends PickerItem {
  entry: Entry;
}

/**
 * The collection's files matching `query`, best first: name starts with it, name contains it, path contains it,
 * then the query's characters in order anywhere in the path ("usrget" finds users/get.hurl). Ties go to the shorter
 * path. Case-insensitive; an empty query lists every file by path.
 */
export function findFiles(directories: Record<string, Entry[]>, root: string, query: string): FileMatch[] {
  const needle = query.toLowerCase();
  const scored: { match: FileMatch; score: number }[] = [];
  for (const entries of Object.values(directories)) {
    for (const entry of entries) {
      if (entry.isDirectory) continue;
      const relative = entry.path.startsWith(root) ? entry.path.slice(root.length).replace(/^[\\/]/, "") : entry.path;
      const name = entry.name.toLowerCase();
      const path = relative.toLowerCase();
      const score = !needle ? 0 : name.startsWith(needle) ? 0 : name.includes(needle) ? 1 : path.includes(needle) ? 2 : inOrder(path, needle) ? 3 : -1;
      if (score < 0) continue;
      const folder = relative.slice(0, Math.max(0, relative.length - entry.name.length - 1));
      scored.push({ score, match: { id: entry.path, label: entry.name, icon: createElement(FileIcon, { name: entry.name, size: 16 }), detail: folder || undefined, entry } });
    }
  }
  scored.sort((a, b) => a.score - b.score || a.match.id.length - b.match.id.length || a.match.id.localeCompare(b.match.id));
  return scored.slice(0, SHOWN).map(({ match }) => match);
}

function inOrder(text: string, needle: string): boolean {
  let at = 0;
  for (const char of needle) {
    at = text.indexOf(char, at) + 1;
    if (!at) return false;
  }
  return true;
}
