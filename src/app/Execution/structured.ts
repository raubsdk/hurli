/**
 * Readable views of binary response bodies, from their bytes alone: MessagePack and Protobuf decoded to JSON-like text,
 * and zip, tar and gzip archives listed. PDFs are recognised here and drawn by PdfView.
 */

/** What a body can be shown as beyond Hex. */
export type Special = "pdf" | "archive" | "protobuf" | "msgpack";

const media = (contentType: string) => contentType.split(";")[0].trim().toLowerCase();

/** Protobuf and MessagePack carry no signature, so only their Content-Type names them. */
export function typedAs(contentType: string): Special | null {
  const type = media(contentType);
  if (/(^|[/+.-])(x-)?(protobuf|proto)$/.test(type) || type === "application/vnd.google.protobuf") return "protobuf";
  if (/(^|[/+.-])(x-)?msgpack$/.test(type)) return "msgpack";
  return null;
}

/** PDFs and archives by their bytes' signature, whatever the Content-Type says; then Protobuf/MessagePack by type. */
export function sniff(bytes: Uint8Array | null, contentType: string): Special | null {
  if (bytes) {
    if (ascii(bytes.subarray(0, 1024)).includes("%PDF-")) return "pdf";
    if (bytes[0] === 0x50 && bytes[1] === 0x4b && (bytes[2] === 3 || bytes[2] === 5) && (bytes[3] === 4 || bytes[3] === 6)) return "archive"; // PK\3\4, or PK\5\6 when empty
    if (bytes[0] === 0x1f && bytes[1] === 0x8b) return "archive";
    if (ascii(bytes.subarray(257, 262)) === "ustar") return "archive";
  }
  return typedAs(contentType);
}

const ascii = (bytes: Uint8Array) => String.fromCharCode(...bytes);

/** A value printed as JSON text. Bigints print as integers; Maps keep their key order. */
type Value = null | boolean | number | bigint | string | Value[] | Map<string, Value>;

export function print(value: Value, depth = 0): string {
  const pad = "  ".repeat(depth + 1);
  if (value === null) return "null";
  if (typeof value === "bigint") return value.toString();
  if (typeof value === "number") return Number.isFinite(value) ? String(value) : JSON.stringify(String(value));
  if (typeof value !== "object") return JSON.stringify(value);
  const items = Array.isArray(value) ? value.map((item) => print(item, depth + 1)) : [...value].map(([key, item]) => `${JSON.stringify(key)}: ${print(item, depth + 1)}`);
  const [open, close] = Array.isArray(value) ? ["[", "]"] : ["{", "}"];
  return items.length ? `${open}\n${pad}${items.join(`,\n${pad}`)}\n${"  ".repeat(depth)}${close}` : open + close;
}

const hex = (bytes: Uint8Array) => Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join(" ");

