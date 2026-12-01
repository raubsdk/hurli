# Hurli sprint implementation plan

Planning baseline: 20 November 2026. Source: [Project Specification](<Project Specification.md>).

This plan delivers the specification's local-first Hurl desktop client using **`@artisansdk/architect` pinned to `0.7.4`, with Workbench and Tooltip installed from local files**. That user decision supersedes the specification's shadcn installation, shell, and component recommendations. Tauri 2, React 19, Tailwind 4, React Aria, CodeMirror, Tree-sitter, and Hurl remain the intended stack.

## Implementation progress

- Dependencies installed using Bun: Architect 0.7.4, local Workbench/Tooltip, required peers, Tailwind 4, and compatible TypeScript 5.9. Lucide and react-resizable-panels support the shell.
- S0.1 implementation added: Architect lifecycle, Workbench modern activity rail, permanent Collections sidebar, empty request workspace, commands, and persisted system/light/dark appearance.
- Native folder selection now enumerates `.hurl` files, expands nested folders lazily, and opens a sole root-level Hurl file automatically. React Aria owns tree navigation. File reads use the native picker's recursive scope; symlink entries are excluded. This pulls the first collection-browsing slice forward from Sprint 1 to address the reported `~/Desktop/hurli/test.hurl` issue.
- S0.3/S0.4 implementation added: CodeMirror controllers retain edits and undo across file/screen switches; the local Tree-sitter grammar derives a guarded, single-request method control. Send passes the current unsaved snapshot to Rust and bundled Hurl. The response pane exposes body previews, headers, assertions, and multi-entry/call selection. Cancel and quit cleanup are wired; unsaved buffers prompt before closing. Explicit save and conflict rejection are now implemented; tabs and conflict reconciliation UI remain Sprint 1 work.
- S0.2/S0.5 groundwork added: Hurl/hurlfmt pinned to 8.1.0, parser grammar pinned to v1.8.0, installer with upstream SHA-256 digests, bundled engine configuration, and licenses. Apple Silicon binaries and parser WASM have been installed without execution. See [Sprint 0 integration notes](<Sprint 0 Integration Notes.md>) for contracts, limits, and pending evidence.
- User clarification: Collections is always the sole primary sidebar. It stays visible and resizable while settings opens in the main workspace. This supersedes the original specification's collapsible-sidebar option.
- 23 November: user confirmed native unsaved execution leaves disk untouched and authorized review items 1–4. Real Hurl reports, variable precedence and relative upload contracts, Unicode/CRLF/BOM method edits and undo, native cancellation/retry, and save regression checks now have executed evidence. Cmd+S/Ctrl+S and explicit Save pull a small persistence slice forward from Sprint 1. See the integration notes for results and remaining native desktop interactions. Package provenance and packaging remain deferred until release work.
- 23 November, later: the user completed the remaining Sprint 0 desktop interactions (Cmd+S in the native app, folder permissions, switching documents and quitting during a run, keyboard tree use, fixed sidebar, light/dark). The user removed `fixtures/` and `scripts/`: tests now construct their inputs inline and exercise Hurli's own code, not captured engine output or helper scripts. **The code is the source of truth; this plan has been updated where it differed.**
- Work pulled forward from later sprints, now implemented:
  - **Collection mutations (S3.3, partial):** New file (`untitled.hurl`, then inline naming), inline rename (context menu, F2, double-click for files), Duplicate, and Delete for files and folders. Delete has an 8-second Undo instead of a confirmation dialog. New Folder (header button; "New Folder", then inline naming). Reveal in Finder/Explorer remains.
  - **In-app drag-and-drop moves (previously deferred):** files and folders move between folders by pointer drag with an insertion line; collapsed folders open after a short hover. Rust refuses to overwrite, to move outside the collection, and to move a folder into itself. Dropping files from the OS file manager remains out of scope.
  - **Watcher reconciliation (S3.4, partial):** a recursive, debounced watch refreshes the tree. An open file changed elsewhere shows a Reload action (confirming before discarding unsaved edits); a deleted open file is struck through. Dirty-buffer merge and rename tracking remain.
  - **Syntax highlighting (S1.5):** driven by the grammar's own `highlights.scm` through Tree-sitter queries.
  - **Response inspector (S2.4, partial):** body formats chosen from Content-Type (JSON, XML, HTML, plain) with Raw and Pretty views; HTML also renders in a sandboxed frame. The panel can expand to fill the window. Timing, Copy, Save Body, Search, and Wrap remain.
  - **Tooltips:** every labelled control carries a `data-tooltip` for the Tooltip runtime.
- 23 November, Sprint 1 completion (implemented; acceptance pending until checks are authorized):
  - **Tabs:** open files show as a tablist with unsaved dots; arrows/Home/End move between tabs, middle-click or Cmd/Ctrl+W closes, and closing a dirty tab asks first. Closing disposes the controller, so reopening reads the disk. Opening a different folder closes all tabs (prompting if any are dirty); reopening the same folder keeps them.
  - **Conflicts:** a save that finds changed disk text offers Overwrite, Reload from disk (one undoable edit), or Keep editing. Rust marks conflicts with a `CONFLICT:` prefix; overwrite passes no expected source.
  - **Read-only files** open editable and sendable with a Read-only label; Rust refuses the save and the buffer stays open.
  - **Recent folders** (up to 8, in `localStorage`) appear in the empty sidebar and the sidebar's Open folder menu. A missing recent folder is removed with a notice; a lost permission asks the user to choose it again. A collection folder that disappears while open shows a missing-folder message.
  - **Layout preferences:** sidebar width and the request/response split persist locally, never in the collection.
  - **Tree keyboard:** Up/Down/Home/End, Right/Left to expand, collapse or reach the parent, and typeahead.
  - **Shortcuts:** Open (Cmd/Ctrl+O), Save, Close Tab (Cmd/Ctrl+W), Find (Cmd/Ctrl+F, focusing the editor first) and Send are workspace commands bound by one capture listener, because Workbench hotkeys skip contenteditable targets. macOS uses Cmd only, leaving Ctrl text bindings alone. A custom macOS menu replaces Tauri's default, whose Close Window owned Cmd+W.
- 23 November, Sprint 1 close-out: the user confirmed the native desktop checks (nested collection keyboard flow, tabs and reopen, conflict choices, Cmd+W closing one tab, missing and permission-denied recent folders, persisted pane sizes, find panel and toasts in both themes). Open-folder failures now appear as error toasts; persistent conditions (unreadable subfolder, lost watcher, open folder disappearing) stay in the sidebar. The root boundary is one Rust function, `inside_root`, used by move and delete and tested against the root itself, a sibling, `..`, symlink escapes, a symlinked root and a missing root. Save and create rely on the persisted picker scope instead of a root argument. **Accepted (24 November):** `cargo test` (12 pass), `bun test` (17 pass) and `tsc` (clean) ran, and the user closed the sprint.
- 23 November, Sprint 2 (S2.3/S2.4, partial): **Hurli no longer limits response size**, matching Hurl, which has no default limit. Each finished run keeps its report folder in Rust, keyed by run ID, until the file runs again, its tab closes or Hurli exits. The UI streams the selected body as raw 4 MB chunks (`read_body`, no JSON or UTF-8 decoding in Rust) into a read-only CodeMirror viewer with find and wrap. The viewer stops at 64 MB; Save body copies the original bytes to a file chosen in the native save dialog, binary included. Copy needs the whole text body. Pretty and Rendered need the whole body and fall back to Raw above 8 MB. Remaining for S2.4: Timing tab (since added, below).
- 23 November, rendered HTML: the sandbox alone still let a response load images, styles and fonts from the network and navigate its own frame. `inertHtml` (in `renderers.tsx`) now parses the response inertly, removes link targets and refresh redirects, and puts a `default-src 'none'` Content-Security-Policy and `<base target="_blank">` first in `<head>`; the sandbox refuses the resulting popups. Only inline styles and `data:` images render. An explicit "open link in browser" action remains future work. Tested in `tests/renderers.test.ts` with happy-dom, now a declared dev dependency.
- 23 November, Sprint 2 errors and timing, observed against the bundled Hurl 8.1.0 and loopback servers:
  - **Classification (acceptance 2):** Hurl exits 2 for a parse error, 4 for an assertion failure and 3 for a runtime error, whose diagnostics carry libcurl's code: `(7)` connection refused, `(28)` timeout, `(35)` TLS, `(6)` unresolved host. `report::classify` maps these, plus the source line from `--> -:LINE:COL`, to syntax, assertion, timeout, tls, connection, dns, runtime or engine. Hurli's own stops carry a `CANCELLED:`, `LIMIT:` or `LAUNCH:` prefix. The response pane shows one outcome row per kind with what to check; assertion failures link to Tests.
  - **Timing tab:** each call's `timings` are cumulative microseconds (DNS lookup, connect, TLS, pre-transfer, first byte, total). The tab shows them as a waterfall; phases skipped on a reused connection show as zero.
  - **Partial results:** when a later request fails, Hurl still reports earlier entries, so their responses stay selectable. When Cancel or Hurli's 60-second limit kills Hurl, nothing is reported (Hurl writes its report only when the file finishes), so that run shows no responses. Accepted as a known limit; Hurl's own 30-second per-request limit fails cleanly and keeps earlier responses.
  - **Unit trap:** in-file `[Options] max-time` and `connect-timeout` default to **milliseconds**, while the CLI's `--max-time` and `--connect-timeout` are seconds. The timeout outcome mentions this.
  - The read-only response viewer (find, wrap, Cmd/Ctrl+F while focused) and the removal of "this sprint" wording in the pane landed with the no-size-limit change. S2.4 is complete apart from optional rich binary previews.
