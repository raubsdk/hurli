---
title: Editing requests
description: The Visual and Raw editors, what each can change, and how Hurli keeps the rest of your file exactly as written.
---

Every request lives in a `.hurl` file, and both editors change that file directly. Switch between them with the **Visual** and **Raw** buttons above the editor. Hurli remembers your choice.

## How editing works

Hurli never rewrites your file from a model of it. A visual edit changes only the characters it's about: rename a header and only that header's name changes. Comments, spacing, the order of sections and anything Hurli doesn't show in forms stay exactly as they were. Undo (<kbd>⌘Z</kbd> / <kbd>Ctrl+Z</kbd>) works across both editors.

If an edit would turn a request into invalid Hurl (a half-typed query, an unclosed `{{`), Hurli doesn't write it. The field is marked and keeps your text until it's valid.

## The Visual editor

Each request in the file is a card. The card's header shows its number, method and URL, and the status of its last run. The buttons beside it:

- **Run only this request**, **Run to here**: see [Running requests](/docs/running/).
- **Edit in Raw**: opens the Raw editor with this request selected.
- **Delete request**, with **Undo**.

Inside the card, the method and URL are at the top. The URL includes the enabled query parameters, so you can edit it as one line. Below are tabs:

- **Headers**, **Params**: rows you can add, edit, remove, or turn off. A row that's off is kept in the file as a `#~` comment, so turning it back on restores it exactly. **Params** lists the `[Query]` section; parameters written in the URL itself are edited in the URL.
- **Auth**: None, Basic, Bearer token, API key, Digest, NTLM or Negotiate. A password or token typed in as is (not a `{{variable}}`) gets a warning mark, and saving the file asks first.
- **Body**: None, JSON, GraphQL, Text, Form or Multipart. A GraphQL body is a query, optionally followed by a `variables { … }` block of JSON.
- **Captures**: values to take from the response for later requests, such as `token: jsonpath "$.token"`. Type a new one as text; once added, its query and filters use the same pickers as assertions.
- **Asserts**: the expected status, and assertions built from pickers for every Hurl query, filter and predicate. After a run, each one is marked passed or failed.

Typing `{{` in any field offers the names you can use: the selected environment's variables and secrets, values captured by earlier requests, and Hurl's `newUuid` and `newDate`.

**Add request** at the bottom appends a new request.

## The Raw editor

The Raw editor is the whole file as text, with Hurl syntax colouring, search (<kbd>⌘F</kbd> / <kbd>Ctrl+F</kbd>) and `{{` completion. Anything Hurl accepts can be written here.

## What the Visual editor supports

| In your file | In the Visual editor |
|---|---|
| Method, URL, query pairs in the URL | Editable |
| Headers, `[Query]`, `[Form]`, `[Multipart]` rows | Editable; duplicate names are separate rows |
| Bodies: none, fenced (```` ```json ````, ```` ``` ````, other languages), raw JSON | Editable |
| Bodies: one-line `` `text` ``, `file,…;`, `base64,…;`, `hex,…;`, raw XML | Shown, read-only |
| `[BasicAuth]`, `Authorization: Bearer`, an API key header or query row, `[Options]` user with digest, ntlm or negotiate | Editable on the Auth tab |
| Other `Authorization` schemes, or more than one way of setting credentials | Shown as "Other", read-only |
| `[Captures]`, the `HTTP` status, `[Asserts]` | Editable |
| Other `[Options]`, `[Cookies]`, response headers and body, comments | Kept as written; edit them in Raw |

A request with a syntax error is read-only in the Visual editor until it's fixed in Raw; the other requests in the file stay editable.
