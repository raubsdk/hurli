import { Edit, Language, Parser, Query, type Tree } from "web-tree-sitter";
import runtimeUrl from "web-tree-sitter/web-tree-sitter.wasm?url";
import grammarUrl from "./vendor/tree-sitter-hurl.wasm?url";
import highlights from "./vendor/highlights.scm?raw";
import { assertParts, beforeTrailing, project, requestStarts, shift, unreadable, type EntryProjection, type ParseAssert } from "./projection";

/** Above this, files are edited in Raw only and not highlighted. */
const LIMIT = 128 * 1024;

/** Row and column (UTF-16 units, as tree-sitter counts them for JavaScript strings) of offset `at`. */
function point(text: string, at: number) {
  const lineStart = at === 0 ? 0 : text.lastIndexOf("\n", at - 1) + 1;
  let row = 0;
  for (let i = text.indexOf("\n"); i >= 0 && i < lineStart; i = text.indexOf("\n", i + 1)) row++;
  return { row, column: at - lineStart };
}

export interface HighlightSpan {
  from: number;
  to: number;
  /** The grammar's capture name, e.g. "string" or "function.builtin". */
  name: string;
}

/** Parses Hurl source with the bundled tree-sitter grammar. A singleton: the grammar loads once, on first use. */
export class HurlParser {
  protected parser: Promise<Parser> | undefined;
  protected query: Promise<Query> | undefined;

  /** The last parsed text and its tree (see treeFor); owned here, never deleted by callers. */
  protected last: { source: string; tree: Tree } | null = null;
  /** The last two projections, by text: a Visual edit projects the text before and after, and the card then projects
   *  the same text after again, so most calls are repeats. */
  protected projections: { source: string; entries: EntryProjection[] }[] = [];

  /**
   * Runs the grammar's own highlights.scm over `range` (the whole text when omitted). Where captures share a range the
   * later pattern wins, as in other tree-sitter editors.
   */
  public async highlight(source: string, range?: { from: number; to: number }): Promise<HighlightSpan[] | null> {
    if (source.length > LIMIT) return null;
    const [instance, query] = await Promise.all([this.load(), this.highlights()]);
    const tree = this.treeFor(instance, source);
    if (!tree) return null;
    const spans = new Map<string, HighlightSpan>();
    for (const { name, node: { startIndex: from, endIndex: to } } of query.captures(tree.rootNode, range && { startIndex: range.from, endIndex: range.to })) {
      if (name !== "spell" && from < to) spans.set(`${from}:${to}`, { from, to, name });
    }
    return [...spans.values()];
  }

