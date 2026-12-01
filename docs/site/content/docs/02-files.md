---
title: Working with files
description: The collection tree, creating, renaming, moving and deleting files, tabs, and changes made outside Hurli.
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

Use the arrow keys to move through the tree; <kbd>→</kbd> and <kbd>←</kbd> open and close folders.

## Finding a file

**Open file by name** (<kbd>⌘P</kbd> / <kbd>Ctrl+P</kbd>) searches the collection's files. Type part of a name or path; the letters can be spread out, so `usgt` finds `users/get-user.hurl`.

## Tabs

Each open file has a tab. A dot in place of the close button marks unsaved changes, and a spinner marks a file that's running. With a tab focused, <kbd>←</kbd> and <kbd>→</kbd> move between tabs and <kbd>Alt</kbd> with an arrow reorders them. Close a tab with <kbd>⌘W</kbd> / <kbd>Ctrl+W</kbd>; Hurli asks first if it has unsaved changes.

## Changes made outside Hurli

Hurli watches the collection. When a file you have open changes on disk (a `git pull`, another editor), Hurli tells you and offers **Reload**. If you have unsaved edits, it asks before replacing them.

Files that were read-only when opened show a lock. You can still edit and send them, but saving fails until their permissions change.

## Limits

- Files larger than 2 MB don't open in Hurli.
- Files larger than 128 KB open in the Raw editor only, without syntax colouring.
