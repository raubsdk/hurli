---
title: Running requests
description: Sending files and parts of files, running several at once, time limits, and reading results.
---

Hurli runs your requests with Hurl, the same engine you'd use in a terminal or CI. What passes in Hurli passes there.

## Send

**Send** (<kbd>⌘↵</kbd> / <kbd>Ctrl+Enter</kbd>) runs every request in the file, top to bottom, with the [environment](/docs/environments/) you've selected. It runs the editor's current text, so you don't need to save first.

In a file with several requests, each card in the Visual editor can also run part of the file:

- **Run only this request** (▶) sends that request alone. Values earlier requests would have captured aren't set, so a request that uses one fails with **Missing variable**.
- **Run to here** (↓) sends requests 1 to this one, so you can step through a flow such as a login.

You can run different files at the same time; each tab shows a spinner while its file runs, and **Cancel** stops just that file. A file that's already running won't start again until it finishes or you cancel it.

## Time limits

| Limit | Default | Change it |
|---|---|---|
| Connecting to a server | 10 seconds | `connect-timeout` in the request's `[Options]` |
| One request | 30 seconds | `max-time` in the request's `[Options]` |
| The whole run | 60 seconds | Can't be changed |

Hurl reports a file's results when the whole run ends, so responses appear together at the end.

## Reading results

The response panel shows the last run of the file in the active tab. Choose a request's response from the list at the top, or press **View response** on its card.

- **Body**: JSON, XML and HTML can be shown as **Pretty** or **Raw**, HTML and SVG can be **Rendered**, and images are previewed. Other binary bodies show as **Hex**, which images also offer. Copy or save the body from the toolbar.
- **Headers**, **Timing**, **Tests**.

Drag the divider to resize the panel, or expand it to fill the window; <kbd>Esc</kbd> puts it back.

In the Visual editor, each card shows its own result under its fields: the status, time, values it captured for later requests (hidden until you reveal them), and failed assertions. On the **Asserts** tab, each assertion and the expected status are marked passed or failed, until you edit the file.

When a run fails, the panel says why, for example:

| Outcome | Meaning |
|---|---|
| Assertion failed | The response arrived, but an assertion didn't hold. The **Tests** tab lists them. |
| Missing variable | A `{{variable}}` has no value. Choose an environment that sets it, or capture it in an earlier request. |
| File outside this request's folder | A `file,…;` body or multipart file isn't in the request's folder or below it, so Hurl won't send it. |
| Couldn't connect, Host not found, TLS error, Timed out | The request didn't get a response. |
| Syntax error | Hurl couldn't read the file. |
| Stopped after 60 seconds | The run reached Hurli's limit. |

Secret values are replaced with `***` everywhere Hurli shows results.

In a rendered HTML response, clicking a link opens it in your browser. A relative link opens against the request's URL, and a `#` link scrolls the response to that spot.

### Compressed responses

A body sent with `Content-Encoding` `gzip`, `br`, `deflate` or `zstd` (or several of them) is shown decoded, and the toolbar shows both sizes, for example "1.2 KB · decoded from br, 4.8 KB". **Save body** offers the decoded body or the bytes exactly as received. Hurli shows any other encoding as received and says why.

### Hex

Binary bodies show offsets, hex bytes and their ASCII side by side.

- Click, drag or <kbd>Shift</kbd>+click to select bytes, or use the arrow keys with <kbd>Shift</kbd>.
- <kbd>Cmd</kbd>/<kbd>Ctrl</kbd>+<kbd>C</kbd> copies the selection as hex, for example `89 50 4e 47`.
- <kbd>Cmd</kbd>/<kbd>Ctrl</kbd>+<kbd>F</kbd> finds hex bytes or text. <kbd>Enter</kbd> goes to the next match, <kbd>Shift</kbd>+<kbd>Enter</kbd> to the previous one.

## Large responses

| Size | What you see |
|---|---|
| Up to 8 MB | Formatted |
| Up to 64 MB | Raw text |
| Larger | The first 64 MB; save the body to keep all of it |
| Images up to 32 MB | Previewed |
| Binary | Hex, up to 64 MB |
| Compressed | Decoded up to 64 MB for viewing; saving the decoded body keeps all of it |
