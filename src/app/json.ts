// Re-indents the original text instead of JSON.stringify(JSON.parse()), which would round integers past 2^53.
export function prettyJson(source: string): string | null {
  try { JSON.parse(source); } catch { return null; }
  let out = "";
  let depth = 0;
  const newline = () => "\n" + "  ".repeat(depth);
  for (let i = 0; i < source.length; i++) {
    const char = source[i];
    if (char === '"') {
      let end = i + 1;
      while (source[end] !== '"') end += source[end] === "\\" ? 2 : 1;
      out += source.slice(i, end + 1);
      i = end;
    } else if (char === "{" || char === "[") {
      const close = source.slice(i + 1).match(/^\s*/)![0].length + i + 1;
      if (source[close] === (char === "{" ? "}" : "]")) { out += char + source[close]; i = close; continue; }
      depth++;
      out += char + newline();
    } else if (char === "}" || char === "]") {
      depth--;
      out += newline() + char;
    } else if (char === ",") out += "," + newline();
    else if (char === ":") out += ": ";
    else if (!/\s/.test(char)) out += char;
  }
  return out;
}
