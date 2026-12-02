/** The usual file extension of a Content-Encoding coding, for a body saved as received. */
const encodedExtension: Record<string, string> = { gzip: "gz", "x-gzip": "gz", br: "br", zstd: "zst", deflate: "zz" };

/**
 * A filename for Save body: the URL's last path segment, given an extension from the Content-Type when it has none.
 * `received`: the body's Content-Encoding when it's saved as received, which adds that coding's extension
 * (the outermost one: "gzip, br" saves as ….br).
 */
export function bodyFileName(url: string, contentType: string, received: string | null = null): string {
  let name = "response";
  try { name = decodeURIComponent(new URL(url).pathname.split("/").pop() || "") || name; } catch { /* keep the default */ }
  if (!name.includes(".")) {
    const type = contentType.toLowerCase();
    const extension = [["json", "json"], ["html", "html"], ["xml", "xml"], ["text/plain", "txt"], ["csv", "csv"]].find(([match]) => type.includes(match))?.[1];
    if (extension) name += `.${extension}`;
  }
  const outer = received && encodedExtension[received.split(",").pop()!.trim().toLowerCase()];
  return outer ? `${name}.${outer}` : name;
}
