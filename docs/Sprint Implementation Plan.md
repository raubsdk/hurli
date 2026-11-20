# Hurli sprint implementation plan

Planning baseline: 20 November 2026. Source: [Project Specification](<Project Specification.md>).

This plan delivers the specification's local-first Hurl desktop client using **`@artisansdk/architect` and `@artisansdk/workbench` from local files**. That user decision supersedes the specification's shadcn installation, shell, and component recommendations. Tauri 2, React 19, Tailwind 4, React Aria, CodeMirror, Tree-sitter, and Hurl remain the intended stack.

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
| `@artisansdk/architect` | Mulligan application's installed package, version `0.7.4` | `file:../mulligan/apps/mulligan-app/node_modules/@artisansdk/architect` |
| `@artisansdk/workbench` | Mulligan's actual package directory, version `0.1.0` | `file:../mulligan/packages/workbench` |
| `@raubjo/tooltip` | Local package also used by Mulligan; Workbench imports its runtime and stylesheet | `file:../mulligan/packages/tooltip` |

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

This is an additive fragment; preserve Hurli's other required dependencies. Installation belongs to Sprint 0 and has not been performed as part of writing this plan.

Resolve these integration details in Sprint 0:

1. Select and record one package manager and commit its lockfile. Pin the local package source revisions/snapshots used for the sprint; a mutable `file:` directory is not reproducible solely because a lockfile exists.
2. Workbench and Tooltip declare TypeScript `^5`; Hurli currently declares `~6.0.3`. Plan to use a compatible TypeScript 5 release, retaining the existing Vite setup unless an actual incompatibility requires a change. Do not hide the mismatch with forced peer installation.
3. Provide Workbench's `valtio` v2 peer and Architect's `reflect-metadata` peer. Keep React/React DOM aligned on one React 19 version and prevent duplicate React or Architect instances across local packages. Ensure Workbench resolves the local Tooltip dependency as well, using the selected manager's override mechanism if necessary.
4. Workbench exposes TypeScript source through its package exports; Architect's ordinary browser exports point at `dist/`. Preserve Architect's compiled package files. Do not assume a local source checkout can substitute without a build.
5. Import `@artisansdk/workbench/react/style.css`, add Tailwind 4 integration, and explicitly include local package sources in Tailwind scanning only where utility classes require it. Handle Vite external-directory access and dependency deduplication narrowly if needed.
6. Document whether local changes require reinstalling, since `file:` behavior depends on the package manager. Do not assume a live symlink or change the Mulligan packages as part of routine Hurli work.
7. Architect currently resolves through Mulligan's installed `node_modules` tree. This is usable for local development but fragile after Mulligan reinstalls. Before CI/release, stage exact package snapshots in a documented directory layout and install them using `file:` paths; include transitive dependencies, licenses, and checksums. Release artifacts must run without the Mulligan checkout.

## Architecture and UI decisions

| Responsibility | Implementation direction |
| --- | --- |
| Application lifecycle and services | Architect `Application`, service providers, and React `ContextProvider`/`useService`; follow Mulligan's integration pattern without copying its product services |
| Shell and UI commands | One Workbench instance, React `Shell`, plugins, tools, screens, modals, command palette, and hotkeys |
| Collection navigation | React Aria Tree inside a Workbench primary-sidebar tool |
| Main workspace | A Workbench request screen containing request tabs, composer, and vertically resizable response inspector |
| Settings and environment dialogs | Workbench screens/modals; one owner of focus and keyboard behavior per widget |
| Styling | Workbench skin plus a small shared neutral light/dark token layer; Tailwind for product layout; no parallel shadcn shell or bespoke component framework |
| Common controls | Reuse suitable package exports; use React Aria/native controls for gaps. Workbench is an application shell, not a complete form component library |
| Document state | One authoritative CodeMirror document controller per open file; syntax tree and visual fields are derived, never independently persisted |
| Other frontend state | Architect services and Workbench state for lifecycle/session metadata; use existing Valtio only where useful, keeping editor text out of duplicate stores |
| Native boundary | Rust services own authorized roots, safe writes, sidecar execution, output handles, and cleanup |
| Request transport | Bundled Hurl exclusively; do not use Architect's HTTP client, browser fetch, or a second Rust HTTP path to execute requests |

