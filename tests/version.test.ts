import { expect, test } from "bun:test";
import { bump } from "../scripts/version";

test("a version bump resets the parts after the one bumped", () => {
  expect(bump("0.3.9", "patch")).toBe("0.3.10");
  expect(bump("0.3.9", "minor")).toBe("0.4.0");
  expect(bump("0.3.9", "major")).toBe("1.0.0");
  expect(() => bump("v0.3", "patch")).toThrow("isn't a major.minor.patch version");
});