/** MessagePack as JSON text. Several values one after another (a stream) print as an array. Throws on bad input. */
export function decodeMsgpack(bytes: Uint8Array): string {
  let at = 0;
  const take = (length: number) => {
    if (at + length > bytes.length) throw new Error("The MessagePack data ends early.");
    const part = bytes.subarray(at, at + length);
    at += length;
    return part;
  };
  const uint = (size: 1 | 2 | 4 | 8): number | bigint => {
    const part = take(size);
    const data = new DataView(part.buffer, part.byteOffset, size);
    if (size === 8) { const value = data.getBigUint64(0); return value <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(value) : value; }
    return size === 1 ? data.getUint8(0) : size === 2 ? data.getUint16(0) : data.getUint32(0);
  };
  const int = (size: 1 | 2 | 4 | 8): number | bigint => {
    const part = take(size);
    const data = new DataView(part.buffer, part.byteOffset, size);
    if (size === 8) { const value = data.getBigInt64(0); return value >= BigInt(Number.MIN_SAFE_INTEGER) && value <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(value) : value; }
    return size === 1 ? data.getInt8(0) : size === 2 ? data.getInt16(0) : data.getInt32(0);
  };
  const text = (length: number) => new TextDecoder().decode(take(length));
  const array = (length: number): Value[] => Array.from({ length }, () => value());
  const map = (length: number): Map<string, Value> => {
    const result = new Map<string, Value>();
    for (let index = 0; index < length; index++) {
      const key = value();
      result.set(typeof key === "string" ? key : print(key), value());
    }
    return result;
  };
  const ext = (length: number): Value => {
    const type = int(1) as number;
    const data = take(length);
    if (type === -1 && (length === 4 || length === 8)) {
      // The timestamp extension: seconds (32-bit), or nanoseconds (30 bits) and seconds (34 bits).
      const view = new DataView(data.buffer, data.byteOffset, length);
      const seconds = length === 4 ? view.getUint32(0) : (view.getUint32(0) & 3) * 2 ** 32 + view.getUint32(4);
      const nanoseconds = length === 4 ? 0 : view.getUint32(0) >>> 2;
      return new Date(seconds * 1000 + nanoseconds / 1e6).toISOString();
    }
    return new Map<string, Value>([["$ext", type], ["data", hex(data)]]);
  };
  const value = (): Value => {
    const byte = take(1)[0];
    if (byte <= 0x7f) return byte;
    if (byte >= 0xe0) return byte - 0x100;
    if (byte <= 0x8f) return map(byte & 0x0f);
    if (byte <= 0x9f) return array(byte & 0x0f);
    if (byte <= 0xbf) return text(byte & 0x1f);
    switch (byte) {
      case 0xc0: return null;
      case 0xc2: return false;
      case 0xc3: return true;
      case 0xc4: case 0xc5: case 0xc6: return hex(take(Number(uint(byte === 0xc4 ? 1 : byte === 0xc5 ? 2 : 4))));
      case 0xc7: case 0xc8: case 0xc9: return ext(Number(uint(byte === 0xc7 ? 1 : byte === 0xc8 ? 2 : 4)));
      case 0xca: { const part = take(4); return new DataView(part.buffer, part.byteOffset, 4).getFloat32(0); }
      case 0xcb: { const part = take(8); return new DataView(part.buffer, part.byteOffset, 8).getFloat64(0); }
      case 0xcc: return uint(1);
      case 0xcd: return uint(2);
      case 0xce: return uint(4);
      case 0xcf: return uint(8);
      case 0xd0: return int(1);
      case 0xd1: return int(2);
      case 0xd2: return int(4);
      case 0xd3: return int(8);
      case 0xd4: return ext(1);
      case 0xd5: return ext(2);
      case 0xd6: return ext(4);
      case 0xd7: return ext(8);
      case 0xd8: return ext(16);
      case 0xd9: return text(Number(uint(1)));
      case 0xda: return text(Number(uint(2)));
      case 0xdb: return text(Number(uint(4)));
      case 0xdc: return array(Number(uint(2)));
      case 0xdd: return array(Number(uint(4)));
      case 0xde: return map(Number(uint(2)));
      case 0xdf: return map(Number(uint(4)));
    }
    throw new Error(`0x${byte.toString(16)} at byte ${at - 1} isn't MessagePack.`);
  };
  const values: Value[] = [];
  while (at < bytes.length) values.push(value());
  return print(values.length === 1 ? values[0] : values);
}

/**
 * A Protobuf message without its schema, like `protoc --decode_raw`: fields by number, a repeated field as a list.
 * Varints print unsigned, fixed32/fixed64 as unsigned integers. A length-delimited field prints as text when it is
 * readable text, else as a nested message when it parses as one, else as hex bytes. Throws when it isn't Protobuf.
 */
export function decodeProtobuf(bytes: Uint8Array): string {
  const message = parseMessage(bytes);
  if (!message) throw new Error("This isn't a Protobuf message.");
  return print(message);
}

function parseMessage(bytes: Uint8Array): Map<string, Value> | null {
  // Only a repeated field makes a list: no single value is one.
  const add = (fields: Map<string, Value>, field: number, value: Value) => {
    const existing = fields.get(String(field));
    if (existing === undefined) fields.set(String(field), value);
    else if (Array.isArray(existing)) existing.push(value);
    else fields.set(String(field), [existing, value]);
  };
  let at = 0;
  const varint = (): bigint | null => {
    let result = 0n;
    for (let shift = 0n; shift < 70n; shift += 7n) {
      if (at >= bytes.length) return null;
      const byte = bytes[at++];
      result |= BigInt(byte & 0x7f) << shift;
      if (!(byte & 0x80)) return result;
    }
    return null;
  };
  const small = (value: bigint): number | bigint => value <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(value) : value;
  // Groups (deprecated) nest until their end tag: `group` is the field number awaiting one.
  const parse = (fields: Map<string, Value>, group: number | null): boolean => {
    while (at < bytes.length) {
      const key = varint();
      if (key === null) return false;
      const field = Number(key >> 3n);
      const wire = Number(key & 7n);
      if (field < 1 || field > 536870911) return false;
      if (wire === 0) {
        const value = varint();
        if (value === null) return false;
        add(fields, field, small(value));
      } else if (wire === 1 || wire === 5) {
        const size = wire === 1 ? 8 : 4;
        if (at + size > bytes.length) return false;
        const view = new DataView(bytes.buffer, bytes.byteOffset + at, size);
        add(fields, field, size === 8 ? small(view.getBigUint64(0, true)) : view.getUint32(0, true));
        at += size;
      } else if (wire === 2) {
        const length = varint();
        if (length === null || at + Number(length) > bytes.length) return false;
        add(fields, field, delimited(bytes.subarray(at, at + Number(length))));
        at += Number(length);
      } else if (wire === 3) {
        const inner = new Map<string, Value>();
        if (!parse(inner, field)) return false;
        add(fields, field, inner);
      } else if (wire === 4) {
        return group === field;
      } else return false;
    }
    return group === null;
  };
  const fields = new Map<string, Value>();
  return parse(fields, null) && fields.size ? fields : null;
}

