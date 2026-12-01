/** The response bodies served by server.ts and timed by bench.ts. Deterministic. */
import { deflateSync } from "node:zlib";

export const MB = 1024 * 1024;

/** Minified JSON of about `bytes`, as most APIs send it: an object holding an array of records. */
export function json(bytes: number): string {
  const item = (i: number) => ({ id: i, name: `Item ${i}`, active: i % 3 !== 0, price: Math.round(i * 137.31) / 100, tags: ["alpha", "beta", `t${i % 50}`], owner: { id: i % 97, email: `user${i % 97}@example.com` } });
  const build = (count: number) => JSON.stringify({ total: count, items: Array.from({ length: count }, (_, i) => item(i)) });
  const per = build(100).length / 100;
  return build(Math.floor(bytes / per));
}

/** Text lines like a log, about `bytes` long. */
export function text(bytes: number): string {
  const lines: string[] = [];
  let size = 0;
  for (let i = 0; size < bytes; i++) {
    const line = `2026-12-01T12:00:${String(i % 60).padStart(2, "0")}Z INFO request ${i} handled in ${(i * 7) % 900} ms path=/v1/items/${i}`;
    lines.push(line);
    size += line.length + 1;
  }
  return lines.join("\n");
}

const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (bytes: Uint8Array) => {
  let c = 0xffffffff;
  for (const byte of bytes) c = crcTable[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
function chunk(type: string, data: Uint8Array): Buffer {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(data.length, 0);
  head.write(type, 4, "ascii");
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), data])), 0);
  return Buffer.concat([head, data, crc]);
}

/** A PNG of about `bytes`: an RGB gradient with noise, stored with no compression so its size is predictable. */
export function png(bytes: number): Buffer {
  const width = 2048;
  const height = Math.ceil(bytes / (width * 3 + 1));
  const raw = Buffer.alloc(height * (width * 3 + 1));
  let seed = 1;
  for (let y = 0; y < height; y++) {
    const row = y * (width * 3 + 1); // each row starts with filter type 0
    for (let x = 0; x < width; x++) {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      raw[row + 1 + x * 3] = (x * 255) / width;
      raw[row + 2 + x * 3] = (y * 255) / height;
      raw[row + 3 + x * 3] = seed & 0x3f;
    }
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 2, 0, 0, 0], 8); // 8-bit RGB
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", header), chunk("IDAT", deflateSync(raw, { level: 0 })), chunk("IEND", new Uint8Array())]);
}
