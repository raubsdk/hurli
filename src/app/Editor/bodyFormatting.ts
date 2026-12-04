import { prettyJson } from "../json";

export async function prettifyBody(source: string, type: "json" | "graphql" | "text"): Promise<string> {
  if (!source) return "";
  if (type === "graphql") {
    // Skip strings and comments when finding Hurl's trailing JSON variables block.
    const tokens = source.matchAll(/"""(?:\\[\s\S]|(?!""")[\s\S])*"""|"(?:\\[\s\S]|[^"\\])*"|#[^\r\n]*|\{\{[^}]*\}\}|^variables\b/gm);
    for (const token of tokens) {
      if (token[0] === "variables") {
        const query = await prettifyBody(source.slice(0, token.index), "graphql");
        const variables = await prettifyBody(source.slice(token.index! + token[0].length), "json");
        return `${query}\nvariables ${variables}`;
      }
    }
  }

  // Numeric placeholders also work inside JSON strings; restore the exact template after formatting.
  let prefix = type === "graphql" ? "HurliTemplate" : "987654321";
  while (source.includes(prefix)) prefix += type === "graphql" ? "X" : "9";
  const templates: string[] = [];
  const masked = source.replace(/\{\{[^}]*\}\}/g, (template) => `${prefix}${templates.push(template)}9`);
  let formatted: string;
  if (type === "graphql") {
    const [{ format }, graphql] = await Promise.all([import("prettier/standalone"), import("prettier/plugins/graphql")]);
    formatted = (await format(masked, { parser: "graphql", plugins: [graphql], tabWidth: 2 })).trimEnd();
  } else {
    const json = prettyJson(masked);
    if (json === null && type === "json") throw new Error("Invalid JSON");
    formatted = json ?? masked.replace(/\r\n?/g, "\n").replace(/[\t ]+$/gm, "");
  }
  return formatted.replace(new RegExp(`${prefix}(\\d+)9`, "g"), (_, index: string) => templates[Number(index) - 1]);
}