/**
 * Plain text (no control characters) stays text, since short text often parses as a message too ("hi" is field 13).
 * Otherwise a message when it parses as one: a nested message whose first field is #1 text starts with "\n", so text
 * with line breaks or tabs comes only after that. Then hex.
 */
function delimited(bytes: Uint8Array): Value {
  if (!bytes.length) return "";
  let text: string | null = null;
  try { text = new TextDecoder("utf-8", { fatal: true }).decode(bytes); } catch { /* not UTF-8 */ }
  if (text !== null && !/[\u0000-\u001f\u007f]/.test(text)) return text;
  const message = parseMessage(bytes);
  if (message) return message;
  return text !== null && !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(text) ? text : hex(bytes);
}

export interface ArchiveEntry {
  name: string;
  /** Uncompressed size in bytes. */
  size: number;
  modified: Date | null;
  directory: boolean;
}

/** Archive contents read past this many bytes of gzip output are left out (a decompression bomb stays bounded). */
export const GUNZIP_LIMIT = 256 * 1024 * 1024;

/** Lists a zip, tar, or gzip archive (a .tar.gz lists its tar; any other gzip lists the one file inside). */
export async function listArchive(bytes: Uint8Array): Promise<{ entries: ArchiveEntry[]; complete: boolean }> {
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) return { entries: listZip(bytes), complete: true };
  if (bytes[0] === 0x1f && bytes[1] === 0x8b) {
    const { data, complete } = await gunzip(bytes);
    if (ascii(data.subarray(257, 262)) === "ustar") return { entries: listTar(data), complete };
    return { entries: [{ name: gzipName(bytes) ?? "(compressed file)", size: data.length, modified: gzipTime(bytes), directory: false }], complete };
  }
  return { entries: listTar(bytes), complete: true };
}

async function gunzip(bytes: Uint8Array): Promise<{ data: Uint8Array; complete: boolean }> {
  const reader = new Blob([bytes as BlobPart]).stream().pipeThrough(new DecompressionStream("gzip")).getReader();
  const parts: Uint8Array[] = [];
  let length = 0;
  for (;;) {
    const chunk = await reader.read().catch(() => null); // a cut-off stream: list what was read
    if (!chunk || chunk.done) break;
    parts.push(chunk.value);
    length += chunk.value.length;
    if (length >= GUNZIP_LIMIT) {
      void reader.cancel();
      return { data: join(parts, length), complete: false };
    }
  }
  return { data: join(parts, length), complete: true };
}

function join(parts: Uint8Array[], length: number): Uint8Array {
  const data = new Uint8Array(length);
  let at = 0;
  for (const part of parts) { data.set(part, at); at += part.length; }
  return data;
}

/** The FNAME field of a gzip header, when present. */
function gzipName(bytes: Uint8Array): string | null {
  const flags = bytes[3];
  if (!(flags & 8)) return null;
  let at = 10;
  if (flags & 4) at += 2 + (bytes[10] | (bytes[11] << 8)); // FEXTRA
  const end = bytes.indexOf(0, at);
  return end > at ? new TextDecoder("latin1").decode(bytes.subarray(at, end)) : null;
}

function gzipTime(bytes: Uint8Array): Date | null {
  const seconds = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(4, true);
  return seconds ? new Date(seconds * 1000) : null;
}