Suggested first providers are Workbench, Collections/Documents, Execution, and Preferences/Environments. Create providers as their workflows arrive, not an empty framework of future modules. Keep the specification's editor/native module boundaries; adapt frontend composition to Architect providers and Workbench plugins. Stop Workbench and dispose listeners/services during teardown and hot reload.

Keep the specification's sparse toolbar, sidebar, tabs, and composer/response split. Record the shell composition and shared tokens before implementing the full UI. Support light/dark mode without inheriting Mulligan's branding. Persist layout and preferences outside collection folders.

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

The critical path is local package integration → authoritative document controller → safe execution → verified source patching → packaged release. Start packaging feasibility in Sprint 0 and preserve it throughout; do not discover unsupported sidecar targets in Sprint 7.

## Sprint 0 — Integration and first complete path

**Goal:** expose the highest-risk assumptions with one small working request flow.

Implementation:

- **S0.1 — Local UI bootstrap.** Apply the file dependencies and compatibility decisions above. Replace the starter view with an Architect-backed Workbench shell containing one request screen, one open-file action, and a minimal response area. Record package provenance and a short UI brief/token map.
- **S0.2 — Hurl contract spike.** Select a pinned Hurl/hurlfmt release and record binary provenance, licenses, checksums, supported targets, actual JSON/body outputs, diagnostics, variable-file syntax/precedence, and relative-file resolution. Capture a successful response, assertion failure, and multi-entry result as adapter fixtures. Use a local fixture HTTP server, not a live external API.
- **S0.3 — Parser and offsets spike.** Evaluate grammar license and coverage using representative Hurl syntax. Load WASM locally, inspect the actual web-tree-sitter binding's position units, and establish one explicit CodeMirror/parser offset adapter. Include emoji, accented text, CRLF, comments, and malformed syntax. Do not assume every binding exposes UTF-8 byte offsets identically.
- **S0.4 — First complete path.** Open a user-selected fixture under an authorized root; show it in CodeMirror; change only its method token through a tiny visual control; execute the unsaved snapshot through Rust and bundled Hurl; display status and body. Keep explicit save separate from execution.
- **S0.5 — Packaging feasibility.** Define the supported OS/architecture matrix and sidecar acquisition path, exercise an initial packaged sidecar launch when checks are authorized, and identify signing/notarization requirements. Record blockers and revised estimates.

Acceptance:

- The demonstrated request flows through the actual Workbench UI, document controller, Tauri boundary, and Hurl engine.
- A method edit changes only the intended span and supports undo; executing leaves the source file on disk untouched.
- Unicode position behavior, Hurl output schema, temp-file working-directory semantics, and grammar limitations have written decisions and representative fixtures.
- Local package resolution and sidecar targets have recorded evidence once verification is authorized. No unsupported target is silently counted as working.

Deferred: full collection browsing, complete response inspector, broad visual controls, and production filesystem operations.

**Checkpoint:** review the first interaction flow and risk findings before expanding it. If grammar coverage is inadequate, scope the necessary grammar work explicitly; keep raw editing viable and revise the visual-editor estimate instead of promising unsafe edits.

## Sprint 1 — Safe collections and raw editing

**Goal:** make Hurli useful as a local Hurl file editor.

Implementation:

- **S1.1 — Authorized collections.** Native folder selection, recent folders, nested `.hurl` discovery, and Rust-enforced root boundaries. Define symlink handling and permission/missing-directory states before exposing mutations.
- **S1.2 — Accessible file tree.** React Aria selection, expansion, focus, typeahead, arrow/Home/End navigation, file/folder icons, and method labels where safely derived. Host it in the Workbench sidebar tool.
- **S1.3 — Documents and tabs.** One controller per file, raw CodeMirror editing/search, unsaved indicators, active tabs, dirty-close/quit prompts, explicit save, and invalid-source editing. Preserve undo state across tab changes.
- **S1.4 — Safe persistence.** Atomic replacement where supported, revision checks before saving, and a conflict dialog that preserves the unsaved buffer. Define read-only files and save failures. Add pane resizing and local preference persistence.
- **S1.5 — First shortcuts.** Register Open, Save, Close Tab, and editor Find with appropriate focus handling. Add Hurl syntax highlighting with documented fallback when the grammar cannot classify a construct.

