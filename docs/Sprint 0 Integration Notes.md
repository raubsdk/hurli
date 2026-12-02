# Sprint 0 integration notes

Implementation date: 20 November 2026. Updated 2 December 2026. **Core contracts and native desktop acceptance are complete.** The code is the source of truth; these notes describe it, with later changes marked *Superseded*. Packages for every target in the matrix below were built locally and released as v0.2.0; per-platform launch results are not recorded (the evidence table in the [Release checklist](<Release Checklist.md>) is empty).

## Implemented flow

1. Open a collection folder through the native picker. Its recursive filesystem grant authorizes directory and file reads. The tree includes directories and `.hurl` files, excludes symlink entries and Hurli's hidden deletion backups, and loads nested folders on expansion. A single root-level `.hurl` file opens automatically. A recursive, debounced watch refreshes the tree after outside changes.
   Files and folders can be created (`untitled.hurl`, named inline), renamed inline, duplicated (files), deleted with an 8-second Undo, and moved by pointer drag-and-drop. Rust performs every mutation inside the collection, never overwrites an existing destination, and refuses to move a folder into itself.
2. Files are decoded as strict UTF-8 with BOM preservation. Each file has one CodeMirror controller, kept while its tab is open (*superseded in Sprint 1:* closing the tab disposes it, so reopening reads the disk). Editing, undo, and dirty state survive file and settings switches, renames, and moves. The 2 MB editor limit is checked before and after reading. An open file changed outside Hurli shows a Reload action, which confirms before discarding unsaved edits; a deleted open file is struck through.
3. The method selector derived from a locally loaded Tree-sitter grammar and applied version-checked CodeMirror transactions. *Superseded:* it was removed on 24 November and replaced in Sprint 4 by the Visual editor (`Editor/projection.ts`, `Editor/patches.ts`), which edits every request in a file; requests the grammar can't read stay read-only there and remain raw-editable and executable. Syntax highlighting runs the grammar's `highlights.scm` query; sources over 128 Ki UTF-16 code units are not highlighted.
4. Send executes the entire current buffer. Rust rechecks the canonical source path against the native filesystem scope, validates syntax through `hurlfmt --out json`, and passes the original snapshot to Hurl's stdin. Formatting output never replaces the editor or the disk file.
5. Responses expose status, entry duration, byte size, body text, ordered duplicate headers, and assertions. Multiple exchanges, including redirects, can be selected. Editing after a run marks its result as older than the source. The body view is chosen from the final Content-Type: JSON, XML, and HTML offer Raw and Pretty; HTML also renders, by default, in an `<iframe sandbox="">` (no scripts, forms, navigation, or Tauri access). Other types show plain text. The response panel can expand to fill the window.
6. Cancel signals the current native run. Engines are killed and reaped on cancellation/deadline/pipe-limit errors. The app waits for an active run to clean up before quitting. *Superseded in Sprint 6 (S6.6):* different files run at once, each with its own Cancel; quitting cancels every run and waits for all of them. Closing or OS/menu Quit goes through the unsaved-changes prompt.

Restart the Tauri development process after these changes: native plugins, capabilities, commands, and sidecars have changed. Frontend hot reload alone cannot register them.

## Pinned engines and acquisition