/** A zip's central directory, ZIP64 included. Throws when the end of the archive isn't in `bytes`. */
export function listZip(bytes: Uint8Array): ArchiveEntry[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = -1;
  for (let at = bytes.length - 22; at >= Math.max(0, bytes.length - 22 - 65535); at--) {
    if (view.getUint32(at, true) === 0x06054b50) { end = at; break; }
  }
  if (end < 0) throw new Error("The end of this zip isn't in the bytes read, so its contents can't be listed.");
  let count = view.getUint16(end + 10, true);
  let offset = view.getUint32(end + 16, true);
  if ((count === 0xffff || offset === 0xffffffff) && end >= 20 && view.getUint32(end - 20, true) === 0x07064b50) {
    const zip64 = Number(view.getBigUint64(end - 20 + 8, true));
    if (zip64 + 56 <= bytes.length && view.getUint32(zip64, true) === 0x06064b50) {
      count = Number(view.getBigUint64(zip64 + 32, true));
      offset = Number(view.getBigUint64(zip64 + 48, true));
    }
  }
  const entries: ArchiveEntry[] = [];
  let at = offset;
  for (let index = 0; index < count; index++) {
    if (at + 46 > bytes.length || view.getUint32(at, true) !== 0x02014b50) throw new Error("This zip's directory is damaged.");
    const flags = view.getUint16(at + 8, true);
    const [time, date] = [view.getUint16(at + 12, true), view.getUint16(at + 14, true)];
    let size = view.getUint32(at + 24, true);
    const [nameLength, extraLength, commentLength] = [view.getUint16(at + 28, true), view.getUint16(at + 30, true), view.getUint16(at + 32, true)];
    const nameBytes = bytes.subarray(at + 46, at + 46 + nameLength);
    const name = new TextDecoder(flags & 0x800 ? "utf-8" : "latin1").decode(nameBytes);
    if (size === 0xffffffff) {
      // ZIP64 extra field: the uncompressed size comes first.
      for (let extra = at + 46 + nameLength; extra + 4 <= at + 46 + nameLength + extraLength;) {
        const [id, length] = [view.getUint16(extra, true), view.getUint16(extra + 2, true)];
        if (id === 1 && length >= 8) { size = Number(view.getBigUint64(extra + 4, true)); break; }
        extra += 4 + length;
      }
    }
    const modified = date ? new Date((date >> 9) + 1980, ((date >> 5) & 15) - 1, date & 31, time >> 11, (time >> 5) & 63, (time & 31) * 2) : null;
    entries.push({ name, size, modified, directory: name.endsWith("/") });
    at += 46 + nameLength + extraLength + commentLength;
  }
  return entries;
}

/** A tar's entries, ustar and GNU/PAX long names included. Stops at the end marker or the end of `bytes`. */
export function listTar(bytes: Uint8Array): ArchiveEntry[] {
  const entries: ArchiveEntry[] = [];
  const field = (at: number, length: number) => {
    const part = bytes.subarray(at, at + length);
    const end = part.indexOf(0);
    return new TextDecoder().decode(end < 0 ? part : part.subarray(0, end));
  };
  const octal = (at: number, length: number) => {
    if (bytes[at] & 0x80) { // base-256, for sizes past 8 GB
      let value = 0;
      for (let index = 1; index < length; index++) value = value * 256 + bytes[at + index];
      return value;
    }
    return parseInt(field(at, length).trim() || "0", 8);
  };
  let longName: string | null = null;
  for (let at = 0; at + 512 <= bytes.length;) {
    if (bytes.subarray(at, at + 512).every((byte) => byte === 0)) break;
    const size = octal(at + 124, 12);
    const type = String.fromCharCode(bytes[at + 156] || 48);
    const data = at + 512;
    if (type === "L") longName = field(data, size);
    else if (type === "x") {
      const path = /(?:^|\n)\d+ path=([^\n]*)\n/.exec(field(data, size));
      if (path) longName = path[1];
    } else if (type !== "g") {
      const prefix = ascii(bytes.subarray(at + 257, at + 262)) === "ustar" ? field(at + 345, 155) : "";
      const name = longName ?? (prefix ? `${prefix}/${field(at, 100)}` : field(at, 100));
      const seconds = octal(at + 136, 12);
      entries.push({ name, size: type === "5" ? 0 : size, modified: seconds ? new Date(seconds * 1000) : null, directory: type === "5" || name.endsWith("/") });
      longName = null;
    }
    at = data + Math.ceil(size / 512) * 512;
  }
  return entries;
}