  /**
   * The visual editor's projection of `source` (the document's LF-joined text); see projection.ts. A syntax error
   * marks only its own request: when the whole text parses cleanly and its requests are the ones requestStarts finds,
   * that one tree is projected; otherwise each request is parsed alone (tree-sitter's included ranges keep offsets
   * matching the document).
   */
  public async project(source: string): Promise<EntryProjection[] | null> {
    if (source.length > LIMIT) return null;
    const cached = this.projections.find((projection) => projection.source === source);
    if (cached) return cached.entries;
    const instance = await this.load();
    const whole = this.treeFor(instance, source);
    if (!whole) return null;
    // Indented body text can read like a request line ("    PCI slots" in an XML body), so a line inside a body the
    // grammar read isn't a request. Even with a syntax error elsewhere, a body with no error inside it is a whole,
    // balanced JSON or XML value; one the error cut short (an unclosed tag) has one inside and isn't trusted.
    // ponytail: so in that broken request, an indented line that reads like a request still becomes its own card.
    const bodies = whole.rootNode.descendantsOfType("body").filter((node) => !!node && !node.hasError);
    const starts = requestStarts(source).filter((at) => !bodies.some((body) => at > body!.startIndex && at < body!.endIndex));
    const bounds = [0, ...starts.filter((start) => start > 0), source.length];
    const entries: EntryProjection[] = [];
    // A disabled (`#~`) assertion is a comment to the grammar; its parts come from parsing its text on its own.
    const prefix = "GET x\nHTTP *\n[Asserts]\n";
    const parseAssert: ParseAssert = (text) => {
      const tree = instance.parse(prefix + text);
      if (!tree) return null;
      try {
        const node = tree.rootNode.hasError ? null : tree.rootNode.descendantsOfType("assert")[0];
        const parts = node ? assertParts(node, prefix + text) : null;
        return parts && shift(parts, -prefix.length);
      } finally {
        tree.delete();
      }
    };
    // The requests found in chunk i (bounds[i] up to the next), added with their ranges.
    const add = (i: number, found: EntryProjection[]) => {
      // The last entry runs to the next request, so text the grammar left outside it (junk after it) still belongs to
      // its card, and a request the grammar can't read at all still gets one, read-only.
      const text = source.slice(bounds[i], bounds[i + 1]);
      if (!found.length && text.split("\n").some((line) => line.trim() && !line.trim().startsWith("#"))) {
        entries.push(unreadable(source, bounds[i], bounds[i + 1], entries.length));
      }
      // A request's range takes in the comment lines right above it, and ends where the next one's comments start
      // (after its own blank lines), so removing a request never takes the comment heading the next one.
      const next = bounds[i + 1];
      const trailing = beforeTrailing(source, next);
      const comment = source.slice(trailing, next).search(/^[ \t]*#/m);
      found.forEach((entry, at) => entries.push({
        ...entry, index: entries.length,
        range: {
          from: at === 0 && i > 0 ? beforeTrailing(source, bounds[i], false) : Math.max(entry.range.from, bounds[i]),
          to: at === found.length - 1 ? (comment < 0 ? next : trailing + comment) : entry.range.to,
        },
      }));
    };
    const methods = whole.rootNode.namedChildren.map((entry) => entry?.namedChildren.find((child) => child?.type === "request")?.namedChildren[0]?.startIndex ?? -1);
    if (!whole.rootNode.hasError && methods.length === starts.length && methods.every((at, k) => source.lastIndexOf("\n", at - 1) + 1 === starts[k])) {
      const found = project(whole.rootNode, source, parseAssert);
      const offset = starts[0] === 0 ? 0 : 1; // chunk 0 is the text before the first request, when there is any
      for (let i = 0; i < bounds.length - 1; i++) add(i, i - offset >= 0 && found[i - offset] ? [found[i - offset]] : []);
    } else {
      let row = 0;
      let lineStart = 0;
      const point = (at: number) => {
        for (let i = source.indexOf("\n", lineStart); i >= 0 && i < at; i = source.indexOf("\n", i + 1)) { row++; lineStart = i + 1; }
        return { row, column: at - lineStart };
      };
      for (let i = 0; i < bounds.length - 1; i++) {
        const startPosition = point(bounds[i]);
        const range = { startIndex: bounds[i], endIndex: bounds[i + 1], startPosition, endPosition: point(bounds[i + 1]) };
        const tree = instance.parse(source, null, { includedRanges: [range] });
        if (!tree) return null;
        try {
          add(i, project(tree.rootNode, source, parseAssert));
        } finally {
          tree.delete();
        }
      }
    }
    this.projections = [{ source, entries }, ...this.projections].slice(0, 2);
    return entries;
  }

  /** Loads the grammar and its highlight query ahead of the first file, so that file opens already coloured. */
  public preload(): void {
    void this.highlights().catch(() => {});
  }

  public stop(): void {
    this.last?.tree.delete();
    this.last = null;
    this.projections = [];
    void this.query?.then((query) => query.delete());
    this.query = undefined;
    void this.parser?.then((instance) => instance.delete());
    this.parser = undefined;
  }

  /**
   * The tree for `source`, re-parsed incrementally from the last one: the edit is the span between their common prefix
   * and suffix, so typing re-parses about what changed. Text from another document just parses (nearly) in full.
   */
  protected treeFor(instance: Parser, source: string): Tree | null {
    const last = this.last;
    if (last?.source === source) return last.tree;
    if (last) {
      const before = last.source;
      const max = Math.min(before.length, source.length);
      let start = 0;
      while (start < max && before.charCodeAt(start) === source.charCodeAt(start)) start++;
      let end = 0;
      while (end < max - start && before.charCodeAt(before.length - 1 - end) === source.charCodeAt(source.length - 1 - end)) end++;
      last.tree.edit(new Edit({
        startIndex: start, oldEndIndex: before.length - end, newEndIndex: source.length - end,
        startPosition: point(source, start), oldEndPosition: point(before, before.length - end), newEndPosition: point(source, source.length - end),
      }));
    }
    const tree = instance.parse(source, last?.tree ?? null);
    last?.tree.delete();
    this.last = tree ? { source, tree } : null;
    return tree;
  }

  protected highlights(): Promise<Query> {
    return this.query ??= this.load().then((instance) => new Query(instance.language!, highlights));
  }

  protected load(): Promise<Parser> {
    return this.parser ??= (async () => {
      await Parser.init({ locateFile: () => runtimeUrl });
      const instance = new Parser();
      instance.setLanguage(await Language.load(grammarUrl));
      return instance;
    })();
  }
}
