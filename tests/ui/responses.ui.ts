import { test, expect, open, calls, run } from "./fixtures";
import type { Page } from "@playwright/test";

const send = async (page: Page, source = "GET https://example.com") => {
  await page.getByRole("textbox", { name: "Untitled source" }).click();
  await page.keyboard.type(source);
  await page.getByRole("button", { name: /^Send/ }).click();
  await expect(page.getByRole("region", { name: "Response" }).getByText(/^200 · 5 ms/)).toBeVisible();
};
const sent = async (page: Page, command: string) => (await calls(page)).filter(([name]) => name === command).map(([, args]) => args);

test("Send runs the editor's text and shows the JSON response formatted", async ({ page }) => {
  const json = '{"a":1,"b":[true]}';
  await open(page, { results: { run_hurl: run("https://example.com/", { headers: { "Content-Type": "application/json" }, size: json.length }) }, bodies: { "store/a": json } });
  await send(page);
  expect((await sent(page, "run_hurl"))[0].source).toBe("GET https://example.com");
  await expect(page.getByRole("textbox", { name: "Response body" })).toContainText('"a": 1,');
});

test("a compressed body shows decoded, and Save offers it decoded or as received", async ({ page }) => {
  const json = '{"hello": "world"}';
  await open(page, {
    results: { save_body: true, run_hurl: run("https://httpbin.org/brotli", { headers: { "Content-Type": "application/json", "Content-Encoding": "br" }, size: 12, decoded: { body: "store/a.decoded", encoding: "br", size: json.length, complete: true } }) },
    bodies: { "store/a.decoded": json },
  });
  await send(page);
  await expect(page.getByText("decoded from br, 18 B")).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Response body" })).toContainText('"hello": "world"');
  for (const [item, name, encoding] of [["Save decoded body", "brotli.json", "br"], ["Save as received (br)", "brotli.json.br", null]] as const) {
    await page.getByRole("button", { name: "Save body" }).click();
    await page.getByRole("menuitem", { name: item }).click();
    await expect.poll(async () => (await sent(page, "save_body")).at(-1)).toMatchObject({ body: "store/a", name, encoding });
  }
});

test("a binary body shows as hex: select with the keyboard, find hex bytes, and say when there's no match", async ({ page }) => {
  const bytes = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  await open(page, { results: { run_hurl: run("https://example.com/blob", { headers: { "Content-Type": "application/octet-stream" }, size: bytes.length, binary: true }) }, bodies: { "store/a": bytes } });
  await send(page);
  const view = page.getByRole("region", { name: "Response bytes" });
  const status = page.getByText(/^Offset 0x/);
  await expect(status).toHaveText("Offset 0x00000000 · 89");
  await view.focus();
  await page.keyboard.press("Shift+ArrowRight");
  await expect(status).toHaveText("Offset 0x00000001 · 50 · 2 bytes selected");
  await page.keyboard.press("ControlOrMeta+f");
  const find = page.getByRole("textbox", { name: "Find bytes" });
  await find.fill("4e 47");
  await find.press("Enter");
  await expect(status).toHaveText("Offset 0x00000003 · 47 · 2 bytes selected");
  await find.fill("ff ff");
  await find.press("Enter");
  await expect(page.getByText("No match")).toBeVisible();
});

test("the hex view reaches the last row of a 64 MB body", async ({ page }) => {
  test.setTimeout(90_000);
  const size = 64 * 1024 * 1024;
  await open(page, { results: { run_hurl: run("https://example.com/big", { headers: { "Content-Type": "application/octet-stream" }, size, binary: true }) }, bodies: { "store/a": { size } as never } });
  await send(page);
  const view = page.getByRole("region", { name: "Response bytes" });
  await expect(view).toBeVisible({ timeout: 60_000 });
  await view.focus();
  await page.keyboard.press("ControlOrMeta+End");
  await expect(page.getByText(/^Offset 0x/)).toHaveText("Offset 0x03ffffff · ff");
  await expect(view.getByText("03fffff0")).toBeInViewport();
  await expect(page.getByText(/^Showing the first/)).toHaveCount(0);
});

