import { expect, test } from "bun:test";
import { MAX_SCROLL, findBytes, needle, scrollScale, toHex } from "../src/app/Execution/hex";
import { viewed } from "../src/app/Execution/useBody";

const bytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x00, 0x50, 0x4e, 0x47]);

test("Find reads hex pairs with any spacing, or UTF-8 text; half a byte names nothing", () => {
  expect(needle("50 4E47", "hex")).toEqual(new Uint8Array([0x50, 0x4e, 0x47]));
  expect(needle("504", "hex")).toBeNull();
  expect(needle("zz", "hex")).toBeNull();
  expect(needle("PNG", "text")).toEqual(new Uint8Array([0x50, 0x4e, 0x47]));
  expect(needle("é", "text")).toEqual(new Uint8Array([0xc3, 0xa9]));
});

test("Find goes forward or back from a position and wraps around", () => {
  const png = needle("PNG", "text")!;
  expect(findBytes(bytes, png, 0)).toBe(1);
  expect(findBytes(bytes, png, 2)).toBe(5);
  expect(findBytes(bytes, png, 6)).toBe(1);
  expect(findBytes(bytes, png, 4, true)).toBe(1);
  expect(findBytes(bytes, png, 0, true)).toBe(5);
  expect(findBytes(bytes, png, -1, true)).toBe(5);
  expect(findBytes(bytes, new Uint8Array([0xff]), 0)).toBe(-1);
  expect(findBytes(new Uint8Array([1]), png, 0)).toBe(-1);
  // The first byte recurs, but the rest never follows it.
  expect(findBytes(bytes, new Uint8Array([0x50, 0x47]), 0)).toBe(-1);
  expect(findBytes(bytes, new Uint8Array([0x50, 0x47]), 7, true)).toBe(-1);
});

test("the scroll range stays under the browser's limit and still reaches the last row", () => {
  expect(scrollScale(20_000, 400)).toEqual({ height: 20_000, ratio: 1 });
  const content = (64 * 1024 * 1024 / 16) * 20; // 64 MB of 16-byte, 20 px rows
  const { height, ratio } = scrollScale(content, 400);
  expect(height).toBe(MAX_SCROLL);
  // Scrolled to the end, the view's top is exactly one viewport above the last row's bottom.
  expect((height - 400) * ratio).toBeCloseTo(content - 400);
  expect(scrollScale(100, 400)).toEqual({ height: 100, ratio: 1 });
});

test("a selection copies as space-separated hex", () => {
  expect(toHex(bytes.subarray(0, 5))).toBe("89 50 4e 47 00");
});

test("the viewer reads the decoded copy when Rust undid a Content-Encoding", () => {
  const response = { status: 200, headers: [], body: "store/a", size: 40, binary: false, decoded: null, undecoded: null };
  expect(viewed(response)).toEqual({ path: "store/a", size: 40, whole: true });
  expect(viewed({ ...response, decoded: { body: "store/a.decoded", encoding: "br", size: 120, complete: false } })).toEqual({ path: "store/a.decoded", size: 120, whole: false });
});
