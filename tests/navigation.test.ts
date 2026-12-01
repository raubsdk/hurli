import { expect, test } from "bun:test";
import { findFiles } from "../src/app/Workbench/findFiles";

const file = (path: string) => ({ path: `/c/${path}`, name: path.split("/").pop()!, isDirectory: false });
const directories = {
  "/c": [{ path: "/c/users", name: "users", isDirectory: true }, file("login.hurl"), file("dev.env")],
  "/c/users": [file("users/get-user.hurl"), file("users/list.hurl"), file("users/login-admin.hurl")],
};
const names = (query: string) => findFiles(directories, "/c", query).map((match) => match.id.slice(3));

test("Open file by name ranks name prefix, name, path, then characters in order", () => {
  expect(names("login")).toEqual(["login.hurl", "users/login-admin.hurl"]);
  expect(names("admin")).toEqual(["users/login-admin.hurl"]);
  expect(names("users/")).toEqual(["users/list.hurl", "users/get-user.hurl", "users/login-admin.hurl"]);
  expect(names("usgt")).toEqual(["users/get-user.hurl"]);
  expect(names("LIST")).toEqual(["users/list.hurl"]);
  expect(names("zzz")).toEqual([]);
  expect(findFiles(directories, "/c", "get")[0]).toMatchObject({ label: "get-user.hurl", detail: "users" });
  expect(names("")).toHaveLength(5); // every file, folders left out
});

test("S6.4 budget: under 50 ms per keystroke over 2,000 files, and at most 50 listed", () => {
  const large: Record<string, ReturnType<typeof file>[]> = {};
  for (let folder = 0; folder < 200; folder++) {
    large[`/c/area-${folder % 8}/folder-${folder}`] = Array.from({ length: 10 }, (_, f) => file(`area-${folder % 8}/folder-${folder}/request-${f}.hurl`));
  }
  const times = ["r", "re", "req", "request-7", "f12r3", "zz"].map((query) => {
    const start = performance.now();
    const found = findFiles(large, "/c", query);
    expect(found.length).toBeLessThanOrEqual(50);
    return performance.now() - start;
  });
  expect(Math.max(...times)).toBeLessThan(50);
});
