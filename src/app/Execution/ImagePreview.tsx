import { useState } from "react";
import { formatBytes } from "./useBody";

/** A binary image response shown from a blob: URL of its own bytes. Give it a new `key` per URL. */
export function ImagePreview({ url, type, size }: { url: string; type: string; size: number }) {
  const [state, setState] = useState<{ width: number; height: number } | "failed" | null>(null);
  if (state === "failed") {
    return <p className="px-4 py-3 text-sm text-muted">This image format can’t be previewed · {formatBytes(size)} · {type}. Save the body to open it in another app.</p>;
  }
  return (
    <figure className="response-image">
      <img
        src={url}
        alt={`Image response, ${type}`}
        onLoad={(event) => setState({ width: event.currentTarget.naturalWidth, height: event.currentTarget.naturalHeight })}
        onError={() => setState("failed")}
      />
      <figcaption>{state && `${state.width} × ${state.height} · `}{formatBytes(size)} · {type}</figcaption>
    </figure>
  );
}
