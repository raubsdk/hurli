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
  const matches = (at: number) => { for (let i = 1; i < needle.length; i++) if (haystack[at + i] !== needle[i]) return false; return true; };
  const start = ((from % starts) + starts) % starts;
  const first = needle[0];
  // Native indexOf finds each candidate first byte, so 64 MB searches stay fast. Two passes: to the end, then wrapped.
  if (!backward) {
    for (const [low, high] of [[start, starts], [0, start]]) {
      for (let at = haystack.indexOf(first, low); at >= 0 && at < high; at = haystack.indexOf(first, at + 1)) if (matches(at)) return at;
    }
  } else {
    // lastIndexOf counts a negative position from the end, so stop at 0 rather than ask for -1.
    for (const [high, low] of [[start, 0], [starts - 1, start + 1]]) {
      for (let at = haystack.lastIndexOf(first, high); at >= low; at = at > 0 ? haystack.lastIndexOf(first, at - 1) : -1) if (matches(at)) return at;
    }
  }
  return -1;
}

/** WebKit stops scrolling an element at about 33 million pixels; the hex view's scroll range stays under this. */
export const MAX_SCROLL = 15_000_000;

/**
 * The hex view's scrollbar: `height` px of scroll range for `content` px of rows, and `ratio`, the content pixels each
 * scrolled pixel moves. 1 until the rows outgrow MAX_SCROLL (about 12 MB at 20 px a row); about 5.6 at 64 MB.
 */
export function scrollScale(content: number, viewport: number): { height: number; ratio: number } {
  const height = Math.min(content, MAX_SCROLL);
  return { height, ratio: height > viewport ? (content - viewport) / (height - viewport) : 1 };
}

/** "de ad be ef": what Copy puts on the clipboard. */
export const toHex = (bytes: Uint8Array) => Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join(" ");