test("an image previews, and Hex is the other view", async ({ page }) => {
  const png = [...Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64")];
  await open(page, { results: { run_hurl: run("https://example.com/pixel.png", { headers: { "Content-Type": "image/png" }, size: png.length, binary: true }) }, bodies: { "store/a": png } });
  await send(page);
  await expect(page.getByRole("img", { name: "Image response, image/png" })).toBeVisible();
  await page.getByRole("button", { name: "Body formatting" }).click();
  await page.getByRole("option", { name: "Hex" }).click();
  await expect(page.getByRole("region", { name: "Response bytes" })).toBeVisible();
});

test("a relative link in rendered HTML opens against the request's URL", async ({ page }) => {
  const html = '<p><a href="/docs">Docs</a> <a href="#end">End</a></p><p id="end">end</p>';
  await open(page, { results: { run_hurl: run("https://api.example.com/v1/users", { headers: { "Content-Type": "text/html" }, size: html.length }) }, bodies: { "store/a": html } });
  await send(page);
  // WebKit runs no listeners in the sandboxed frame, so the link loads a blank page that tells Hurli what to open.
  const frame = page.frameLocator('iframe[title="Rendered HTML response"]');
  await frame.getByRole("link", { name: "Docs" }).click();
  await expect.poll(() => sent(page, "plugin:opener|open_url")).toEqual([expect.objectContaining({ url: "https://api.example.com/docs" })]);
  // The response comes back, and a #fragment link scrolls within it rather than opening anything.
  await frame.getByRole("link", { name: "End" }).click();
  await expect(frame.getByRole("link", { name: "Docs" })).toBeAttached();
  expect(await page.locator('iframe[title="Rendered HTML response"]').evaluate((element: HTMLIFrameElement) => element.contentWindow!.location.href)).toBe("about:srcdoc#end");
  expect(await sent(page, "plugin:opener|open_url")).toHaveLength(1);
});

test("the response pane expands to the window and Escape puts it back", async ({ page }) => {
  await open(page);
  const pane = page.getByRole("region", { name: "Response" });
  await page.getByRole("button", { name: "Expand response panel" }).click();
  await expect(pane).toHaveAttribute("data-expanded", "true");
  await page.keyboard.press("Escape");
  await expect(pane).not.toHaveAttribute("data-expanded");
});

test("a PDF previews its pages (a replaced load's abort doesn't win over the one that finished)", async ({ page }) => {
  // One blank page; pdf.js rebuilds the missing cross-reference table, as it would for a real file.
  const pdf = "%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 100]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n";
  await open(page, { results: { run_hurl: run("https://example.com/a.pdf", { headers: { "Content-Type": "application/pdf" }, size: pdf.length, binary: true }) }, bodies: { "store/a": pdf } });
  await send(page);
  await expect(page.getByRole("img", { name: "Page 1 of 1" })).toBeVisible();
  await expect(page.getByText("can't be shown")).toHaveCount(0);
});

test("switching response tabs doesn't move them: the Body tab's tools sit to their left", async ({ page }) => {
  const json = '{"a":1}';
  await open(page, { results: { run_hurl: run("https://example.com/", { headers: { "Content-Type": "application/json" }, size: json.length }) }, bodies: { "store/a": json } });
  await send(page);
  const tabs = page.getByRole("tablist", { name: "Response view" });
  const at = async () => (await tabs.boundingBox())!.x;
  const onBody = await at();
  await expect(page.getByRole("button", { name: "Find in response" })).toBeVisible();
  for (const name of ["Headers", "Timing", "Tests", "Body"]) {
    await page.getByRole("tab", { name }).click();
    expect(await at()).toBe(onBody);
  }
  const find = (await page.getByRole("button", { name: "Find in response" }).boundingBox())!;
  expect(find.x + find.width).toBeLessThanOrEqual(onBody);
});