- 23 November, untitled requests (user decision): there is no empty request screen. The workspace always has a tab; closing the last one, or opening a folder that doesn't auto-open a file, leaves an empty unsaved "Untitled" request. The + button at the right of the tab strip, File › New Request and Cmd/Ctrl+N add more. An untitled request runs in the collection root (or a scratch folder with no collection) via `run_hurl`'s `directory` argument. Its first save creates `untitled.hurl` (then `untitled 2.hurl`…) at the collection root and the tab becomes that file, keeping undo and its last response; with no collection open, saving asks for a folder first. Responses now follow a document through renames and moves too.
- 24 November (user decision): the Sprint 0 method dropdown and its "Edit this request in the source below." hint are removed until the visual Hurl view (S4.3) exists; the raw editor is the only request editor. The tree's method labels were removed the same day (user decision): a Hurl file can hold several requests, so one method misleads.
- 24 November, Sprint 3 started: environments and secrets (S3.1, S3.2), the remembered environment (S3.5) and Reveal in Finder (S3.3). To read dot-files like `.env.local`, the fs plugin's `requireLiteralLeadingDot` is now false (`tauri.conf.json`); writes still go through Rust's root and scope checks, and the tree hides dot-folders. An S3.4 merge/auto-reload/rename-following pass was built the same day and reverted at the user's request; the Reload flow stays.
- Frontend layout: each area is a namespace under `src/app/` with its own service provider — `Workbench` (shell, slot overrides, command palette), `Workspace` (Hurli's Workbench plugin and request screen), `Collections`, `Editor`, `Execution`, and `Preferences`. Components used only inside a namespace live in its `Components/` folder; one component per file.

## Planning assumptions

- One developer working across React and Rust. Sprint 0 is one week; Sprints 1–7 are two weeks each: **15 working weeks as an initial capacity assumption**, not a delivery commitment. Re-estimate after Sprint 0 and each sprint review; no start date is assumed.
- Each sprint produces a demonstrable workflow across UI, native commands, and filesystem/process behavior. Work items below are ordered within each sprint and can become implementation tickets.
- macOS is the first development host. Windows and Linux packaging feasibility is addressed in Sprint 0; all supported target OS/architecture combinations must pass the release gate.
- The current repository is the Tauri/React starter, with no product workflows implemented. Extend it rather than scaffolding a replacement application.
- This document specifies future acceptance checks. **Do not run tests, builds, linters, type checks, or other verification tooling unless explicitly instructed**, following the repository instructions. Until checks are authorized and executed, record acceptance as pending, never passed.
- All new class members use `protected` or `public`, never `private` or JavaScript `#` private fields.

## Local dependency setup

The supplied Mulligan application is at `/Users/josephraub/Code/mulligan/apps/mulligan-app`. Its manifest uses Architect `0.7.4` and Workbench via `file:../../packages/workbench`.

| Package | Inspected local source | Planned Hurli dependency |
| --- | --- | --- |
| `@artisansdk/architect` | Published package, pinned by the user's installation instruction | `0.7.4` |
| `@artisansdk/workbench` | Mulligan's actual package directory, version `0.1.0` | `file:../mulligan/packages/workbench` |
| `@raubjo/tooltip` | Local package also used by Mulligan; Hurli imports its runtime in `main.tsx` and its stylesheet in `App.css` | `file:../mulligan/packages/tooltip` |

Use these paths relative to Hurli's root `package.json`, not relative to `src/` and not literal `~/` paths. The planned manifest fragment is:

```json
{
  "dependencies": {
    "@artisansdk/architect": "0.7.4",
    "@artisansdk/workbench": "file:../mulligan/packages/workbench",
    "@raubjo/tooltip": "file:../mulligan/packages/tooltip"
  }
}
```

This is an additive fragment; preserve Hurli's other required dependencies. Installation has been completed using Bun; `package.json` and `bun.lock` record the installed versions and local paths.

Resolve these integration details in Sprint 0:

1. Select and record one package manager and commit its lockfile. Pin the local package source revisions/snapshots used for the sprint; a mutable `file:` directory is not reproducible solely because a lockfile exists.
2. Workbench and Tooltip declare TypeScript `^5`; Hurli now uses TypeScript `~5.9.3` instead of the starter's `~6.0.3`, retaining the existing Vite setup. Do not hide peer mismatches with forced installation.
3. Provide Workbench's `valtio` v2 peer and Architect's `reflect-metadata` peer. Keep React/React DOM aligned on one React 19 version and prevent duplicate React or Architect instances across local packages. Ensure Workbench resolves the local Tooltip dependency as well, using the selected manager's override mechanism if necessary.
4. Workbench exposes TypeScript source through its package exports; Architect's ordinary browser exports point at `dist/`. Preserve Architect's compiled package files. Do not assume a local source checkout can substitute without a build.
5. Import `@artisansdk/workbench/react/style.css`, add Tailwind 4 integration, and explicitly include local package sources in Tailwind scanning only where utility classes require it. Handle Vite external-directory access and dependency deduplication narrowly if needed.
6. Document whether local changes require reinstalling, since `file:` behavior depends on the package manager. Do not assume a live symlink or change the Mulligan packages as part of routine Hurli work.
7. Architect is pinned to the published `0.7.4` package. Workbench and Tooltip still depend on the Mulligan checkout. Before CI/release, stage exact snapshots of those local packages in a documented directory layout and install them using `file:` paths; include transitive dependencies, licenses, and checksums. Release artifacts must run without the Mulligan checkout.

## Architecture and UI decisions

| Responsibility | Implementation direction |
| --- | --- |
| Application lifecycle and services | Architect `Application`, service providers, and React `ContextProvider`/`useService`; follow Mulligan's integration pattern without copying its product services |
| Shell and UI commands | One Workbench instance, React `Shell`, plugins, tools, screens, modals, command palette, and hotkeys |
| Collection navigation | React Aria disclosures and buttons inside the Collections primary-sidebar tool, with context menus, inline rename, and pointer drag-and-drop |
| Main workspace | A Workbench request screen containing request tabs, composer, and vertically resizable response inspector |
| Settings and environment dialogs | Workbench screens/modals; one owner of focus and keyboard behavior per widget |
| Styling | Workbench skin plus a small shared neutral light/dark token layer; Tailwind for product layout; no parallel shadcn shell or bespoke component framework |
| Common controls | Reuse suitable package exports; use React Aria/native controls for gaps. Workbench is an application shell, not a complete form component library |
| Document state | One authoritative CodeMirror document controller per open file; syntax tree and visual fields are derived, never independently persisted |
| Other frontend state | Architect services and Workbench state for lifecycle/session metadata; use existing Valtio only where useful, keeping editor text out of duplicate stores |
| Native boundary | Rust services own authorized roots, safe writes, sidecar execution, output handles, and cleanup |
| Request transport | Bundled Hurl exclusively; do not use Architect's HTTP client, browser fetch, or a second Rust HTTP path to execute requests |

Current providers are Workbench, Workspace, Collections, Editor, Execution, and Preferences, each in its own `src/app/` namespace; Environments will follow in Sprint 3. Create providers as their workflows arrive, not an empty framework of future modules. Keep the specification's editor/native module boundaries; adapt frontend composition to Architect providers and Workbench plugins. Stop Workbench and dispose listeners/services during teardown and hot reload.

Keep the specification's sparse toolbar, tabs, and composer/response split. Use Workbench's modern shell with its activity rail and one permanent Collections filesystem sidebar; settings and other screens must never replace that sidebar. Record the shell composition and shared tokens before implementing the full UI. Support light/dark mode without inheriting Mulligan's branding. Persist layout and preferences outside collection folders.

## Sprint roadmap

| Sprint | Duration | User-visible outcome | Prerequisite |
| --- | --- | --- | --- |
| 0 — Integration and first complete path | 1 week | Open one file, change one method token, run its unsaved snapshot, inspect a response | Local package sources available |
| 1 — Safe collections and raw editing | 2 weeks | Browse a directory, edit files, and save safely | Sprint 0 architecture decisions |
| 2 — Reliable Hurl execution | 2 weeks | Run real workflows, cancel, and inspect every response | Sprint 1 document identity and root permissions |
| 3 — Environments and filesystem operations | 2 weeks | Switch environments and manage a collection safely | Sprints 1–2 |
| 4 — Source-preserving visual essentials | 2 weeks | Edit method, URL, params, and headers without source loss | Sprint 0 parser findings; Sprint 1 controller |
| 5 — Bodies, auth, and assertions | 2 weeks | Author common API requests visually with safe raw fallback | Sprint 4 patch engine |
| 6 — Daily-use quality | 2 weeks | Complete keyboard workflow and reliable handling of large files/responses | Sprints 1–5 |
| 7 — Packaging and release | 2 weeks | Installable, documented, cross-platform MVP | Previous sprint gates and release inputs |
| 8 — Encoded and binary responses (post-MVP) | 1 week | Compressed bodies read as text; binary bodies inspectable as hex | Sprint 2 body streaming; Sprint 6 response budgets |

The critical path is local package integration → authoritative document controller → safe execution → verified source patching → packaged release. Start packaging feasibility in Sprint 0 and preserve it throughout; do not discover unsupported sidecar targets in Sprint 7.

## Sprint 0 — Integration and first complete path

**Goal:** expose the highest-risk assumptions with one small working request flow.

Implementation:

- **S0.1 — Local UI bootstrap.** Apply the file dependencies and compatibility decisions above. Replace the starter view with an Architect-backed Workbench shell containing one request screen, one open-file action, and a minimal response area. Record package provenance and a short UI brief/token map.
- **S0.2 — Hurl contract spike.** Select a pinned Hurl/hurlfmt release and record binary provenance, licenses, checksums, supported targets, actual JSON/body outputs, diagnostics, variable-file syntax/precedence, and relative-file resolution. Observe a successful response, assertion failure, and multi-entry result against a local HTTP server, not a live external API, and record the findings. Adapter tests build reports inline rather than storing captured output.
- **S0.3 — Parser and offsets spike.** Evaluate grammar license and coverage using representative Hurl syntax. Load WASM locally, inspect the actual web-tree-sitter binding's position units, and establish one explicit CodeMirror/parser offset adapter. Include emoji, accented text, CRLF, comments, and malformed syntax as inline test sources. Do not assume every binding exposes UTF-8 byte offsets identically.
- **S0.4 — First complete path.** Open a user-selected `.hurl` file under an authorized root; show it in CodeMirror; change only its method token through a tiny visual control; execute the unsaved snapshot through Rust and bundled Hurl; display status and body. Keep explicit save separate from execution.
- **S0.5 — Packaging feasibility.** Define the supported OS/architecture matrix and sidecar acquisition path, exercise an initial packaged sidecar launch when checks are authorized, and identify signing/notarization requirements. Record blockers and revised estimates.

Acceptance:

- The demonstrated request flows through the actual Workbench UI, document controller, Tauri boundary, and Hurl engine.
- A method edit changes only the intended span and supports undo; executing leaves the source file on disk untouched.
- Unicode position behavior, Hurl output schema, temp-file working-directory semantics, and grammar limitations have written decisions and tests against Hurli's own code.
- Local package resolution and sidecar targets have recorded evidence once verification is authorized. No unsupported target is silently counted as working.

Deferred: full collection browsing, complete response inspector, broad visual controls, and production filesystem operations.

**Checkpoint:** review the first interaction flow and risk findings before expanding it. If grammar coverage is inadequate, scope the necessary grammar work explicitly; keep raw editing viable and revise the visual-editor estimate instead of promising unsafe edits.

## Sprint 1 — Safe collections and raw editing

**Goal:** make Hurli useful as a local Hurl file editor.

Implementation:

- **S1.1 — Authorized collections.** Implemented: native folder selection, recent folders, nested `.hurl` discovery, and Rust-enforced root boundaries. Symlinks are hidden from the tree and refused by every mutation; missing and permission-denied folders have their own messages.
- **S1.2 — Accessible file tree.** Implemented: React Aria disclosures and buttons, file/folder icons, arrow/Home/End navigation, typeahead, keyboard expansion and focus, context menus (also via the ContextMenu key and Shift+F10), F2 rename. (Method labels were removed on 24 November: a Hurl file can hold several requests.)
- **S1.3 — Documents and tabs.** Implemented: one controller per file, raw CodeMirror editing and search (a restyled built-in panel at the top of the editor), tabs with unsaved dots, dirty-close/quit prompts, explicit save, and invalid-source editing. Undo state survives tab changes; closing a tab disposes its controller.
- **S1.4 — Safe persistence.** Implemented: atomic replacement, revision checks before saving, and a conflict dialog (Overwrite, Reload from disk, Keep editing) that never discards the unsaved buffer silently. Read-only files open editable and sendable with a Read-only label; Rust refuses their save and the buffer stays open. Save failures show inline and keep the buffer. Sidebar width and the request/response split persist as local preferences.
- **S1.5 — First shortcuts.** Implemented: Open, Save, Close Tab, Find and Send through one capture listener and a custom macOS menu; Find focuses the editor first. Hurl syntax highlighting is implemented from the grammar's `highlights.scm`; unclassified constructs render as plain text, and files over 128 Ki code units are not highlighted.

Acceptance:

- Open a nested collection, navigate with the keyboard, edit two files, switch tabs, save, close, and reopen without unintended text changes.
- Merely opening/parsing a file never writes it. Invalid Hurl can still be edited and saved.
- An external modification between open and save produces an explicit conflict; neither disk text nor the unsaved buffer is silently discarded.
- Outside-root and symlink-escape mutations are rejected by Rust, independently of UI checks.

Deferred: full execution behavior to Sprint 2. File-management menus and watchers were pulled forward and are implemented (see Implementation progress).

## Sprint 2 — Reliable Hurl execution and responses

**Goal:** make arbitrary supported raw Hurl workflows runnable and inspectable.

Implementation:

- **S2.1 — Snapshot lifecycle.** Implemented: the current unsaved document runs with an execution ID and document version in an isolated temporary folder, through argument arrays and only the pinned sidecar; referenced files resolve from the file's own folder. Recording the selected environment waits for Sprint 3.
- **S2.2 — Process management.** Implemented: explicit Send/Cancel, a 10 s connect and 30 s per-request limit plus a 60 s wall limit per engine, bounded pipes, kill-and-reap on cancel or limit, and cleanup on exit. Results from older runs are ignored. One run at a time stands in for a registry.
- **S2.3 — Output adapter.** Implemented: per-entry results with duplicate headers, per-call timings, assertions, exit status and classified failures (syntax, assertion, timeout, TLS, connection, DNS, runtime, engine; cancelled, 60-second limit, launch). Bodies stay as files in the kept run folder, independent of metadata; earlier entries' responses survive a later failure. Responses have no size limit.
- **S2.4 — Response inspector.** Implemented: Body, Headers, Timing and Tests views; status, duration and size; Raw/Pretty chosen from Content-Type, and HTML rendered in a sandboxed, network-free frame. The body streams into a read-only viewer (up to 64 MB) with Find (button and Cmd/Ctrl+F), Wrap, Copy and Save body. Binary bodies show their type and size and save byte-for-byte; images up to 32 MB preview from their own bytes.
- **S2.5 — Workflow selection.** Implemented: every executed call is selectable in order; Send runs the whole file, including chained captures.

Acceptance:

- An unsaved multi-entry file runs without saving and exposes each available response, including non-2xx and assertion-failure bodies.
- Syntax errors, assertion failures, timeout, TLS, and launch failures have distinct useful states.
- Cancel stops the process, releases artifacts, and permits another run. Large/binary bodies do not require unbounded IPC strings or UTF-8 decoding.
- Relative uploads/referenced files work under the recorded resolution contract. HTML renders by default in a sandboxed frame (no scripts, forms, navigation, or Tauri access), with Raw and Pretty views available; external links require explicit action.

**Status (23 November):** the user verified every criterion in the native app against public test services (badssl.com, httpbin.org, example.com) and local addresses: each failure kind, partial results, Cancel, the 60-second limit, large and binary bodies with Save, Find, the network-free HTML frame, Timing, and tab cleanup of kept run folders. Image previews and the Find button were added afterwards and still need a look in the app. `cargo test`, `bun test` and `tsc` remain to be run. External links have no "open in browser" action yet; clicking does nothing.

**Accepted (24 November):** the user reviewed image previews, the Find button, and the later response-pane work (syntax colouring, Copy XPath/full XPath/JSONPath/Hurl assert, Body/Headers/Timing/Tests tabs, the sticky headers table, the entry picker, the Run details disclosure, SVG rendering, and the expand/restore transition) and closed the sprint. `cargo test` (12 pass), `bun test` (17 pass) and `tsc` (clean) ran the same day. External links stay without an "open in browser" action (known limit). Content-Encoding decoding and a hex view are planned as Sprint 8.

Known limits: Cancel or the 60-second limit leaves no responses, because Hurl reports only when a file finishes. In-file `max-time` and `connect-timeout` default to milliseconds.

Deferred: variable-file management to Sprint 3; persistent response history is outside MVP.

## Sprint 3 — Environments and filesystem operations

**Goal:** support everyday collection maintenance and environment switching.

Implementation:

- **S3.1 — Variable files.** Implemented (24 November). Environment files anywhere in the collection (hidden folders and `node_modules` skipped): `.env.<name>` or `<name>.env` for an environment's variables, `.env` for variables shared by every environment. Shared files come from the root, then the environment's own folder. Duplicate names across folders are labelled with their folder. A picker in the request header (and "Use environment: …" in the command palette) chooses the environment for every run, including untitled requests. Environment files show in the tree with their own icons, open in an editor-only tab with `key=value` highlighting, and are created with New environment, in every sidebar context menu: an inline field at the collection root prefilled with `.env.`; the file is created (and opened) only when a name is confirmed, and a bare name like `staging` becomes `.env.staging`. Rust re-discovers the chosen id at run time (the UI never passes paths), checks every file with `inside_root`, merges layers by key, and passes one `--variables-file`. `.hurl` files are never rewritten.
- **S3.2 — Secret handling.** Implemented (24 November). `.env.secrets` or `secrets.env` hold secrets for every environment; `.env.secrets.<name>` or `<name>.secrets.env` override them for one. Precedence, lowest first: shared variables, environment variables, shared secrets, environment secrets; a key in both keeps the secret. The merged secrets go to Hurl as one `--secrets-file` (Hurl redacts them), written `0600` into the run folder and deleted as soon as Hurl exits. Rust also replaces secret values with `***` in diagnostics, URLs, response headers and assertion messages; response bodies stay whole (known limit). `git check-ignore` decides whether each secrets file is ignored: the picker shows a warning when one is tracked or git can't answer (no git, not a repository), and saving such a file asks first, once per tab. Known limit: on macOS without the command-line developer tools, the git check may prompt to install them.
- **S3.3 — Collection mutations.** New Request, Rename, Duplicate, and Delete for files and folders are implemented, with an 8-second Undo for deletion instead of a confirmation dialog. New Folder creates "New Folder" (then "New Folder 2"…) at the collection root, or inside a folder from its menu, and opens inline naming. Reveal in Finder (Show in Explorer on Windows) is in every file and folder menu. Collisions are refused, case-only renames are currently refused, and open documents follow renames and moves.
- **S3.4 — Watcher reconciliation.** Implemented: debounced recursive events refresh the tree; changed open files offer Reload (confirming before discarding edits); deleted open files are struck through. Hurli's own writes don't prompt (the disk check compares with the last saved text and skips files mid-save or mid-move). Not planned (user decision, 24 November): quiet reloads, a dirty-buffer merge and following outside renames were built, tried and reverted in favour of the existing Reload flow.
- **S3.5 — Preferences.** Recent folders, pane sizes, theme, and the selected environment (per collection, `localStorage` key `hurli.environment`) are remembered outside the collection; a remembered environment whose files are gone falls back to none with a notice. Editor preferences (Settings › Editor, `localStorage` key `hurli.editor`): font size, 12–16 px, for the request editor and response bodies, and wrapping long lines in the request editor (the response keeps its own Wrap button; also "Toggle line wrapping in requests" in the command palette). Both apply as root CSS, so open editors follow without rebuilding.

Acceptance:

- The same request runs against two test environments with correct precedence and no secret values in diagnostics.
- Rename/delete/create operations keep tree selection and tabs coherent; cancellation or failure does not lose a dirty document.
- External save/rename/delete updates the UI while preserving user edits; denied or missing folders remain recoverable.

Deferred: OS keychain, autosave, and disk response history. In-app drag-and-drop moves are implemented; dropping files from the OS file manager is not.

**Accepted (24 November):** the user closed the sprint. S3.1–S3.5 are implemented as described above; S3.4 keeps the Reload flow (a merge/auto-reload/rename-following pass was built and reverted). `cargo test` (20 pass), `bun test` (18 pass), `tsc` and the production build ran clean the same day. Also landed during the sprint:
- **Collection loading:** opening a collection scans it in one Rust walk (`scan_collection`, off the main thread), so folders expand at their final height; a folder's rows mount only once it has been opened. `node_modules` is no longer listed.
- **Method labels removed:** a Hurl file can hold several requests, so one method misled; `HurlParser.projectMethod` went with them.
- **Opening files:** one Rust call (`read_document`). Opening a collection also reads every file once in the background (`prefetch`), because iCloud Drive's "Optimize Mac Storage" evicts file contents and the first read otherwise downloads them on the user's click (1–2 s). The grammar loads at startup, and "Opening file…" appears only after 300 ms.
- **Environments:** `list_environments` runs off the main thread with one `git check-ignore --stdin` call, and rescans only when a collection opens or the watcher sees a change.

## Sprint 4 — Source-preserving visual essentials

**Goal:** support common visual edits with a strict preservation guarantee.

Implementation:

- **S4.1 — Incremental projection.** Implemented (24 November): `HurlParser.project` / `Editor/projection.ts` derive each entry's method, URL, headers, `[Query]`/`[QueryStringParams]` rows, URL query pairs and insertion points from the tree-sitter tree of the document's LF-joined text (UTF-16 offsets = CodeMirror positions, so CRLF and BOM files line up). Each request is parsed on its own (split at request lines outside fenced bodies, earlier text blanked so offsets hold), so a syntax error makes only its own card read-only (a request the grammar can't read at all, e.g. a lowercase method, still gets its own read-only card, and text after a request belongs to its card); every span is checked against the text. Nothing is persisted but the source.
- **S4.2 — Patch engine.** Implemented: `Editor/patches.ts` turns an intent (entry index, row ordinal; never offsets) into the smallest change; `DocumentController.applyVisual` re-projects the current text, retries once if it changed mid-parse and otherwise refuses, and dispatches one undoable transaction. Inserts use the document's line separator; keys escape `:`; line breaks never enter a field.
- **S4.3 — Method and URL.** Implemented: a **Visual | Raw** switch in the request header (remembered on this device; also in the command palette) over the same document. Visual shows every request in the file as a collapsible card, top to bottom like a flow (user decision: multi-entry visual editing pulled forward), each with a method select and URL field that write through as you type. Each card has Edit in Raw, which switches and selects that request. **Add request** under the last card appends `GET https://example.com` after a blank line (in the file's line ending) and focuses its URL. A file with no requests shows one empty form; nothing is written until a URL is typed, then the first keystroke creates the request with the chosen method. A trash button at the far right of each card deletes that request with the blank lines after it (the last one also drops the blank lines above it), with Undo in its notice. Cmd/Ctrl+Z and Shift+Cmd/Ctrl+Z reach the document's history in Visual mode outside text fields. Find switches to Raw (except inside a body, which it searches). Environment files stay Raw.
- **S4.4 — Headers and query parameters.** Implemented: Params and Headers tabs per card with rows in source order (duplicates separate), add (after the last row; params create `[Query]` after the headers when missing) and remove (the whole line). Query pairs written in the URL are rows too, marked "in URL": editing one changes just that name or value inside the URL (characters that would split it — `&`, `#`, spaces, `=` in a name — are percent-encoded), and removing one takes its separator, or the `?` with the last pair; new params still go to `[Query]`. Each header/param row has an enable toggle on its left (user decision, 24 November): disabling comments the line out with Hurli's own marker, `#~ key: value`, and enabling removes the marker, so the line returns exactly and the file stays the only record; plain `#` comments are never read as rows, and hurlfmt/Hurl ignore `#~` lines. A URL query pair can't be commented out, so disabling one moves it out of the URL into `[Query]` as a disabled line (decoded from percent-encoding, since Hurl encodes `[Query]` values); enabled again, it stays in `[Query]`, which Hurl sends in the same query string. In Visual mode the URL bar is the URL as sent (the URL line plus the enabled `[Query]` params, encoded) and edits both ways: its pairs line up in order with where they live, so a changed pair is rewritten in the URL line or its `[Query]` row (decoded there, since Hurl encodes `[Query]`), a deleted pair is removed there, and pairs added at the end become `[Query]` rows when the request has any, otherwise go in the URL line. An untouched row is never rewritten.
- **S4.5 — Diagnostics and fallback.** Implemented: Rust `check_hurl` runs hurlfmt to validate only (never formats); Visual calls it 400 ms after typing stops, keyed by document version, and shows the message on the card holding that line with Edit in Raw. Read-only cards say why and disable their fields.
- **S4.6 — Preservation corpus.** Implemented: `tests/visualEditing.test.ts` compares whole files byte for byte for each edit kind, CRLF + BOM, Unicode/emoji, comments, templates, duplicates, missing sections, multi-entry files, unsupported sections, read-only entries, undo/redo, and a raw edit made while a visual edit is in flight; `execution::tests::checks_syntax_without_running_or_formatting` covers `check_hurl`.

Acceptance:

- For every supported edit, byte comparisons show changes only in the intended source span; undo/redo/save/reopen preserve the expected text.
- Visual editing after an intervening raw edit cannot apply a patch using stale offsets.
- Unsupported or malformed syntax remains editable in raw mode; safe unrelated controls can remain usable.
- Switching modes alone changes no source and never invokes an automatic formatter.

Deferred: auth and assertion controls, and the remaining S5.1 body forms, to Sprint 5. (Multi-entry visual editing, previously post-MVP, landed here as the card flow, along with most of S5.1 and parts of S5.3, S5.5 and S5.6; see Sprint 5.)

**Accepted (30 November):** the user closed the sprint. `bun test` (73 pass, 8 files), `cargo test` (21 pass), `tsc` and the production build ran clean; the build's only warnings are the chunk size and direct `eval` inside `web-tree-sitter`. Acceptance 2 and 3 are covered by `tests/visualEditing.test.ts`, and acceptance 1 for edits and undo/redo. The user confirmed the native checks: save and reopen after a visual edit keeps the edited bytes, and switching Visual ↔ Raw on a dirty file changes no source.

## Sprint 5 — Bodies, authentication, and assertions

**Goal:** complete the supported visual request workflow without broadening the serialization contract.

Implementation:

- **S5.1 — Text and JSON bodies.** Partly pulled into Sprint 4 (24 November): each Visual card has Headers, Params and Body tabs. Body offers None/JSON/Text in a CodeMirror field set up like the raw editor (line numbers, the user's wrap setting, `{{templates}}` coloured; Cmd/Ctrl+Z undoes the document, Cmd/Ctrl+F searches just the body): new bodies are fenced (```json or ```, after the headers and sections), so every keystroke is safe to write (Hurl 8.1 sends `Content-Type: application/json` for ```json, checked against a loopback server); fenced bodies (GraphQL too) edit between their fences, and JSON↔Text changes only the fence word; None removes the body (undoable). **Form** edits a `[Form]` section as rows (add, edit, remove, `#~` toggle, `{{` completion): the first field creates `[Form]` after the request's other sections (Hurl rejects it before `[Query]`), and None removes the section with its rows; **Multipart** does the same for `[Multipart]`: text parts, and file parts whose value is `file,path; type` (a paperclip picks the file, written relative to the request's folder with spaces, `#`, `{` and `\` escaped; Hurl has no escape for `;`). Only one kind of body is offered at a time, so switching between a text body, a form and multipart goes through None. An existing raw JSON body is written only while it parses (templates allowed), otherwise it waits, marked unfinished; one-line, file, base64/hex and raw XML bodies are read-only with Edit in Raw. **Closed (30 November, user decision):** the remaining forms (one-line, file, base64/hex, raw XML bodies) stay read-only with Edit in Raw, which satisfies "never rewrite what isn't proven"; making them editable is not planned.
- **S5.2 — Authentication (Basic, Bearer, API key, Digest/NTLM/Negotiate).** Implemented (30 November): an Auth tab per card (between Params and Body; "Auth •" when set) with a picker for None, Basic and Bearer token. **Basic** is a `[BasicAuth]` section (Hurl takes one `user: password` line; hurlfmt rejects a second): choosing it writes an empty `[BasicAuth]` after the headers, the first user typed creates its line (`:` escaped as `\:`), and a password typed before a user is refused and held. **Bearer** is an `Authorization: Bearer` header added after the headers; the token field edits only the text after "Bearer" (adding the space when it's missing), keeping the scheme word as written. Switching type removes the old kind and adds the new in one undoable change. Anything else that sets credentials is shown, never converted (`Editor/auth.ts` `authOf`): an Authorization header with another scheme, `[Options] user`, more than one source at once (e.g. `[BasicAuth]` plus an Authorization header), or a second `[BasicAuth]` line lock the picker with what's there and Edit in Raw. Disabled (`#~`) lines don't count. **Literal credentials** (a password, token, other Authorization credentials, or `[Options] user` password that isn't wholly `{{templates}}`) get a warning mark by the field, and saving the file asks once per tab ("Save anyway" / "Keep editing"; untitled saves too), through the same `confirmSave` hook as the secrets-file warning. **Added the same day:** **API key**, a header or `[Query]` row whose name reads as a key (`isApiKeyName`: X-API-Key, api_key, apikey, X-Auth-Token, access_token, key, token, *-Subscription-Key; pagination tokens and Idempotency-Key deliberately not), added as `X-API-Key:` after the headers, with a Header/Query picker that moves the line, and name/value edited as that list's cells (a name outside the list is held, marked; an API key in the URL itself is "other"). **Digest, NTLM and Negotiate** are `[Options]` `user: name:password` plus `digest`/`ntlm`/`negotiate: true` (curl's schemes; Hurl has no section for them): added under an existing `[Options]` or in a new one after the headers, switching between them renames only the switch, the user and password carry over to and from Basic, removing them leaves other options (and drops an `[Options]` left empty), and a user containing `:` is held (curl splits at the first). `[Options] user` without a switch, a switch without a user, or two switches stay "other". Every intermediate state the tab writes was checked against hurlfmt 8.1. Tests: `describe("auth")` in `tests/visualEditing.test.ts`. Accepted with the sprint (1 December).
- **S5.3 — Limited assertions/captures.** Captures pulled into Sprint 4 (24 November): a Captures tab per card lists the response's `[Captures]` rows (name, then the query and filters as written, e.g. `csrf: xpath "string(//input[@name='csrf']/@value)"`), with add, edit, remove and the `#~` enable toggle. A new capture goes after the last one, or in a new `[Captures]` after the response's status line and headers (Hurl requires it before `[Asserts]`), or, with no response yet, after a new `HTTP *` (any status, so nothing is asserted). Queries are edited as text: any visual edit that would turn a readable request into a syntax error (a half-typed query, an unclosed `{{`) is refused and held in its field, marked, until it reads. **Assertions** implemented (30 November; user decision: structured pickers for every variation, not text): an Asserts tab per card with the expected **Status** (the `HTTP` line's code, `*` allowed; typing one with no response adds `HTTP <code>`) and one row per `[Asserts]` line. Each row has pickers for the query (all 18 Hurl 8.1 queries, with argument fields, a certificate-attribute picker and a cookie name + attribute), any chain of filters (all 32, with their arguments; add, change, remove), a `not` toggle, the predicate (all 26), and the value's kind (String, Number, Boolean, Null, Variable, Regex, Hex, Base64, File — only the kinds that predicate takes) with its content. The catalogue is `Editor/asserts.ts`; every default it writes was checked against both the grammar and the bundled hurlfmt 8.1. Each change rewrites only its own part (`patches.ts` `assert` intent), so spacing and trailing comments survive; switching to a predicate that doesn't take the value's kind converts it (`matches /a/` → `== "a"`). Quoted and regex content shows escapes as written, and only an unescaped `"` or `/` is escaped on write. Rows toggle with `#~` like other rows; disabled lines are read by parsing their text alone, and one that isn't an assertion shows as text. Under the rows sits a muted `status == 200` with a **+** over it (user decision: an add button like Add request, not a blank form that looks already added); clicking it writes that line, which becomes an ordinary editable row with a new placeholder beneath. A new assertion goes after the last one, in a new `[Asserts]` at the response's end (after `[Captures]`), or after a new `HTTP *`. Known limits: fenced ``` and backtick values show read-only with Edit in Raw (the grammar rejects fenced assert values outright, which makes that request read-only); a new regex argument is written quoted (an existing `/re/` keeps its form). Tests: `describe("asserts")` in `tests/visualEditing.test.ts`. Accepted with the sprint (1 December).
- **S5.5 — Variable completion.** Pulled into Sprint 4 (24 November): typing `{{` offers names in the raw editor, Visual bodies and every Visual field — the chosen environment's variables and secrets (names only: Rust `environment_variable_names` never returns values), the enabled captures of the requests above, and Hurl's `newUuid`/`newDate`. Enter or Tab inserts the name and closes the template.
- **S5.6 — Request flows.** Implemented (24 November): each Visual card shows its request's part of the file's last run — a status chip in its header (green when its assertions passed), and at its foot the time, the values it captured for the requests below (Rust reads Hurl's report `captures`, text as-is, other JSON as JSON; `redact` captures arrive as `***`, and environment secrets are masked like the rest of the result), failed assertions, and the run's error when it stopped there (Hurl reports it by line; it belongs to the last request starting at or above it). Requests after the stop say "Not reached in the last run"; a result from before the latest edits says so. **Run to here** on a card runs requests 1–N (`hurl --to-entry N`), so a login flow can be checked step by step; **View response** shows that request in the response panel (restoring it if minimized).
- **S5.4 — Integrated authoring.** Wire Params, Headers, Body, Auth, and Assertions into the request screen with clear unsupported/read-only states. Extend the golden tests and execution examples for each newly supported construct. **Progress (30 November):** every tab is wired into each card (Headers, Params, Auth, Body, Captures, Asserts) with its read-only state. The supported visual syntax matrix is written in the Project Specification (§3.2, "Supported visual syntax"). `describe("integrated authoring")` edits body, auth, status and an assertion on one request beside `[Cookies]`, `[Options]`, duplicate headers, comments and `#~` rows, compares the whole file, undoes back to the original, and the result passes hurlfmt 8.1. That test found that the comment heading the next request was treated as the end of the one above: removing a trailing section or a request deleted it, and a new body, `[Captures]`/`HTTP *` or `[Asserts]` went below it. Fixed: sections and insert points now end above trailing blank lines and plain `#` comments (`projection.ts` `beforeTrailing`; `#~` rows stay), and a request's range takes in the comment lines directly above it and ends where the next one's start, so a comment separated by blank lines belongs to neither. The end-to-end run was confirmed by the user with the sprint (1 December).

Acceptance:

- Create/edit a JSON request with variable-backed auth and a basic assertion, run it, inspect pass/fail results, save, and execute the same `.hurl` file outside Hurli.
- Body/auth/assertion edits preserve all unrelated syntax; unknown sections and duplicate headers survive the complete workflow.
- The supported visual syntax matrix is explicit. Unsupported source is never silently dropped to make the UI editable.

**Accepted (1 December):** the user closed the sprint after the native checks of auth and assertions and the end-to-end run (acceptance 1). At closing, `bun test` (89 pass), `tsc` and the production build ran clean, and every state the Auth and Asserts tabs write passes the bundled hurlfmt 8.1. Acceptance 2 is covered by `describe("integrated authoring")` and the per-edit byte-for-byte tests; acceptance 3 by the matrix in the Project Specification (§3.2).

Deferred: a GraphQL visual builder; structured pickers for captures (they could reuse the assertion query/filter pickers); per-row pass/fail marks from the last run (failures already show at the card foot). (Form and multipart row editors and multi-entry visual authoring landed in Sprint 4.)

## Sprint 6 — Daily-use quality

**Goal:** make the full workflow dependable using keyboard navigation and realistic file sizes.

Implementation:

- **S6.1 — Navigation completion.** Filename quick-open, command palette, Cmd/Ctrl+Enter execution, correct Escape behavior, tab focus/closing, and editor shortcut precedence. Choose one owner for each hotkey; do not register competing Workbench/CodeMirror handlers. **Implemented (1 December):** **Open File by Name** (Cmd/Ctrl+P, File menu, palette): the open collection's files from the scanned tree, ranked name prefix, name, path, then the query's characters in order; at most 50 listed (`Workbench/findFiles.ts`; under 50 ms per keystroke over 2,000 files, tested). It shares a `Picker` with the command palette: a fixed-height result list (the dialog never resizes, so the field stays put), compact rows, and an icon per row (commands carry Workbench's `icon`; files use the tree's file icons; Show timings, a development-only command, uses a flask). **One owner per shortcut:** Cmd/Ctrl+N, O, P, S, W, F, Enter, K and comma are all handled by WorkspacePlugin's capture listener, so they work inside CodeMirror and Visual fields too; Cmd+K and Cmd+, were Workbench (tinykeys) hotkeys, which skip editable targets, and are no longer registered there. **Escape:** an expanded response pane closes on Escape only when nothing nearer took it (a dialog, popover, list or menu, the viewer's search panel, a field's variable menu, which now marks the key handled); dialogs, rename fields and the variable menu already closed themselves. Tests: `tests/navigation.test.ts`. **Acceptance pending** the user's native check.
- **S6.2 — Accessibility and layout.** Keyboard-operable tree, tabs, resize handles, and dialogs; focus restoration; names for icon controls; restrained status announcements; light/dark contrast and reduced motion. Keep controls usable at the agreed minimum desktop window size. **Reviewed (1 December):** icon-only buttons all have names (a scan of every `<button>` found none without); the minimum window is 560 × 480 (`tauri.conf.json`); movement animations have `prefers-reduced-motion` fallbacks and spinners are `motion-safe` (what remains are 100–150 ms colour fades); text tokens pass WCAG AA in both themes (muted neutral-600 on white and neutral-400 on neutral-950 are well above 4.5:1; method colours are -700 / -400; the amber literal-credential icon is above 3:1); dialogs restore focus to what opened them; the tree, tabs and response divider work by keyboard. Known gap: Workbench's sidebar resize handle has no accessible name (it is the library's). **Pending** the user's check at the minimum window size and with VoiceOver.
- **S6.3 — Non-happy states.** Empty collections, no selection, unreadable files, missing variables, offline/DNS failures, stale results, interrupted runs, sidecar failures, and recovery after an app restart. Preserve edits on recoverable UI errors; document any crash-recovery limitation. **Implemented (1 December):** **Missing variables:** Hurl's "Undefined variable" (exit 3) is classified as its own failure (`variable` in `report.rs`) and the outcome names it: "{{token}} has no value at line 1. Choose an environment that sets it, or capture it in an earlier request." **Restart recovery:** the open folder and its saved files' tabs (and the active one) are saved as they change and reopened at the next start (`Collections.restoreSession`); a folder that's gone is dropped, files that are gone are skipped. **Crash-recovery limitation:** unsaved edits are not kept across a restart. A normal quit, Close, or opening another folder asks about them first; after a crash or force quit they are lost. Already in place: empty and no-folder states, cancelled, time-limited and engine-launch outcomes (`Outcome.tsx`), connection/DNS/TLS/timeout classification. Tests: `classifies_failures_from_exit_codes_and_curl_codes`, `tests/execution.test.ts`. **Acceptance pending** the user's native check (restart with tabs open; a run with an unset variable).
- **S6.4 — Performance budget.** Agree representative small/large documents, directory sizes, response sizes, and interaction budgets. Bound parsing/projection and response rendering; add pagination/virtualization or a parser worker only when measured behavior justifies it. **Samples and budgets agreed (1 December):** samples in `examples/samples/` (see its README; `task bench` regenerates and times them): request files S (1 request), M (50), L (577, just under the 128 KB Visual cap) and XL (1.5 MB, Raw only); a large folder (2,000 `.hurl` files in 200 folders up to five deep, plus 5,000 skipped files; generated, not committed); responses from a local server (10 KB and 5 MB JSON, 50 MB text, 200 MB binary, 20 MB PNG). Budgets, release build on the user's Mac, medians: Raw keystroke < 16 ms on L, < 50 ms on XL; Visual keystroke until written < 50 ms on L; open a file < 150 ms (L), < 500 ms (XL); Raw↔Visual < 200 ms on L; open the large folder < 500 ms (background reads excluded); open-by-name results < 50 ms per keystroke over 2,000 files; 5 MB JSON shown < 300 ms after the run, no scroll frame over 50 ms; 50 MB raw response shown < 1 s; under 500 MB memory with the 50 MB response open. **First measurements (1 December, headless; `examples/samples/bench.ts` under Bun):**

| Measurement | Median | Budget |
|---|---|---|
| Projection, S / M / L | 0.5 ms / 33 ms / **4,063 ms** | — |
| Visual keystroke, L (first or last request) | **12,200–12,400 ms** | 50 ms |
| Visual keystroke, M | **97 ms** | 50 ms |
| Raw keystroke (edit + highlight re-parse), L | **48 ms** | 16 ms |
| Raw keystroke, XL | 2.4 ms (no highlighting: files over 128 KB aren't highlighted) | 50 ms |
| Pretty JSON, 5 MB | 130 ms | (part of 300 ms) |
| Folder scan, large folder (Rust, release) | 10 ms | (part of 500 ms) |

Findings: projection parses each request separately over the blanked text before it, so it is quadratic in file size; a Visual keystroke runs it three times (before and after the edit, then the card's refresh). One whole-file parse plus projection of L takes about 35 ms. Highlighting re-parses the whole file per keystroke (45 ms on L). Not yet measured (needs the app): opening files, Raw↔Visual, tree rendering, response display, scrolling, memory; open-by-name doesn't exist yet (S6.1). **Fixed (1 December):** `HurlParser` keeps the last tree and re-parses incrementally (the edit is the span between the old and new text's common prefix and suffix); projection uses that one whole-file tree when it parses cleanly and its requests are the ones `requestStarts` finds, and otherwise parses each request alone with tree-sitter's included ranges (offsets stay the document's, cost stays linear); the last two projections are cached by text, so a Visual edit's before/after and the card's refresh parse once. Highlighting colours only CodeMirror's viewport (again on scroll). Tests: `describe("parse paths")` (a broken request leaves the others as the clean parse reads them; 40 random edits project and highlight like a fresh parse). After:

| Measurement | Before | After | Budget |
|---|---|---|---|
| Visual keystroke, L | 12,200–12,400 ms | **12 ms** | 50 ms |
| Visual keystroke, M | 97 ms | **1.1 ms** | 50 ms |
| Raw keystroke, L (edit + re-parse + viewport colours) | 48 ms | **2.3 ms** | 16 ms |
| Projection, first open, L | 4,063 ms | 34 ms | — |
| Projection after an edit, L | — | 11 ms | — |
| Per-request fallback (L with a syntax error) | ~4,000 ms | ~100 ms | — |

Files over 128 KB are still neither highlighted nor shown visually; with incremental parsing that cap could rise, but only the first parse of such a file would need measuring first. **Visual tab switching (1 December, user report):** Raw switched quickly between M and L, Visual didn't: Visual mounted every card (L: 56,791 elements; in happy-dom 31 s to mount and 1.9 s to re-render, against 0.5 s / 0.18 s for M), and every keystroke re-rendered all of them. Fixed: the card list is virtualized with `@tanstack/react-virtual` (user decision, over a first IntersectionObserver version that mounted cards within 800 px and could show gaps on fast scrolls): only the cards in view plus three either side are mounted, each card's height is measured as it renders (220 px estimated until then), the scroll position is corrected when a card above the view changes height (the browser's own scroll anchoring is off on the editor so the two don't fight), the card holding focus stays mounted when it scrolls away, and a newly added card is scrolled to so it mounts and takes focus. Each card's expanded state and tab are kept by the list (`CardView`) so a card that comes back looks as it did. Known limit: a half-typed new row or an unchosen body type in a card that leaves the mounted range is dropped. happy-dom after (layout stubbed): L opens with 7 cards mounted in 51–110 ms; scrolled to 60,000 px it shows cards 255–264; at most 10 are mounted. **Confirmed by the user in the app (1 December):** Visual tab switching between M and L, typing, and scrolling L. **Memory (user, 1 December):** 68.6 MB with the 50 MB text response open (budget 500 MB); to confirm it includes WebKit's separate web-content process, where the page and the response text live. Still to measure in the app against the budgets: file open, Raw↔Visual, tree rendering, response display and scrolling; open-by-name waits for S6.1. **In-app timings (1 December):** Hurli now records "Open file" (opening a file or switching tabs until the editor shows), "Raw ↔ Visual", and "Response shown" (a run's end until its body is shown), each measured to the frame after it paints; **Show timings** in the command palette lists the latest of each (`Workbench/timing.ts`). Development builds only (user decision): release builds neither record nor list them, so these read as upper bounds against the release budgets (React's development mode is slower). Open-by-name is measured headless (above).
- **S6.5 — Lifecycle hardening.** Temporary-artifact retention and cleanup, app shutdown, run cancellation across tabs, and preference recovery. Keep all telemetry and remote update checks absent unless separately authorized as product work. **Implemented (1 December):** run cancellation across tabs and app shutdown landed with S6.6; preferences already fall back to defaults when saved values are unreadable (`EditorSettings`, `Appearance`). Run folders are released when a file is re-run, when its tab closes, and at exit; folders a crash left behind (`hurli-run-*`, `hurli-scratch-*` in the temp folder, which can hold response bodies and environment secrets) are deleted at the next start once untouched for a day (`execution::sweep_stale`, tested; the day keeps another Hurli window's live runs safe). **Dropped (user decision, 1 December):** "local package hot reload" belonged to the Workbench library, not Hurli. Pending deletions (`.hurli-deleted-*` beside the deleted file) that a crash interrupts are left in place, hidden from the tree, rather than deleted automatically.
- **Run only this request** (user request, 1 December). In a file with more than one request, each card after the first has two run buttons: **Run only this request** (Play; Hurl's `--from-entry N --to-entry N`) and **Run to here** (requests 1–N, now its own icon, an arrow down to a line); the first card's single Play runs just that request. A run records the requests it covered (`Entries` in `Execution`), so cards outside it show no last-run result rather than "Not reached". Hurl keeps each entry's own index in the report with `--from-entry`, so results land on the right card (checked against Hurl 8.1). A request run alone has none of the earlier requests' captures; an unset one fails as "Missing variable" naming it (S6.3). Tests: `runs_one_entry_alone` (entry 2 of 3 against a loopback server, reported as index 2) and `tests/execution.test.ts`. **Acceptance pending** the user's native check.
- **S6.6 — Concurrent runs.** Replace S2.2's one-run-at-a-time stand-in with a Rust registry of sidecar processes keyed by execution ID, so different files run at once. Each run keeps its own Cancel, time limits, kill-and-reap, and run folder; app exit stops them all. A file still has at most one run: Send on a running file does nothing (it does not queue or restart). Execution state tracks active runs per file path, so each tab's spinner, the response pane, renames/moves, and stale-result handling follow their own file. No collection-wide "run all" or concurrency cap until there is a need for one. **Implemented (1 December):** Rust's `Runner.active` is a registry of runs keyed by run ID (`HashMap<String, Running>`), each with its own cancel channel, time limits, kill-and-reap and kept report folder; its `Lease` removes only its own entry; `run_hurl` refuses a second run of the same saved file. Quit cancels every run and waits for all to reap (`Runner::cancel_all`). Moves and deletes still wait for every run to finish (a run reads files beside its own; ponytail-noted, scope it to the run's folder if it gets in the way). In the UI, `Execution.state.running` maps each file path to its run; Send (and Cmd/Ctrl+Enter, Run in the tree, Run to here) does nothing on a file that is already running; each tab's spinner, Cancel button, response pane and request cards follow their own file; Cancel stops only that file; a run follows its document through a first save or rename. Tests: `concurrent_runs_cancel_independently` (two runs in flight at once against two loopback servers; cancelling one closes its socket while the other completes with its body) and `registry_tracks_runs_by_id` in `execution.rs`; `tests/execution.test.ts` (two files at once, per-file state, Send on a running file is a no-op, cancel one, a rename mid-run, stop cancels all). Checks: `bun test` 93 pass, `cargo test` 23 pass, `tsc` and the build clean. **Confirmed by the user in the app (1 December):** concurrent runs, independent Cancel, and quitting with runs in progress.

Acceptance:

- Complete open → edit → environment selection → run → inspect → save using the keyboard alone.
- UI state stays coherent across rapid tab changes, cancellation, external file changes, and window resizing.
- Two or more files run at once; cancelling, timing out, or failing one leaves the others running and their results intact. Quitting stops every run.
- Agreed large-file/response scenarios remain within recorded budgets when profiling is authorized. Secrets stay out of logs and diagnostic copies.

Deferred: cloud features, team workflows, custom themes, and speculative performance frameworks.

## Sprint 7 — Packaging, documentation, and release

**Goal:** produce a release candidate that works independently of the developer's machine.

Implementation:

- **S7.1 — Reproducible dependencies.** Finalize local package snapshot staging, lockfile/install instructions, exact Hurl/hurlfmt versions, grammar WASM asset, licenses, and checksums. CI must not depend on `/Users/josephraub` or mutable Mulligan `node_modules`.
- **S7.2 — Platform packages.** Package sidecars for the declared target matrix and validate capabilities, resource paths, executable permissions, process cancellation, and native file dialogs. Set real app metadata/icons. Sign/notarize where applicable once credentials are supplied.
- **S7.3 — Authorized release checks.** Run the source-preservation corpus, Rust/filesystem/process integration checks, UI accessibility flows, and packaged end-to-end smoke scenarios after explicit instruction. Choose the desktop E2E driver based on actual target support; browser-only tests cannot prove native Tauri behavior.
- **S7.4 — User and contributor docs.** Getting started, sample collections, variable files/secrets, supported visual syntax, raw fallback, keyboard shortcuts, CLI/CI equivalence, local package setup, troubleshooting, and known limits.
- **S7.5 — Release candidate review.** Fix release blockers, record evidence per platform, prepare artifacts and release notes, and obtain any separate publication authorization before distribution.

Acceptance:

- Packaged Hurli opens and runs `.hurl` files on every supported target without accounts, a system Hurl installation, or the Mulligan source tree.
- The full MVP workflow and preservation gate have executed evidence, with no unresolved source-loss, unauthorized-write, or secret-disclosure defects.
- Missing signing credentials or unexecuted checks are explicit release blockers; an unsigned build or unverified target is not labeled release-ready.

## Sprint 8 — Encoded and binary responses (post-MVP)

**Goal:** no response body is a dead end. Today a body that isn't valid UTF-8 shows only its type, size, and Save (images preview). That includes text sent compressed, such as `GET https://httpbin.org/brotli` (JSON with `Content-Encoding: br`), because the viewer reads the bytes Hurl kept, still encoded.

Implementation:

- **S8.1 — Content-Encoding decoding.** When Rust streams a kept body to the viewer, undo `br`, `gzip`, `deflate`, and `zstd` (including stacked encodings, in reverse header order) before the UTF-8 check, so decoded text gets the normal viewer: colouring, Pretty, Find, Copy, and the XPath/JSONPath/assert menu. Show a "Decoded from br" note and the decoded size beside the transfer size. Save offers the decoded body and the exact bytes received. Bound decoded output by the viewer limit so a decompression bomb cannot exhaust memory; an unknown or failed encoding falls back to today's binary view with the reason.
- **S8.2 — Hex view.** For bodies that are binary after decoding (protobuf, PDF, archives, unknown types): offset, hex, and ASCII columns, streamed in chunks like the text viewer and capped at the response budget, with Find by hex bytes or text and Copy of a selected range as hex. Images keep their preview, with Hex as a second view.

Acceptance:

- `GET https://httpbin.org/brotli`, `/gzip`, and `/deflate` display as formatted JSON with the decoded note; Save can produce both the decoded JSON and the original encoded bytes, byte-for-byte.
- A body over the viewer limit after decoding shows its first part with the existing "Showing the first…" note, and memory stays bounded.
- A binary body (for example `GET https://httpbin.org/image/png` viewed as Hex, or a zip) shows correct offsets and bytes, scrolls smoothly at the size cap, and copies selected ranges as hex.

Deferred: protobuf/msgpack decoding, structural previews (PDF pages, archive listings), and editing bodies.

## Quality gates and scope control

Tests should accompany the relevant implementation work; their execution remains subject to the explicit-instruction rule above. Review acceptance at sprint boundaries and carry incomplete work visibly into the next estimate.

| Risk | Planned evidence | Introduced |
| --- | --- | --- |
| Mutable local SDK packages and peer mismatches | Recorded source provenance; dependency/bootstrap checks when authorized | S0; reproducible staging completed S7 |
| Source loss or wrong offsets | Golden byte comparisons, Unicode/CRLF cases, undo/redo and stale-version scenarios | S0, expanded S4–5 |
| File overwrite or root escape | Rust cases for revisions, symlinks, atomic save failures, and unauthorized paths | S1, expanded S3 |
| Hurl schema/relative-path assumptions | Recorded pinned-engine observations; inline adapter tests for chained entries, bodies, and failure outputs | S0, expanded S2 |
| Resource leaks and huge responses | Process cleanup/cancel scenarios, disk-backed body handles, bounded rendering | S2, expanded S6 |
| Environment and credential leakage | Variable precedence cases, masking, persistence warnings, and log inspection | S3, expanded S5–6 |
| Accessible shell integration | Keyboard flow, focus return, tree/tab semantics, and resizing | S1 onward; completed S6 |
| Packaging surprises | Target matrix, early sidecar packaging evidence, final packaged smoke results | S0 and S7 |

Scope reductions may remove advanced visual coverage, rich binary previews, or optional convenience interactions. They must not weaken authoritative `.hurl` storage, safe writes, raw editing, source preservation, multi-entry execution visibility, cancellation, or Hurl-only transport.

## Release boundary and deferred backlog

MVP is complete when a developer can open a folder, browse files accessibly, edit raw or supported visual Hurl, choose an environment, execute an unsaved snapshot using bundled Hurl, inspect every response, cancel, save safely, and use the same files in terminal/CI workflows.

Keep these out of the initial sprint commitment: cloud sync/accounts/teams, telemetry, SQLite, import/export, OS keychain integration, disk response history, autosave, external Hurl overrides, advanced visual body/assertion editors, and dropping files from the OS file manager. Revisit them after the MVP workflow is reliable.

Before Sprint 0 closes, record the selected Hurl release, grammar and license, package manager, local dependency snapshot strategy, supported OS/architecture matrix, relative-file execution semantics, and revised delivery estimate. The remaining sprints depend on those concrete decisions, not assumptions about third-party APIs.
