import { useEffect, useState } from "react";
import { formatBytes } from "./useBody";
import { listArchive, type ArchiveEntry } from "./structured";

/** Rows past this many aren't listed. ponytail: a plain table; virtualize it if huge archives need every row. */
const ROW_LIMIT = 5000;

/** A zip, tar or gzip response's contents: names, sizes and dates, read from its bytes. Nothing is extracted. */
export function ArchiveView({ bytes }: { bytes: Uint8Array }) {
  const [listing, setListing] = useState<{ entries: ArchiveEntry[]; complete: boolean } | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    setListing(null);
    setError(null);
    listArchive(bytes).then(
      (result) => { if (!cancelled) setListing(result); },
      (reason: unknown) => { if (!cancelled) setError(reason instanceof Error ? reason.message : String(reason)); },
    );
    return () => { cancelled = true; };
  }, [bytes]);
  if (error) return <p role="alert" className="px-4 py-3 text-sm">{error}</p>;
  if (!listing) return <p role="status" className="px-4 py-3 text-sm text-muted">Reading archive…</p>;
  const { entries, complete } = listing;
  const files = entries.filter((entry) => !entry.directory);
  return (
    <div className="min-h-0 flex-1 overflow-auto">
      <p className="px-4 py-2 text-xs text-muted">
        {files.length.toLocaleString()} {files.length === 1 ? "file" : "files"}, {formatBytes(files.reduce((total, entry) => total + entry.size, 0))} uncompressed
        {!complete && " so far: the archive is larger than Hurli reads"}
      </p>
      <table className="archive-list">
        <thead><tr><th scope="col">Name</th><th scope="col">Size</th><th scope="col">Modified</th></tr></thead>
        <tbody>
          {entries.slice(0, ROW_LIMIT).map((entry, index) => (
            <tr key={index}>
              <th scope="row">{entry.name}</th>
              <td>{entry.directory ? "—" : formatBytes(entry.size)}</td>
              <td>{entry.modified?.toLocaleString() ?? "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {entries.length > ROW_LIMIT && <p className="px-4 py-2 text-xs text-muted">Showing the first {ROW_LIMIT.toLocaleString()} of {entries.length.toLocaleString()} entries.</p>}
    </div>
  );
}