Acceptance:

- Open a nested collection, navigate with the keyboard, edit two files, switch tabs, save, close, and reopen without unintended text changes.
- Merely opening/parsing a file never writes it. Invalid Hurl can still be edited and saved.
- An external modification between open and save produces an explicit conflict; neither disk text nor the unsaved buffer is silently discarded.
- Outside-root and symlink-escape mutations are rejected by Rust, independently of UI checks.

Deferred: file-management menus/watchers to Sprint 3; full execution behavior to Sprint 2.

## Sprint 2 — Reliable Hurl execution and responses

**Goal:** make arbitrary supported raw Hurl workflows runnable and inspectable.

Implementation:

- **S2.1 — Snapshot lifecycle.** Run the current unsaved document with execution ID, document version, selected environment identity, and isolated temporary artifacts. Preserve the documented collection-relative file behavior. Use safe argument arrays and only the pinned sidecar.
- **S2.2 — Process management.** Registry keyed by execution ID, explicit Send/Cancel state, timeout handling, bounded output, process termination/reaping, and cleanup on success, failure, cancellation, or application exit. Ignore stale results for newer runs.
- **S2.3 — Output adapter.** Normalize actual pinned Hurl output into per-entry results, duplicate-preserving headers, body handles, timings, assertions, exit status, and classified errors. Keep response bytes independent of metadata and preserve available partial results when a later entry fails.
- **S2.4 — Response inspector.** Body, Headers, Timing, and Tests tabs; status/duration/size; text/raw/JSON/XML display; Copy, Save Body, Search, and Wrap. Keep original bytes available. Offer metadata and save for binary content, with safe previews only where supported.
- **S2.5 — Workflow selection.** Show every executed entry in order and select its response. MVP Send runs the whole file, including chained captures; do not misleadingly promise standalone execution of a selected entry that depends on earlier requests.

Acceptance:

- An unsaved multi-entry file runs without saving and exposes each available response, including non-2xx and assertion-failure bodies.
- Syntax errors, assertion failures, timeout, TLS, and launch failures have distinct useful states.
- Cancel stops the process, releases artifacts, and permits another run. Large/binary bodies do not require unbounded IPC strings or UTF-8 decoding.
- Relative uploads/referenced files work under the recorded resolution contract. Response HTML is text by default; external links require explicit action.

Deferred: variable-file management to Sprint 3; optional rich binary previews and persistent response history are outside MVP.

## Sprint 3 — Environments and filesystem operations

**Goal:** support everyday collection maintenance and environment switching.

Implementation:

- **S3.1 — Variable files.** Discover/select/create/edit Hurl-compatible variable files. Document precedence using the pinned engine; execute with the chosen environment and any supported local override without rewriting `.hurl` files.
- **S3.2 — Secret handling.** Use ignored local files initially, mask sensitive values in UI diagnostics/logs, avoid exposing values in error messages, and warn before persisting credentials into tracked files. If Git status cannot be established, say so rather than claiming the destination is ignored. Define temporary secret-file permissions and cleanup.
- **S3.3 — Collection mutations.** New Request, New Folder, Rename, Duplicate, Delete with confirmation, and Reveal in Finder/Explorer. Handle collisions, case-only renames, failed operations, open/dirty tabs, and authorized-root boundaries consistently. State clearly when deletion has no undo.
- **S3.4 — Watcher reconciliation.** Debounced filesystem events, clean-buffer reload, dirty-buffer conflict handling, and missing/renamed-file states. Reconcile the application's own writes without duplicate tabs or reload loops.
- **S3.5 — Preferences.** Remember recent folders, selected environment, pane sizes, theme, and editor preferences outside the collection. Register associated Workbench commands/modals.

