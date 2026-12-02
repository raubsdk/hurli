---
title: Troubleshooting
description: Common problems, what Hurli keeps when it closes, known limits, and where to find the licenses.
---

## A field won't save my text

A marked field holds text that would make the request invalid Hurl, such as a half-typed query or an unclosed `{{`. Finish the text, or hover the field to see why. Nothing is written until it's valid.

## A card is read-only

The request has a syntax error, or uses something the Visual editor doesn't edit (see [what the Visual editor supports](/docs/editing/#what-the-visual-editor-supports)). Choose **Edit in Raw** on the card.

## Missing variable

A `{{name}}` in the request has no value. Choose an environment that defines it, or check that an earlier request captures it. **Run only this request** doesn't run earlier requests, so their captures aren't set; use **Run to here** instead.

## File outside this request's folder

Hurl only sends files (a `file,…;` body or multipart part) from the folder the request is in, or a folder below it. A path with `..`, an absolute path, or a link that leads outside is refused, so a request from someone else's collection can't upload your other files. Move the file into the request's folder.

## Couldn't connect, or Host not found

The request never reached a server. Check the URL and port, that the server is running, and your network or VPN. A `{{host}}` from the wrong environment is a common cause.

## The run stopped after 60 seconds

Hurli stops any run after 60 seconds. Run part of the file with **Run to here**, or run long files with the [Hurl CLI](/docs/hurl-cli-and-ci/).

## Hurl couldn't start

Hurli's bundled Hurl engine is missing or couldn't be started. Reinstall Hurli.

## What Hurli keeps when it closes

When you quit normally, Hurli asks about unsaved changes first. It reopens your folder and tabs the next time it starts. Unsaved edits aren't kept: after a crash or a forced quit, they're lost. Save often, or keep the collection in Git.

Response bodies are kept only while their tab is open, in your system's temporary folder, and deleted when you close the tab or quit.

## Known limits

- Files over 2 MB don't open; files over 128 KB open in Raw only.
- A run is limited to 60 seconds.
- Response bodies show the first 64 MB.
- Responses appear when the whole run ends, not request by request.
- A request that uses the `fail-with-body`, `http2-prior-knowledge`, `no-jsonpath-coercion` or `no-header` options, or some long raw XML bodies, is read-only in the Visual editor. Hurl runs it normally; edit it in Raw.

## Open source licenses

Hurli is MIT licensed. The Hurl engine and every library Hurli includes are listed with their licenses in **Window › Compliance** on macOS, or **Open source licenses** in the command palette.
