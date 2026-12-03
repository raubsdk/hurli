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

// Protobuf and MessagePack, hand-encoded so the samples need no library. Each uses every kind of value Hurli's
// decoder (src/app/Execution/structured.ts) prints differently.

const varint = (value: bigint | number): number[] => {
  let rest = BigInt(value);
  const bytes: number[] = [];
  do {
    const byte = Number(rest & 0x7fn);
    rest >>= 7n;
    bytes.push(rest ? byte | 0x80 : byte);
  } while (rest);
  return bytes;
};
const key = (field: number, wire: number) => varint((field << 3) | wire);
const delimited = (field: number, bytes: number[]) => [...key(field, 2), ...varint(bytes.length), ...bytes];
const utf8 = (text: string) => [...Buffer.from(text)];
const little = (value: bigint, size: number) => Array.from({ length: size }, (_, at) => Number((value >> BigInt(8 * at)) & 0xffn));

/**
 * A Protobuf "user" with no schema in sight: varints (one past 2^63), text with an emoji, a nested message, repeated
 * fields, fixed32 and fixed64, and bytes that aren't text.
 */
export function protobuf(): Buffer {
  return Buffer.from([
    ...key(1, 0), ...varint(150), // id
    ...delimited(2, utf8("Ada Lovelace 🧮")), // name
    ...delimited(3, utf8("ada@example.com")), // email
    ...delimited(4, utf8("admin")), ...delimited(4, utf8("editor")), // roles, repeated
    ...delimited(5, [...delimited(1, utf8("12 St James's Square")), ...delimited(2, utf8("London")), ...key(3, 0), ...varint(44)]), // address
    ...key(6, 0), ...varint(10), ...key(6, 0), ...varint(20), ...key(6, 0), ...varint(30), // scores, repeated
    ...delimited(7, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), // avatar: PNG signature bytes
    ...key(8, 1), ...little(1_796_256_000_000n, 8), // created_at, fixed64 milliseconds
    ...key(9, 0), ...varint(2n ** 63n + 1n), // a varint past JavaScript's safe integers
    ...key(10, 5), ...little(0xdeadbeefn, 4), // flags, fixed32
    ...key(11, 0), ...varint(1), // active
  ]);
}

/** A Protobuf message of text fields only: valid UTF-8 with no NUL, so it arrives as a text body (Decoded or Raw). */
export function protobufText(): Buffer {
  return Buffer.from([...delimited(1, utf8("Grace Hopper")), ...delimited(2, utf8("COBOL")), ...delimited(3, delimited(1, utf8("Arlington")))]);
}

/** A MessagePack timestamp (extension -1), for `msgpack`. */
class Timestamp { constructor(readonly date: Date) {} }

function pack(value: unknown): number[] {
  const be = (number: number | bigint, size: number) => little(BigInt(number), size).reverse();
  if (value === null) return [0xc0];
  if (value === true || value === false) return [value ? 0xc3 : 0xc2];
  if (typeof value === "bigint") return [0xcf, ...be(value, 8)];
  if (typeof value === "number" && !Number.isInteger(value)) {
    const bytes = Buffer.alloc(8);
    bytes.writeDoubleBE(value);
    return [0xcb, ...bytes];
  }
  if (typeof value === "number") {
    if (value >= 0 && value < 128) return [value];
    if (value < 0 && value >= -32) return [value & 0xff];
    if (value > 0) return value < 256 ? [0xcc, value] : value < 65536 ? [0xcd, ...be(value, 2)] : [0xce, ...be(value, 4)];
    return value >= -128 ? [0xd0, value & 0xff] : value >= -32768 ? [0xd1, ...be(value & 0xffff, 2)] : [0xd2, ...be(value >>> 0, 4)];
  }
  if (typeof value === "string") {
    const bytes = utf8(value);
    return [...(bytes.length < 32 ? [0xa0 | bytes.length] : bytes.length < 256 ? [0xd9, bytes.length] : [0xda, ...be(bytes.length, 2)]), ...bytes];
  }
  if (value instanceof Uint8Array) return [0xc4, value.length, ...value];
  if (value instanceof Timestamp) return [0xd6, 0xff, ...be(Math.floor(value.date.getTime() / 1000), 4)];
  if (Array.isArray(value)) return [...(value.length < 16 ? [0x90 | value.length] : [0xdc, ...be(value.length, 2)]), ...value.flatMap(pack)];
  const entries = Object.entries(value as object);
  return [...(entries.length < 16 ? [0x80 | entries.length] : [0xde, ...be(entries.length, 2)]), ...entries.flatMap(([name, item]) => [...pack(name), ...pack(item)])];
}

/**
 * A MessagePack "user": every integer width, a negative, a float, true and null, text with an emoji, an array, a
 * nested map, binary data, an unsigned 64-bit integer past 2^53, and a timestamp.
 */
export function msgpack(): Buffer {
  return Buffer.from(pack({
    id: 150, name: "Ada Lovelace 🧮", active: true, manager: null, balance: -42, debt: -40_000, ratio: 0.75,
    visits: 300, bytes: 70_000, scores: [10, 20, 30], address: { city: "London", zip: "SW1Y 4LE" },
    avatar: new Uint8Array([0x89, 0x50, 0x4e, 0x47]), big: 2n ** 64n - 1n, joined: new Timestamp(new Date("2026-12-03T00:00:00Z")),
  }));
}
