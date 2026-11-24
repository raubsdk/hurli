import { expect, test } from "bun:test";
import { environmentFileKind, isEditableName } from "../src/app/Environments/names";

test("environment file names match the Rust rules", () => {
  expect(environmentFileKind(".env.production")).toBe("variables");
  expect(environmentFileKind("local.env")).toBe("variables");
  expect(environmentFileKind(".env")).toBe("variables");
  expect(environmentFileKind(".env.secrets")).toBe("secrets");
  expect(environmentFileKind("secrets.env")).toBe("secrets");
  expect(environmentFileKind(".env.secrets.production")).toBe("secrets");
  expect(environmentFileKind("production.secrets.env")).toBe("secrets");
  for (const name of ["request.hurl", ".env.", ".envrc", "env", "..env", ".env..x", "a:b.env"]) expect(environmentFileKind(name)).toBeNull();
  expect(isEditableName("a.hurl") && isEditableName(".env.local") && isEditableName("staging.env")).toBe(true);
  for (const name of [".hidden.hurl", "a.txt", " a.hurl", "a/b.hurl", ".env.", ""]) expect(isEditableName(name)).toBe(false);
});
