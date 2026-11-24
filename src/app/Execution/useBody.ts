import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import type { HurlResponse } from "./Execution";

/** The viewer stops here; the response itself is never limited, and Save Body keeps every byte. */
export const VIEW_LIMIT = 64 * 1024 * 1024;
const CHUNK = 4 * 1024 * 1024;

export interface Body {
  /** Decoded text so far. Exactly the response bytes when `complete`. */
  text: string;
  /** Bytes read so far. */
  loaded: number;
  /** Reading has stopped: the whole body, or the viewer limit, is in. */
  done: boolean;
  /** Every byte is in `text`. */
  complete: boolean;
  binary: boolean;
  error: string | null;
}

/** Reads a kept response body from Rust in raw chunks, up to `limit` bytes. Ends early if the file is shorter. */
async function* chunks(run: string, body: string, limit: number): AsyncGenerator<Uint8Array> {
  for (let offset = 0; offset < limit;) {
    const chunk = new Uint8Array(await invoke<ArrayBuffer>("read_body", { run, body, offset, length: Math.min(CHUNK, limit - offset) }));
    if (!chunk.length) return;
    offset += chunk.length;
    yield chunk;
  }
}

/** Streams a kept response body from Rust as raw chunks, decoding UTF-8 strictly so binary is never shown as text. */
export function useBody(run: string | undefined, response: HurlResponse | undefined): Body {
  const [body, setBody] = useState<Body>(() => start(response));
  useEffect(() => {
    setBody(start(response));
    if (!run || !response?.body || response.binary || response.size === 0) return;
    let cancelled = false;
    const decoder = new TextDecoder("utf-8", { fatal: true });
    const limit = Math.min(response.size, VIEW_LIMIT);
    (async () => {
      let text = "";
      let offset = 0;
      for await (const chunk of chunks(run, response.body!, limit)) {
        if (cancelled) return;
        offset += chunk.length;
        // `stream` holds back a code point split across chunks; the last call flushes it and fails if it's incomplete.
        text += decoder.decode(chunk, { stream: offset < response.size });
        setBody({ text, loaded: offset, done: offset >= limit, complete: offset >= response.size, binary: false, error: null });
      }
      if (!cancelled) setBody((current) => ({ ...current, done: true }));
    })().catch((error: unknown) => {
      if (cancelled) return;
      // TextDecoder throws TypeError on invalid UTF-8 past the start Rust sniffed; Tauri rejects with strings.
      setBody((current) => error instanceof TypeError
        ? { ...current, text: "", done: true, complete: false, binary: true }
        : { ...current, done: true, error: String(error) });
    });
    return () => { cancelled = true; };
  }, [run, response]);
  return body;
}

function start(response: HurlResponse | undefined): Body {
  const empty = !response?.body || response.size === 0;
  return { text: "", loaded: 0, done: empty || !!response?.binary, complete: empty, binary: !!response?.binary, error: null };
}

/** 1,234 B · 12.3 KB · 4.5 MB */
export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes.toLocaleString()} B`;
  const [value, unit] = bytes < 1024 * 1024 ? [bytes / 1024, "KB"] : bytes < 1024 ** 3 ? [bytes / 1024 ** 2, "MB"] : [bytes / 1024 ** 3, "GB"];
  return `${value.toFixed(value < 10 ? 1 : 0)} ${unit}`;
}

/** Images previewed from their bytes, up to this size; larger ones offer Save body only. */
export const IMAGE_LIMIT = 32 * 1024 * 1024;

/**
 * A blob: URL for a binary image response, read from its kept bytes, so the <img> never reaches the network.
 * SVG is text and stays in the text viewer. Null until ready, or when the response isn't a previewable image.
 */
export function useImage(run: string | undefined, response: HurlResponse | undefined, contentType: string, binary: boolean): { url: string | null; error: string | null } {
  const type = contentType.split(";")[0].trim().toLowerCase();
  const eligible = binary && !!run && !!response?.body && response.size > 0 && response.size <= IMAGE_LIMIT && type.startsWith("image/");
  const [image, setImage] = useState<{ url: string | null; error: string | null }>({ url: null, error: null });
  useEffect(() => {
    setImage({ url: null, error: null });
    if (!eligible) return;
    let cancelled = false;
    let url: string | null = null;
    (async () => {
      const parts: Uint8Array[] = [];
      for await (const chunk of chunks(run!, response!.body!, response!.size)) {
        if (cancelled) return;
        parts.push(chunk);
      }
      if (cancelled) return;
      url = URL.createObjectURL(new Blob(parts as BlobPart[], { type }));
      setImage({ url, error: null });
    })().catch((error: unknown) => { if (!cancelled) setImage({ url: null, error: String(error) }); });
    return () => {
      cancelled = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [eligible, run, response, type]);
  return image;
}
