---
title: Working with files
description: The collection tree, creating, moving and copying files in, tabs, saving, and changes made outside Hurli.
---

A collection is any folder. Hurli reads it as it is and writes only the files you change.

## The tree

The sidebar lists folders, `.hurl` files and [environment files](/docs/environments/). Right-click a row, or press <kbd>Shift+F10</kbd> or the context-menu key, for:

| Action | What it does |
|---|---|
| **New request**, **New folder**, **New environment** | Creates one in that folder (or the collection's top level). |
| **Open** | Opens the file in a tab. |
| **Run** | Opens the file and sends it. |
| **Rename** | Also <kbd>F2</kbd> or a double-click. |
| **Duplicate** | Copies the file beside the original. |
| **Reveal in Finder** / **Show in Explorer** | Shows the file in your file manager. |
| **Delete** | Deletes it, with **Undo** for a few seconds. |

Drag a file or folder onto another folder to move it. Moving and deleting wait until running requests finish, because a running file may read files beside it.

Drop files or folders from Finder or your file manager onto the tree to copy them into the collection. They go into the folder under the pointer, which is highlighted as you drag, or the collection's top level. Hurli never replaces a file: a name that's taken gets a number, such as `get-user 2.hurl`. A single Hurl file opens once it's copied. Links (symlinks) aren't copied.

Use the arrow keys to move through the tree; <kbd>→</kbd> and <kbd>←</kbd> open and close folders.

## Finding a file

**Open file by name** (<kbd>⌘P</kbd> / <kbd>Ctrl+P</kbd>) searches the collection's files. Type part of a name or path; the letters can be spread out, so `usgt` finds `users/get-user.hurl`.

## Tabs

Each open file has a tab. A dot in place of the close button marks unsaved changes, and a spinner marks a file that's running. With a tab focused, <kbd>←</kbd> and <kbd>→</kbd> move between tabs and <kbd>Alt</kbd> with an arrow reorders them. Close a tab with <kbd>⌘W</kbd> / <kbd>Ctrl+W</kbd>; Hurli asks first if it has unsaved changes.

## Saving

Hurli saves a file a second after you stop typing, and when you switch tabs or leave the window. To save only when you choose, turn off **Settings › Editor › Save automatically** and use <kbd>⌘S</kbd> / <kbd>Ctrl+S</kbd>.

Some files wait for you to save them yourself:

- a new request that hasn't been saved yet;
- a file Hurli would warn about first: a [secrets file Git doesn't ignore](/docs/environments/#secrets), or a request with a [password or token typed into it](/docs/environments/#credentials-typed-into-a-request). Once you've saved it yourself, it saves automatically again;
- a file that changed on disk, was deleted, or is read-only.

## Changes made outside Hurli

Hurli watches the collection. When a file you have open changes on disk (a `git pull`, another editor), Hurli tells you and offers **Reload**. If you have unsaved edits, it asks before replacing them.

Files that were read-only when opened show a lock. You can still edit and send them, but saving fails until their permissions change.

## Limits

- Files larger than 2 MB don't open in Hurli.
- Files larger than 128 KB open in the Raw editor only, without syntax colouring.
