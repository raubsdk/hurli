import { test, expect, open, calls } from "./fixtures";
import type { Page } from "@playwright/test";

const folder = {
  files: { "/c/a.hurl": "GET https://example.com\n" },
  results: { "plugin:dialog|open": "/c", list_environments: [], scan_collection: { "/c": [{ path: "/c/a.hurl", name: "a.hurl", isDirectory: false }] } },
};
const row = (page: Page) => page.getByRole("navigation", { name: "Collection files" }).getByRole("button", { name: "a.hurl", exact: true });
const sent = async (page: Page, command: string) => (await calls(page)).filter(([name]) => name === command).map(([, args]) => args);

const openFolder = async (page: Page, scan: Record<string, unknown> = folder.results.scan_collection) => {
  await open(page, { ...folder, results: { ...folder.results, scan_collection: scan } });
  await page.getByRole("button", { name: "Open folder" }).click();
  await expect(row(page)).toBeVisible();
};
test.beforeEach(async ({ page }, info) => { if (!info.title.startsWith("dragging")) await openFolder(page); });

test("F2 renames a file in place: the name is selected, a bare name keeps .hurl, Enter renames", async ({ page }) => {
  await row(page).click();
  await page.keyboard.press("F2");
  const field = page.getByRole("textbox", { name: "Filename" });
  await expect(field).toBeFocused();
  await page.keyboard.type("renamed");
  await page.keyboard.press("Enter");
  await expect.poll(() => sent(page, "move_document")).toEqual([expect.objectContaining({ path: "/c/a.hurl", directory: "/c", name: "renamed.hurl" })]);
});

test("Escape leaves a rename without renaming", async ({ page }) => {
  await row(page).click();
  await page.keyboard.press("F2");
  await page.keyboard.type("renamed");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("textbox", { name: "Filename" })).toHaveCount(0);
  expect(await sent(page, "move_document")).toEqual([]);
});

test("New environment asks for a name after .env. and creates it at the root", async ({ page }) => {
  await row(page).click({ button: "right" });
  await page.getByRole("menuitem", { name: "New environment" }).click();
  const field = page.getByRole("textbox", { name: "New environment filename" });
  await expect(field).toBeFocused();
  await expect(field).toHaveValue(".env.");
  await page.keyboard.type("staging");
  await page.keyboard.press("Enter");
  await expect.poll(() => sent(page, "create_document")).toEqual([{ directory: "/c", name: ".env.staging" }]);
});

test("each file is one button, with no unnamed wrapper around it or extra Tab stop", async ({ page }) => {
  const files = page.getByRole("navigation", { name: "Collection files" });
  await expect(files.getByRole("button")).toHaveCount(1);
  await expect(files.locator(':is([tabindex="0"], [role="button"]):not(button)')).toHaveCount(0);
});

test("dragging a file onto a folder moves it there", async ({ page }) => {
  await openFolder(page, { "/c": [{ path: "/c/sub", name: "sub", isDirectory: true }, { path: "/c/a.hurl", name: "a.hurl", isDirectory: false }], "/c/sub": [] });
  const from = await row(page).boundingBox();
  const to = await page.getByRole("navigation", { name: "Collection files" }).getByRole("button", { name: "sub" }).boundingBox();
  await page.mouse.move(from!.x + 20, from!.y + from!.height / 2);
  await page.mouse.down();
  await page.mouse.move(from!.x + 30, from!.y + from!.height / 2, { steps: 5 }); // past the 4px activation distance
  await page.mouse.move(to!.x + 20, to!.y + to!.height / 2, { steps: 10 });
  // Over a closed folder the tree shows where the file will land, indented under it; drop once it's there.
  await expect(page.locator(".file-tree-silhouette.ml-4")).toBeVisible();
  await page.mouse.up();
  await expect.poll(() => sent(page, "move_document")).toEqual([expect.objectContaining({ path: "/c/a.hurl", directory: "/c/sub" })]);
});