Acceptance:

- The same request runs against two fixture environments with correct precedence and no secret values in diagnostics.
- Rename/delete/create operations keep tree selection and tabs coherent; cancellation or failure does not lose a dirty document.
- External save/rename/delete updates the UI while preserving user edits; denied or missing folders remain recoverable.

Deferred: OS keychain, drag-and-drop moves, autosave, and disk response history. Ordinary safe rename is included; drag-and-drop waits for proven move behavior and an explicit follow-up scope.

## Sprint 4 — Source-preserving visual essentials

**Goal:** support common visual edits with a strict preservation guarantee.

Implementation:

- **S4.1 — Incremental projection.** Build supported field projection from the parser, shared offset adapter, and document version. Reject stale patch ranges and re-derive them after edits. Parsing never creates an alternative persisted request model.
- **S4.2 — Patch engine.** Add smallest-span replacements/insertions/deletions as CodeMirror transactions with undo/redo. Preserve unrelated source, line endings, comments, interpolation, whitespace, order, and duplicate headers.
- **S4.3 — Method and URL.** Add editable method/URL controls and raw/visual switching backed by the same document. Scope MVP visual editing to supported single-entry files; multi-entry files remain fully editable/executable in raw mode.
- **S4.4 — Headers and query parameters.** Edit ordered rows with stable source identities. Handle duplicate keys and URL-encoded versus section-based params deliberately. Omit checkbox/disable behavior until it has a lossless Hurl source representation; never maintain hidden request semantics outside the file.
- **S4.5 — Diagnostics and fallback.** Run hurlfmt for validation only, map diagnostics to source, mark ambiguous fields read-only, and offer Edit in Raw at the relevant range. Version diagnostics so an old result cannot overwrite current feedback.
- **S4.6 — Preservation corpus.** Add golden fixtures for each supported edit, Unicode/CRLF, missing/invalid nodes, comments, duplicate fields, unsupported sections, and raw-to-visual transitions.

Acceptance:

- For every supported edit, byte comparisons show changes only in the intended source span; undo/redo/save/reopen preserve the expected text.
- Visual editing after an intervening raw edit cannot apply a patch using stale offsets.
- Unsupported or malformed syntax remains editable in raw mode; safe unrelated controls can remain usable.
- Switching modes alone changes no source and never invokes an automatic formatter.

Deferred: body/auth/assertion controls to Sprint 5; selected-entry visual editing for multi-entry files remains post-MVP.

## Sprint 5 — Bodies, authentication, and assertions

**Goal:** complete the supported visual request workflow without broadening the serialization contract.

Implementation:

- **S5.1 — Text and JSON bodies.** Embed CodeMirror for supported bodies; patch only their proven ranges and preserve raw escapes/delimiters. Disable unsafe conversions or unsupported multipart/GraphQL/multiline constructs with a direct raw fallback.
- **S5.2 — Basic and bearer authentication.** Project the pinned Hurl forms supported by the grammar, preserve variable references, detect conflicting explicit auth headers, and warn before saving literal credentials. Never silently convert or replace unsupported auth constructs.
- **S5.3 — Limited assertions/captures.** Define and document the exact initial subset: expected status, simple supported header/JSONPath equality assertions, and simple supported header/JSONPath captures. Implement only forms proven safe by the grammar/patch corpus; keep advanced filters/predicates and ambiguous forms in raw mode.
- **S5.4 — Integrated authoring.** Wire Params, Headers, Body, Auth, and Assertions into the request screen with clear unsupported/read-only states. Extend golden fixtures and execution examples for each newly supported construct.

Acceptance:

- Create/edit a JSON request with variable-backed auth and a basic assertion, run it, inspect pass/fail results, save, and execute the same `.hurl` file outside Hurli.
- Body/auth/assertion edits preserve all unrelated syntax; unknown sections and duplicate headers survive the complete workflow.
- The supported visual syntax matrix is explicit. Unsupported source is never silently dropped to make the UI editable.

Deferred: general multipart/form/GraphQL visual builders, advanced assertion/filter editors, and multi-entry visual authoring.