- Hurl and hurlfmt: **8.1.0**, Apache-2.0. [Official release](https://github.com/Orange-OpenSource/hurl/releases/tag/8.1.0).
- tree-sitter-hurl: **v1.8.0**, Apache-2.0. [Grammar source](https://github.com/pfeiferj/tree-sitter-hurl/tree/v1.8.0). Its `queries/highlights.scm` is vendored unchanged at `src/app/Editor/vendor/highlights.scm` and drives editor highlighting.
- web-tree-sitter: installed **0.27.2**, MIT; runtime WASM is imported from the package and bundled locally by Vite.
- `task sidecars` (`scripts/sidecars.sh`) stages the engines in `src-tauri/binaries/` under Tauri's target-triple names, and the grammar WASM in `src/app/Editor/vendor/`, from the official GitHub releases above. It defaults to the Rust host target and accepts targets after `--`. Each download is checked against the upstream SHA-256 digest pinned in the script; a mismatch or unknown target fails the run. `universal-apple-darwin` stages both macOS architectures and joins them with `lipo`. These generated assets are ignored by Git, so a fresh checkout must run `task sidecars` before dev/build.
- The Windows archive ships `hurl.exe` and `hurlfmt.exe` with libcurl, libxml2, libiconv, nghttp2, and zlib DLLs. They are staged in `src-tauri/binaries/windows/`, and `src-tauri/tauri.windows.conf.json` installs them beside the executables. Linux binaries link the system `libcurl.so.4` and `libxml2.so.2`, declared as `.deb`/`.rpm` dependencies in `tauri.conf.json`. macOS binaries link only system libraries.
- Licenses are stored in `src-tauri/licenses/` and included as Tauri resources, including the Windows DLL licenses. `windows-libraries-NOTICE` lists their versions and source archives, as the LGPL requires for libiconv.
- Runtime execution uses bundled executables adjacent to Hurli, with a target-specific development fallback. It never searches PATH or uses the Homebrew Hurl installation.

| Target | Digest pinned | Build task | Shipped in v0.2.0 | Packaged execution |
| --- | --- | --- | --- | --- |
| universal-apple-darwin | Via both macOS archives | `task build:mac` (signed, notarized) | `.dmg` | Not recorded |
| aarch64-apple-darwin | Yes | Part of universal | Part of universal | Not recorded |
| x86_64-apple-darwin | Yes | Part of universal | Part of universal | Not recorded |
| x86_64-unknown-linux-gnu | Yes | `task build:linux` (Docker) | `.deb`, `.rpm`, `.AppImage` | Not recorded |
| aarch64-unknown-linux-gnu | Yes | `task build:linux` (Docker) | `.deb`, `.rpm`, `.AppImage` | Not recorded |
| x86_64-pc-windows-msvc | Yes | `task build:windows` (cargo-xwin, unsigned) | NSIS `.exe` | Not recorded |

"Not recorded" means no result is written in the [Release checklist](<Release Checklist.md>) evidence table, not that the target failed. Windows ARM and musl Linux are not configured. OS minimums are macOS 12 and Windows 10; the Windows installer is unsigned (a known issue in the v0.2.0 release notes).

### Release builds

- macOS: `task build:mac` loads `.env` (`APPLE_SIGNING_IDENTITY`, `APPLE_DEVELOPMENT_TEAM`, and the App Store Connect key `APPLE_API_KEY`, `APPLE_API_ISSUER`, `APPLE_API_KEY_PATH`), builds the universal app, and Tauri signs, notarizes, and staples it; `scripts/notarize-dmg.sh` then notarizes and staples the DMG, which Tauri leaves unnotarized. Notarization is for Developer ID distribution, not the App Store. Check submissions with `xcrun notarytool history|info|log`.
- Windows and Linux are built on the same Mac: `task build:windows` cross-compiles with cargo-xwin; `task build:linux` builds x86_64 and arm64 in Docker (`scripts/linux.Dockerfile`). `task build:all` runs all three.
- No CI (user decision, Sprint 7): the `release.yml` workflow was removed before it ever ran. `task release` builds everything and uploads to a **draft** GitHub release on `raubsdk/hurli`, using `docs/release-notes/<tag>.md` as the notes when present; the user publishes it.
- Workbench and Tooltip install from their public GitHub repositories, pinned by commit in `package.json` (`artisansdk/workbench`, `RaubJo/tooltip`). An `overrides` entry pins Workbench's Tooltip dependency to the same commit. To upgrade, push upstream, change the hashes, and run `bun install`. The Mulligan checkout is no longer needed.

## Source and parser positions

The installed web-tree-sitter binding passes JavaScript string indices to its input callback and marshals the text as UTF-16. CodeMirror also uses UTF-16 offsets. `HurlParser.ts` is the single position adapter: parse `state.doc.toString()` (CodeMirror's internal LF representation), verify node text and row/column against that same string, and apply the method span only to the matching document version. Do not convert these positions to UTF-8 byte offsets.

Uniform CRLF uses CodeMirror's CRLF serialization facet. Mixed endings use LF separators while retaining literal CR characters, so serialization does not normalize untouched lines; mixed-ending display/edit ergonomics still need checks. BOMs and invalid UTF-8 are handled explicitly at file opening. Parser projections are limited to 128 Ki UTF-16 code units; larger sources stay in raw mode. *Superseded in Sprint 6 (S6.4):* `HurlParser` re-parses incrementally and highlighting colours only the viewport; no background worker was needed.

The grammar is an editing aid. Bundled hurlfmt is the authoritative syntax check before sending. The installed runtime loaded the shipped grammar successfully in Bun and the browser. *Superseded:* the method-only projection became the Sprint 4 projection of every request; grammar coverage is now checked by `task test:corpus` over Hurl 8.1.0's own test files, which found four Hurl 8 options and some long raw XML bodies that tree-sitter-hurl v1.8.0 rejects (those requests are read-only in Visual). Unicode/comment, CRLF, mixed-ending, BOM, malformed, and multi-entry sources are written inline in `tests/editor.test.ts` and pass the editor checks described below.

## Engine contract

The adapter follows the pinned upstream [Hurl JSON serialization](https://github.com/Orange-OpenSource/hurl/blob/8.1.0/packages/hurl/src/json/result.rs), [JSON report writer](https://github.com/Orange-OpenSource/hurl/blob/8.1.0/packages/hurl/src/report/json/mod.rs), and [hurlfmt AST serializer](https://github.com/Orange-OpenSource/hurl/blob/8.1.0/packages/hurlfmt/src/format/json.rs). These source-derived contracts were checked against real Hurl 8.1.0 output on 23 November 2026; the findings below are recorded here rather than kept as captured files. Rust adapter tests in `report.rs` build reports of the same shape inline and test Hurli's normalization, not Hurl itself.

- `hurl --json` metadata does not embed response body text. Hurli uses a unique `--report-json` directory, reads `report.json` (an array of file results), and resolves each response's relative `store/...` body reference strictly inside that report directory.
- Entry `time` is milliseconds. Calls retain request method/URL, response status, ordered headers, body size, and a text preview. Assertion messages/line numbers are retained, including reports from nonzero exits. Full timing breakdowns, capture inspection, and typed error classes are deferred.
- The source file's parent is both the engine working directory and explicit `--file-root`. A captured POST with `file,payload.txt;`, received through stdin with its report outside the working directory, confirmed exact Unicode upload bytes. This preserves ordinary Hurl file-relative request-body resolution even though the source arrives over stdin. A nested file resolves relative assets from its own folder, not the collection root or the report directory. Input diagnostics identify stdin; the selected document supplies its UI identity.
- Engines receive argv arrays, not shell strings. Inherited `HURL_*` environment options are removed so launching from a terminal cannot silently alter the invocation. Environment selection arrived in Sprint 3: Rust merges an environment's files itself and passes one `--variables-file` and one `--secrets-file` (see `src-tauri/src/environments.rs`). The pinned engine contract is now confirmed: files accept `key=value` lines and `#` comments; later `--variables-file` arguments override earlier ones; `--variable key=value` overrides variable files even when it appears before them. Captures cover both CLI argument orders. These cases use local, non-secret values.
- Referenced-file contract (2 December, checked against Hurl 8.1.0): Hurl itself confines the files a request **sends** (`file,…;` bodies and `[Multipart]` file parts) to `--file-root`, the request's own folder (or, for an untitled request, the collection root). It refuses `..`, absolute paths, symlinks and templated paths (`file,{{p}};`) that lead outside, before sending anything, with "Unauthorized file access" (exit 3), which Hurli shows as **File outside this request's folder** (`report::classify` kind `file`). Covered by `execution::tests::sends_only_files_inside_the_request_folder`. Not confined, by decision: `[Options]` paths curl reads for the connection itself (`cacert`, `cert`, `key`, `netrc-file`). Their contents are used for TLS or for credentials to the hosts the netrc names, not sent as request data, and client certificates normally live outside a collection. A symlink swapped between Hurl's check and its read is not defended against. `[Options] output` is explicitly rejected using hurlfmt's AST to prevent a Send action from writing into the collection. Output is otherwise discarded to the OS null device while reports go into a temporary directory.
- One run at a time (*superseded in Sprint 6:* one run per file, several files at once); 10-second connection timeout, 30-second per-request timeout, and a 60-second wall deadline per sidecar invocation. In-file Hurl options can override per-request limits; the wall deadline remains enforced.
- Bounded pipes: 8 MB stdout (primarily the formatter AST), 64 KB stderr. Report metadata is capped at 4 MB. *Superseded in Sprint 2:* responses have no size limit; bodies stay as files in the kept run folder and the UI reads them in raw chunks, viewing up to 64 MB and saving any size.
- Temporary report files are deleted on error and on cancellation. *Since Sprint 2* a finished run's folder is kept for its bodies until the file runs again, its tab closes, or Hurli exits. *Since Sprint 6 (S6.5)*, run and scratch folders a crash left behind are deleted at the next start once untouched for a day (`execution::sweep_stale`).

## Executed acceptance evidence — 23 November 2026

| Area | Evidence | Result |
| --- | --- | --- |
| Native desktop | User completed the interactions: unsaved Send leaves disk untouched, Cmd+S in the native app, folder permissions, switching documents and quitting during a run, keyboard tree use, fixed sidebar, light/dark | Accepted user observation |
| Editor and parser | `bun test`: real grammar, Unicode/LF/CRLF/mixed endings/BOM, exact method-only changes, undo/redo, malformed/multiple-entry raw fallback, save acknowledgement during concurrent edits, failed-save retention, highlight captures | 9 tests passed |
| Native execution, adapter, and files | `cargo test --manifest-path src-tauri/Cargo.toml --lib`: report normalization (bodies, duplicate headers, assertions, multiple entries, binary and clipped bodies, paths outside the report), syntax diagnostics, output-option rejection, cancellation and retry, save conflicts, read-only/missing/symlink rejection, folder move/delete/restore without overwriting | 9 tests passed |
| Engine contract | Variable-file precedence and file-relative uploads observed against the pinned Hurl 8.1.0 and a loopback server | Recorded findings. Since Sprint 3, `execution::tests::sends_environment_values_and_masks_secrets_in_results` covers variable and secrets files against a loopback server, and `environments::tests` covers Hurli's own merge order |
| Frontend build | `bun run build` | Passed; existing bundle-size and Tree-sitter eval warnings remain |

## Explicit save contract

Cmd+S / Ctrl+S and the Save button save the active request. Send remains independent of save. Native `save_document` checks the picker's filesystem scope and rejects symlink paths, compares current disk bytes with the last opened/saved bytes, stages and syncs a temporary file in the same directory, and replaces the original. Conflict or write failure retains the editor buffer and shows an error. Saving does not reset undo; edits made while a save is in flight remain unsaved.

This was an early slice of Sprint 1, which added tabs and a conflict dialog (Overwrite, Reload from disk, Keep editing); a dirty-buffer merge was built in Sprint 3 and reverted by user decision. The final comparison and rename are not a cross-process compare-and-swap: a writer or path replacement racing that interval remains a limitation. The command does not claim protection against hostile concurrent filesystem mutation.

## Sprint 0 close-out

Desktop acceptance is complete. The two items left open here were settled later:

- Revised delivery estimate: never written. Sprints 1–7 ran instead, closing 24 November–1 December, so no estimate is needed.
- Packaged sidecar launch on each target, including the Windows DLL placement and the first notarized macOS build: packages for every target shipped in v0.2.0 (2 December), but no per-target launch result is recorded. See the matrix above.
