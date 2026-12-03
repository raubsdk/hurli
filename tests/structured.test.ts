import { expect, test } from "bun:test";
import { decodeMsgpack, decodeProtobuf, listArchive, sniff } from "../src/app/Execution/structured";

const bytes = (...parts: (number[] | string)[]) => new Uint8Array(parts.flatMap((part) => typeof part === "string" ? [...new TextEncoder().encode(part)] : part));

test("MessagePack decodes to JSON text, big integers exact", () => {
  // {"a": 1, "b": [true, null, "x"], "n": -1, "big": 2^64 - 1}
  const message = bytes([0x84, 0xa1], "a", [0x01, 0xa1], "b", [0x93, 0xc3, 0xc0, 0xa1], "x", [0xa1], "n", [0xff, 0xa3], "big", [0xcf, 255, 255, 255, 255, 255, 255, 255, 255]);
  const text = decodeMsgpack(message);
  expect(text).toContain('"big": 18446744073709551615');
  expect(JSON.parse(text.replace("18446744073709551615", "0"))).toEqual({ a: 1, b: [true, null, "x"], n: -1, big: 0 });
  expect(JSON.parse(decodeMsgpack(bytes([0x01, 0x02])))).toEqual([1, 2]); // a stream of values
  expect(() => decodeMsgpack(bytes([0x92, 0x01]))).toThrow("ends early");
});

test("Protobuf decodes without a schema: numbers, text, nested messages, repeated fields", () => {
  const message = bytes([0x08, 0x96, 0x01, 0x12, 0x07], "testing", [0x1a, 0x03, 0x08, 0x96, 0x01, 0x20, 0x01, 0x20, 0x02, 0x2a, 0x02, 0xff, 0x00]);
  expect(JSON.parse(decodeProtobuf(message))).toEqual({ 1: 150, 2: "testing", 3: { 1: 150 }, 4: [1, 2], 5: "ff 00" });
  expect(JSON.parse(decodeProtobuf(bytes([0x12, 0x02], "hi")))).toEqual({ 2: "hi" }); // text, not a message that happens to parse
  // A nested message whose first field is #1 text starts with "\n": still a message. Multi-line text stays text.
  expect(JSON.parse(decodeProtobuf(bytes([0x1a, 0x0b, 0x0a, 0x09], "Arlington")))).toEqual({ 3: { 1: "Arlington" } });
  expect(JSON.parse(decodeProtobuf(bytes([0x12, 0x05], "a\nb c")))).toEqual({ 2: "a\nb c" });
  expect(() => decodeProtobuf(bytes([0x00, 0x01]))).toThrow("isn't a Protobuf message");
});

/** A one-file zip, stored (not compressed). */
function zip(name: string, content: string): Uint8Array {
  const [file, data] = [new TextEncoder().encode(name), new TextEncoder().encode(content)];
  const u16 = (value: number) => [value & 255, value >> 8];
  const u32 = (value: number) => [value & 255, (value >> 8) & 255, (value >> 16) & 255, value >>> 24];
  const date = u16(((2026 - 1980) << 9) | (12 << 5) | 3);
  const local = [...u32(0x04034b50), ...u16(20), ...u16(0x800), ...u16(0), ...u16(0), ...date, ...u32(0), ...u32(data.length), ...u32(data.length), ...u16(file.length), ...u16(0), ...file, ...data];
  const central = [...u32(0x02014b50), ...u16(20), ...u16(20), ...u16(0x800), ...u16(0), ...u16(0), ...date, ...u32(0), ...u32(data.length), ...u32(data.length), ...u16(file.length), ...u16(0), ...u16(0), ...u16(0), ...u16(0), ...u32(0), ...u32(0), ...file];
  const end = [...u32(0x06054b50), ...u16(0), ...u16(0), ...u16(1), ...u16(1), ...u32(central.length), ...u32(local.length), ...u16(0)];
  return new Uint8Array([...local, ...central, ...end]);
}

/** A tar of one file under a folder, ustar format. */
function tar(name: string, content: string): Uint8Array {
  const header = new Uint8Array(512);
  const put = (at: number, text: string) => header.set(new TextEncoder().encode(text), at);
  put(0, name);
  put(124, content.length.toString(8).padStart(11, "0"));
  put(136, (1_700_000_000).toString(8).padStart(11, "0"));
  put(156, "0");
  put(257, "ustar\u000000");
  const data = new Uint8Array(512);
  data.set(new TextEncoder().encode(content));
  return new Uint8Array([...header, ...data, ...new Uint8Array(1024)]);
}

test("archives list their entries: zip, tar, tar.gz and a lone gzip file", async () => {
  const listed = async (archive: Uint8Array) => (await listArchive(archive)).entries.map(({ name, size, directory }) => ({ name, size, directory }));
  const zipped = zip("café/a.txt", "hello");
  expect(sniff(zipped, "application/octet-stream")).toBe("archive");
  expect(await listed(zipped)).toEqual([{ name: "café/a.txt", size: 5, directory: false }]);
  expect((await listArchive(zipped)).entries[0].modified?.getFullYear()).toBe(2026);
  await expect(listArchive(zipped.subarray(0, 20))).rejects.toThrow("can't be listed"); // the end of the zip wasn't read

  const archive = tar("folder/b.json", "{}");
  expect(sniff(archive, "")).toBe("archive");
  expect(await listed(archive)).toEqual([{ name: "folder/b.json", size: 2, directory: false }]);
  expect((await listArchive(archive)).entries[0].modified).toEqual(new Date(1_700_000_000_000));
  expect(await listed(Bun.gzipSync(archive))).toEqual([{ name: "folder/b.json", size: 2, directory: false }]);
  expect(await listed(Bun.gzipSync(new TextEncoder().encode("plain")))).toEqual([{ name: "(compressed file)", size: 5, directory: false }]);
});

test("sniffing: signatures first, then Content-Type for Protobuf and MessagePack", () => {
  expect(sniff(bytes("%PDF-1.7\n"), "application/octet-stream")).toBe("pdf");
  expect(sniff(bytes([1, 2, 3]), "application/x-protobuf")).toBe("protobuf");
  expect(sniff(bytes([1, 2, 3]), "application/vnd.google.protobuf; proto=x.Y")).toBe("protobuf");
  expect(sniff(bytes([1, 2, 3]), "application/msgpack")).toBe("msgpack");
  expect(sniff(bytes([1, 2, 3]), "application/octet-stream")).toBeNull();
});
