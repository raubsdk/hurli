import { test, expect, open, calls, run, type Native } from "./fixtures";
import type { Page } from "@playwright/test";

/** Opens an untitled tab holding `source`, shown in Visual. */
async function start(page: Page, source: string, native: Native = {}) {
  await open(page, native);
  await page.getByRole("textbox", { name: "Untitled source" }).click();
  await page.keyboard.insertText(source); // not type(): Enter would auto-indent
  await page.getByRole("button", { name: "Visual", exact: true }).click();
  await expect(page.getByRole("button", { name: "Request 1 method" })).toBeVisible();
}

const sent = async (page: Page, command: string) => (await calls(page)).filter(([name]) => name === command).map(([, args]) => args);

/** The document's text as the app sends it: press Send and read run_hurl's source, without leaving Visual. */
async function source(page: Page): Promise<string> {
  const before = (await sent(page, "run_hurl")).length;
  await page.getByRole("button", { name: /^Send/ }).click();
  await expect.poll(async () => (await sent(page, "run_hurl")).length).toBe(before + 1);
  return (await sent(page, "run_hurl")).at(-1)!.source as string;
}

/** Edits apply asynchronously, so poll until the source reads `text`. */
const expectSource = (page: Page, text: string) => expect.poll(() => source(page)).toBe(text);


test("method, URL and a header value edit only their own spans; a trailing comment stays", async ({ page }) => {
  await start(page, "GET https://example.com/a\nAccept: text/plain # keep\n");
  await page.getByRole("button", { name: "Request 1 method" }).click();
  await page.getByRole("option", { name: "POST" }).click();
  await page.getByRole("combobox", { name: "Request 1 URL" }).fill("https://example.com/b");
  await page.getByRole("combobox", { name: "header 1 value" }).fill("application/json");
  await expectSource(page, "POST https://example.com/b\nAccept: application/json # keep\n");
});

test("a new header is added with Enter, and its toggle comments it out with #~ and back", async ({ page }) => {
  await start(page, "GET https://example.com\n");
  await page.getByRole("combobox", { name: "New header name" }).fill("X-Id");
  await page.getByRole("combobox", { name: "New header value" }).fill("7");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("combobox", { name: "header 1 name" })).toHaveValue("X-Id");
  await expectSource(page, "GET https://example.com\nX-Id: 7\n");
  await page.getByRole("checkbox", { name: "Disable header X-Id" }).click();
  await expectSource(page, "GET https://example.com\n#~ X-Id: 7\n");
  await page.getByRole("checkbox", { name: "Enable header X-Id" }).click();
  await expectSource(page, "GET https://example.com\nX-Id: 7\n");
});

test("Add request appends a card with its URL focused; Delete request takes it out again", async ({ page }) => {
  const original = "GET https://example.com/one\n";
  await start(page, original);
  await page.getByRole("button", { name: "Add request" }).click();
  const url = page.getByRole("combobox", { name: "Request 2 URL" });
  await expect(url).toBeFocused();
  await url.fill("https://example.com/two");
  await expectSource(page, "GET https://example.com/one\n\nGET https://example.com/two\n");
  await page.getByRole("button", { name: "Delete request 2" }).click();
  await expectSource(page, original);
});

test("a body typed as Text is fenced, and switching to JSON changes only the fence word", async ({ page }) => {
  await start(page, "POST https://example.com\n");
  await page.getByRole("tab", { name: "Body" }).click();
  await page.getByRole("button", { name: "Request 1 body type" }).click();
  await page.getByRole("option", { name: "Text" }).click();
  await page.getByRole("textbox", { name: "Request 1 body" }).click();
  await page.keyboard.insertText("hello");
  await expectSource(page, "POST https://example.com\n```\nhello\n```\n");
  await page.getByRole("button", { name: "Request 1 body type" }).click();
  await page.getByRole("option", { name: "JSON" }).click();
  await expectSource(page, "POST https://example.com\n```json\nhello\n```\n");
});

test("a request with a syntax error is read-only; the others stay editable", async ({ page }) => {
  await start(page, "GET https://example.com/one\nHTTP ?01\n\nGET https://example.com/two\n");
  await expect(page.getByText("This request has a syntax error. Fix it in Raw.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Request 1 method" })).toBeDisabled();
  await expect(page.getByRole("combobox", { name: "Request 2 URL" })).toBeEditable();
});

test("a half-typed header survives its card scrolling out of view and back", async ({ page }) => {
  const requests = Array.from({ length: 30 }, (_, n) => `GET https://example.com/${n + 1}\n`).join("\n");
  await start(page, requests);
  const draft = page.getByRole("combobox", { name: "New header name" }).first();
  await draft.fill("X-Half");
  await draft.blur(); // a focused card stays mounted on purpose; this is about one that unmounts
  const editor = page.locator(".visual-editor");
  await editor.evaluate((element) => { element.scrollTop = element.scrollHeight; });
  await expect(page.getByRole("combobox", { name: "Request 1 URL" })).toHaveCount(0);
  await editor.evaluate((element) => { element.scrollTop = 0; });
  await expect(page.getByRole("combobox", { name: "New header name" }).first()).toHaveValue("X-Half");
  await expectSource(page, requests);
});

test("a card's tab and half-typed header survive switching to Raw and back", async ({ page }) => {
  await start(page, "GET https://example.com\n");
  await page.getByRole("combobox", { name: "New header name" }).fill("X-Half");
  await page.getByRole("tab", { name: "Body" }).click();
  await page.getByRole("button", { name: "Raw", exact: true }).click();
  await page.getByRole("button", { name: "Visual", exact: true }).click();
  await expect(page.getByRole("tab", { name: "Body" })).toHaveAttribute("aria-selected", "true");
  await page.getByRole("tab", { name: "Headers" }).click();
  await expect(page.getByRole("combobox", { name: "New header name" })).toHaveValue("X-Half");
});

test("Run only this request sends just that request, and its card shows the result by line", async ({ page }) => {
  const result = {
    success: false, exitCode: 4, diagnostics: "", failure: { kind: "assertion", line: 5 },
    entries: [{ ...run("https://example.com/two", { status: 201, size: 0, body: "" }).entries[0], index: 2, line: 4, asserts: [{ success: false, message: "actual value is <201>", line: 5 }] }],
  };
  await start(page, "GET https://example.com/one\nHTTP 200\n\nGET https://example.com/two\nHTTP 200\n", { results: { run_hurl: result } });
  await page.getByRole("button", { name: "Run only request 2" }).click();
  await expect.poll(async () => (await sent(page, "run_hurl"))[0]).toMatchObject({ fromEntry: 2, toEntry: 2 });
  await expect(page.getByRole("region", { name: "Request 2 last run" })).toContainText("201");
  await expect(page.getByRole("region", { name: "Request 1 last run" })).toHaveCount(0);
  await page.getByRole("tab", { name: "Asserts" }).nth(1).click();
  await expect(page.getByRole("img", { name: "Failed in the last run: actual value is <201>" })).toBeVisible();
});
