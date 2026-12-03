---
title: Running requests
description: Sending files and parts of files, running several at once, time limits, reading results, and response history.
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

- **Body**: JSON, XML and HTML can be shown as **Pretty** or **Raw**, HTML and SVG can be **Rendered**, and images and PDFs are previewed. Archives list their contents, and Protobuf and MessagePack are decoded. Other binary bodies show as **Hex**, which all of these also offer. Copy or save the body from the toolbar.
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

### PDFs and archives

A PDF shows its pages under **Preview**. Pages are drawn as pictures, so links in them don't work and nothing in the PDF runs. Up to 500 pages are shown.

A zip, tar or gzip file (including `.tar.gz`) shows its **Contents**: each file's name, size and date. Nothing is extracted. Up to 5,000 entries are listed.

Hurli recognises both by their bytes, so they work whatever `Content-Type` the server sends.

### Protobuf and MessagePack

A body sent as `application/x-protobuf`, `application/protobuf` or `application/msgpack` (and their variants) can be shown **Decoded**, as JSON-style text you can search.

- MessagePack decodes in full. Large integers keep every digit, and timestamps show as dates.
- Protobuf decodes without its `.proto` schema, like `protoc --decode_raw`: fields are named by number, and a field that repeats becomes a list. Text fields show as text, embedded messages as nested objects, and other bytes as hex.

## Response history

To look back at earlier responses, turn on **Settings › Responses › Keep response history**. Each run of a saved file is then kept, and the history button in the response toolbar lists that file's runs, newest first, with their status. Choose one to show it in the response panel and on the cards; the toolbar shows when it ran.

- History is kept on this computer, in Hurli's own data folder, never in your collection.
- Each file keeps its last 20 runs, and all files together at most 1 GB; the oldest go first. A response body over 64 MB isn't kept.
- Secret values are already `***` in what's kept, but response bodies are kept as received.
- A renamed or moved file starts a new history. New requests that haven't been saved have none.
- **Clear response history** in Settings deletes all of it.

## Large responses

| Size | What you see |
|---|---|
| Up to 8 MB | Formatted |
| Up to 64 MB | Raw text |
| Larger | The first 64 MB; save the body to keep all of it |
| Images up to 32 MB | Previewed |
| Binary | Hex, up to 64 MB |
| Compressed | Decoded up to 64 MB for viewing; saving the decoded body keeps all of it |
| PDFs, archives, Protobuf, MessagePack | Read up to 64 MB; a larger zip can't be listed, so save it instead |
