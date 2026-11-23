import { Language, Parser, Query, type Node } from "web-tree-sitter";
import runtimeUrl from "web-tree-sitter/web-tree-sitter.wasm?url";
import grammarUrl from "./vendor/tree-sitter-hurl.wasm?url";
import highlights from "./vendor/highlights.scm?raw";

export interface HighlightSpan {
  from: number;
  to: number;
  /** The grammar's capture name, e.g. "string" or "function.builtin". */
  name: string;
}

export interface MethodProjection {
  from: number;
  to: number;
  method: string;
  url: string;
}

/** Both web-tree-sitter 0.27 and CodeMirror use UTF-16 offsets. Parse CM's LF
 * document, not the serialized CRLF snapshot, and reject inconsistent ranges. */
function range(node: Node, source: string): { from: number; to: number } | null {
  const { startIndex: from, endIndex: to, startPosition } = node;
  const prefix = source.slice(0, from).split("\n");
  if (from < 0 || to > source.length || from >= to || source.slice(from, to) !== node.text
    || prefix.length - 1 !== startPosition.row || prefix[prefix.length - 1].length !== startPosition.column) return null;
  return { from, to };
}

/** Parses Hurl source with the bundled tree-sitter grammar. A singleton: the grammar loads once, on first use. */
export class HurlParser {
  protected parser: Promise<Parser> | undefined;
  protected query: Promise<Query> | undefined;

  /** A deliberately narrow Sprint 0 projection; raw editing works for every file. */
  public async projectMethod(source: string): Promise<MethodProjection | null> {
    if (source.length > 128 * 1024) return null;
    const instance = await this.load();
    const tree = instance.parse(source);
    if (!tree) return null;
    try {
      if (tree.rootNode.hasError) return null;
      const entries = tree.rootNode.namedChildren.filter((node) => node.type === "entry");
      if (entries.length !== 1) return null;
      const request = entries[0].namedChildren.find((node) => node.type === "request");
      const method = request?.namedChildren.find((node) => node.type === "method");
      const url = request?.namedChildren.find((node) => node.type === "value_string");
      if (!method || !url) return null;
      const span = range(method, source);
      return span ? { ...span, method: method.text, url: url.text } : null;
    } finally {
      tree.delete();
    }
  }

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
