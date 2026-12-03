---
title: Getting started
description: Install Hurli, open a folder of .hurl files, send your first request and read the response.
---

Hurli is a desktop client for [Hurl](https://hurl.dev) files. A folder of `.hurl` files is your collection: Hurli shows it as a tree, lets you edit each request as a form or as text, runs it with the Hurl engine it ships with, and shows the response. There is no account, no sync and no separate collection format. Your files are the only copy of your work.

## Install

Download the installer for your platform from the [downloads page](/downloads/).

| Platform | File | Notes |
|---|---|---|
| macOS 12 or later (Apple Silicon and Intel) | `Hurli_<version>_universal.dmg` | Signed and notarized. |
| Windows 10 or later (x64) | `Hurli_<version>_x64-setup.exe` | Unsigned, so SmartScreen may warn the first time. Choose **More info**, then **Run anyway**. |
| Linux (x86_64 and arm64) | `.deb`, `.rpm` or `.AppImage` | |

You don't need Hurl installed. Hurli includes Hurl.

## Updates

From version 0.3.0, Hurli checks for a new version when it starts and offers **Install and restart** when there is one. It asks about unsaved edits first. **Check for updates** in the command palette (or **Hurli › Check for Updates…** on macOS) checks any time. To stop the check at startup, turn off **Settings › Updates › Check for updates when Hurli starts**. The check asks GitHub for the latest release; nothing else is sent.

Updates are signed, and Hurli installs only an update whose signature matches. On Linux, only the AppImage updates itself: with the `.deb` or `.rpm`, download the new version from the downloads page.

## Open a collection

1. Choose **Open folder** (<kbd>⌘O</kbd> on macOS, <kbd>Ctrl+O</kbd> on Windows and Linux) and pick a folder.
2. The sidebar shows its `.hurl` files and environment files. Folders open as you click them. Hidden folders and `node_modules` are left out.
3. Click a file to open it in a tab. If the folder's top level holds a single `.hurl` file, it opens straight away.

Hurli remembers the folder and your open tabs, and reopens them the next time it starts.

## Send a request

If you don't have a `.hurl` file yet, choose **New request** (<kbd>⌘N</kbd> / <kbd>Ctrl+N</kbd>) and type a URL, for example `https://httpbin.org/json`.

Press **Send** (<kbd>⌘↵</kbd> / <kbd>Ctrl+Enter</kbd>). Hurli runs the file through Hurl and shows the result in the response panel below the editor:

- **Body**: the response, formatted for JSON, XML and HTML, with images previewed.
- **Headers**: the response headers.
- **Timing**: where the time went (DNS, connect, TLS, waiting, download).
- **Tests**: each assertion and whether it passed.

Send runs what's in the editor, saved or not. Save with <kbd>⌘S</kbd> / <kbd>Ctrl+S</kbd>. An untitled request is saved as `untitled.hurl` at the top of the open folder.

## Next

- [Editing requests](/docs/editing/): the Visual and Raw editors, and what each can change.
- [Running requests](/docs/running/): running part of a file, several files at once, and reading results.
- [Environments and secrets](/docs/environments/): variables per environment, kept out of your repository.