## Sprint 6 — Daily-use quality

**Goal:** make the full workflow dependable using keyboard navigation and realistic file sizes.

Implementation:

- **S6.1 — Navigation completion.** Filename quick-open, command palette, Cmd/Ctrl+Enter execution, correct Escape behavior, tab focus/closing, and editor shortcut precedence. Choose one owner for each hotkey; do not register competing Workbench/CodeMirror handlers.
- **S6.2 — Accessibility and layout.** Keyboard-operable tree, tabs, resize handles, and dialogs; focus restoration; names for icon controls; restrained status announcements; light/dark contrast and reduced motion. Keep controls usable at the agreed minimum desktop window size.
- **S6.3 — Non-happy states.** Empty collections, no selection, unreadable files, missing variables, offline/DNS failures, stale results, interrupted runs, sidecar failures, and recovery after an app restart. Preserve edits on recoverable UI errors; document any crash-recovery limitation.
- **S6.4 — Performance budget.** Agree representative small/large documents, directory sizes, response sizes, and interaction budgets. Bound parsing/projection and response rendering; add pagination/virtualization or a parser worker only when measured behavior justifies it.
- **S6.5 — Lifecycle hardening.** Temporary-artifact retention and cleanup, app shutdown, run cancellation across tabs, local package hot reload, and preference recovery. Keep all telemetry and remote update checks absent unless separately authorized as product work.

Acceptance:

- Complete open → edit → environment selection → run → inspect → save using the keyboard alone.
- UI state stays coherent across rapid tab changes, cancellation, external file changes, and window resizing.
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

## Quality gates and scope control

Tests should accompany the relevant implementation work; their execution remains subject to the explicit-instruction rule above. Review acceptance at sprint boundaries and carry incomplete work visibly into the next estimate.

| Risk | Planned evidence | Introduced |
| --- | --- | --- |
| Mutable local SDK packages and peer mismatches | Recorded source provenance; dependency/bootstrap checks when authorized | S0; reproducible staging completed S7 |
| Source loss or wrong offsets | Golden byte comparisons, Unicode/CRLF cases, undo/redo and stale-version scenarios | S0, expanded S4–5 |
| File overwrite or root escape | Rust cases for revisions, symlinks, atomic save failures, and unauthorized paths | S1, expanded S3 |
| Hurl schema/relative-path assumptions | Actual pinned-engine fixtures, chained entries, relative uploads, and failure outputs | S0, expanded S2 |
| Resource leaks and huge responses | Process cleanup/cancel scenarios, disk-backed body handles, bounded rendering | S2, expanded S6 |
| Environment and credential leakage | Variable precedence cases, masking, persistence warnings, and log inspection | S3, expanded S5–6 |
| Accessible shell integration | Keyboard flow, focus return, tree/tab semantics, and resizing | S1 onward; completed S6 |
| Packaging surprises | Target matrix, early sidecar packaging evidence, final packaged smoke results | S0 and S7 |

Scope reductions may remove advanced visual coverage, rich binary previews, or optional convenience interactions. They must not weaken authoritative `.hurl` storage, safe writes, raw editing, source preservation, multi-entry execution visibility, cancellation, or Hurl-only transport.

## Release boundary and deferred backlog

MVP is complete when a developer can open a folder, browse files accessibly, edit raw or supported visual Hurl, choose an environment, execute an unsaved snapshot using bundled Hurl, inspect every response, cancel, save safely, and use the same files in terminal/CI workflows.

Keep these out of the initial sprint commitment: cloud sync/accounts/teams, telemetry, SQLite, import/export, OS keychain integration, disk response history, autosave, external Hurl overrides, advanced visual body/assertion editors, multi-entry visual editing, and filesystem drag-and-drop. Revisit them after the MVP workflow is reliable.

Before Sprint 0 closes, record the selected Hurl release, grammar and license, package manager, local dependency snapshot strategy, supported OS/architecture matrix, relative-file execution semantics, and revised delivery estimate. The remaining sprints depend on those concrete decisions, not assumptions about third-party APIs.
