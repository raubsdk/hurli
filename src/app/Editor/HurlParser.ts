import { Language, Parser, Query } from "web-tree-sitter";
import runtimeUrl from "web-tree-sitter/web-tree-sitter.wasm?url";
import grammarUrl from "./vendor/tree-sitter-hurl.wasm?url";
import highlights from "./vendor/highlights.scm?raw";
import { project, requestStarts, unreadable, type EntryProjection } from "./projection";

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

  /** Runs the grammar's own highlights.scm. Where captures share a range the later pattern wins, as in other tree-sitter editors. */
  public async highlight(source: string): Promise<HighlightSpan[] | null> {
    if (source.length > 128 * 1024) return null;
    const [instance, query] = await Promise.all([this.load(), this.highlights()]);
    const tree = instance.parse(source);
    if (!tree) return null;
    try {
      const spans = new Map<string, HighlightSpan>();
      for (const { name, node: { startIndex: from, endIndex: to } } of query.captures(tree.rootNode)) {
        if (name !== "spell" && from < to) spans.set(`${from}:${to}`, { from, to, name });
      }
      return [...spans.values()];
    } finally {
      tree.delete();
    }
  }

  /**
   * The visual editor's projection of `source` (the document's LF-joined text); see projection.ts. Each request is
   * parsed alone (see requestStarts), with the text before it blanked to spaces so offsets still match the document:
   * a syntax error then marks only its own request.
   * ponytail: one parse per request over the text up to it, O(requests × length); fine under the 128 KB cap.
   */
  public async project(source: string): Promise<EntryProjection[] | null> {
    if (source.length > 128 * 1024) return null;
    const instance = await this.load();
    const bounds = [0, ...requestStarts(source).filter((start) => start > 0), source.length];
    const entries: EntryProjection[] = [];
    for (let i = 0; i < bounds.length - 1; i++) {
      const tree = instance.parse(source.slice(0, bounds[i]).replace(/[^\n]/g, " ") + source.slice(bounds[i], bounds[i + 1]));
      if (!tree) return null;
      try {
        // The blanked lines before a request parse as part of it; its range starts at its own first line. The last entry
        // runs to the next request, so text the grammar left outside it (junk after it) still belongs to its card, and
        // a request the grammar can't read at all still gets one, read-only.
        const found = project(tree.rootNode, source);
        const text = source.slice(bounds[i], bounds[i + 1]);
        if (!found.length && text.split("\n").some((line) => line.trim() && !line.trim().startsWith("#"))) {
          entries.push(unreadable(source, bounds[i], bounds[i + 1], entries.length));
        }
        found.forEach((entry, at) => entries.push({
          ...entry, index: entries.length,
          range: { from: Math.max(entry.range.from, bounds[i]), to: at === found.length - 1 ? Math.max(entry.range.to, bounds[i + 1]) : entry.range.to },
        }));
      } finally {
        tree.delete();
      }
    }
    return entries;
  }

  /** Loads the grammar and its highlight query ahead of the first file, so that file opens already coloured. */
  public preload(): void {
    void this.highlights().catch(() => {});
  }

  public stop(): void {
    void this.query?.then((query) => query.delete());
    this.query = undefined;
    void this.parser?.then((instance) => instance.delete());
    this.parser = undefined;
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
