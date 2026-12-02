/** Byte search and formatting for the hex view (HexView.tsx), kept free of UI imports so tests can load them. */

/** The bytes a Find query names: pairs of hex digits (spaces allowed), or the query's UTF-8 text. Null when it names none. */
export function needle(query: string, mode: "hex" | "text"): Uint8Array | null {
  if (mode === "text") return query ? new TextEncoder().encode(query) : null;
  const digits = query.replace(/\s+/g, "");
  if (!digits || digits.length % 2 || /[^0-9a-f]/i.test(digits)) return null;
  return Uint8Array.from(digits.match(/../g)!, (pair) => parseInt(pair, 16));
}

/** Where `needle` next starts at or after `from` (at or before it when `backward`), wrapping around; -1 when nowhere. */
export function findBytes(haystack: Uint8Array, needle: Uint8Array, from: number, backward = false): number {
  const starts = haystack.length - needle.length + 1;
  if (!needle.length || starts <= 0) return -1;
  const matches = (at: number) => { for (let i = 0; i < needle.length; i++) if (haystack[at + i] !== needle[i]) return false; return true; };
  for (let step = 0; step < starts; step++) {
    const at = (((backward ? from - step : from + step) % starts) + starts) % starts;
    if (matches(at)) return at;
  }
  return -1;
}

/** "de ad be ef": what Copy puts on the clipboard. */
export const toHex = (bytes: Uint8Array) => Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join(" ");
