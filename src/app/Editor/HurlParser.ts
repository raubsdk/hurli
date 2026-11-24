import { Language, Parser, Query } from "web-tree-sitter";
import runtimeUrl from "web-tree-sitter/web-tree-sitter.wasm?url";
import grammarUrl from "./vendor/tree-sitter-hurl.wasm?url";
import highlights from "./vendor/highlights.scm?raw";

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
