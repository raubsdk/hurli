# Hurli — Project Specification

> **A lightweight, local-first HTTP client powered by Hurl.**  
> Status: Draft · Platform: Desktop · Primary stack: Tauri 2, React 19, TypeScript, Tailwind CSS 4

## 1. Executive summary

Hurli is a minimal Postman-style desktop GUI for [Hurl](https://github.com/Orange-OpenSource/hurl). It enables developers to author, run, inspect, and test HTTP requests without accounts, cloud services, proprietary collections, or a parallel HTTP implementation.

**Non-negotiable invariant:** `.hurl` source files are authoritative. The visual editor is a projection of the source, and its changes are surgical text edits. Unsupported constructs remain untouched and available in raw mode.

### Product goals

1. Open an ordinary directory and treat it as a collection.
2. Edit common requests visually, while retaining complete raw Hurl editing.
3. Run requests through bundled Hurl and inspect response bodies, headers, status, and timing.
4. Keep files Git-friendly and executable from a terminal or CI.
5. Work without signing in or connecting to any Hurli service.
6. Provide keyboard-first, accessible interaction with little UI clutter.

### Explicit non-goals

Cloud sync, teams, billing, API hosting, collaborative workspaces, telemetry by default, proprietary collection storage, custom HTTP transport, and an all-purpose API design platform. Import/export to other clients is optional post-MVP functionality.

## 2. Technology decisions

| Concern | Choice | Notes |
|---|---|---|
| Desktop shell | Tauri 2 | Native filesystem and process management |
| Frontend | React 19 + TypeScript | Functional components and hooks |
| Styling | Tailwind CSS 4 | Use shadcn's default theme and CSS variables |
| Components | shadcn/ui | Button, Tabs, Resizable, Dialog, DropdownMenu, Input, Select, Tooltip, ScrollArea, Sidebar, etc. |
| Accessible behavior | React Aria Components / React Aria hooks | Especially Tree, selection, drag/drop, keyboard behavior |
| Code editing | CodeMirror 6 | Raw Hurl, request body, read-only response viewer |
| Syntax tree | Tree-sitter via `web-tree-sitter` | Incremental parsing and node source ranges |
| Grammar | Evaluated Hurl Tree-sitter grammar | Verify completeness, license, and maintenance; fork/extend if needed |
| Validation | `hurlfmt` | Syntax checks and diagnostic reporting; never auto-format on visual edit |
| HTTP engine | Bundled `hurl` sidecar | No separate fetch/reqwest execution path |
| Persistence | Filesystem | `.hurl` files, variable files, app preferences |
| Secrets | OS credential store or explicitly ignored local files | Avoid embedding secrets in committed Hurl files |
| Tests | Vitest, React Testing Library, Playwright or WebdriverIO, Rust tests | Cross-platform smoke tests |

**Theme:** Install shadcn/ui with its default theme, default neutral color palette, default radius and typography choices. Support its normal light/dark modes using its CSS variables. Do not introduce a bespoke design system or extensive overrides.

**Component rule:** Use shadcn components for appearance and standard controls. For complex accessible widgets such as the file tree, prefer React Aria's interaction and accessibility model, styled with shadcn/Tailwind tokens. Do not layer conflicting keyboard or focus management from two component libraries on the same widget.

## 3. User experience

### 3.1 Main desktop layout

```mermaid
flowchart TB
    A[Application window] --> B[Toolbar: collection / environment / settings]
    A --> C[Main split view]
    C --> D[Left sidebar: filesystem tree]
    C --> E[Right workspace]
    E --> F[Request tabs]
    E --> G[Request composer]
    E --> H[Response inspector]
    G --> I[Visual mode]
    G --> J[Raw Hurl mode]
    H --> K[Body / Headers / Timing / Assertions]
```

```text
┌───────────────────────────────────────────────────────────────────────────────────────────────┐
│ Hurli                                  [Local ▾]                [Open Folder]  [Settings]     │
├───────────────────────┬───────────────────────────────────────────────────────────────────────┤
│ COLLECTIONS       [+] │ [List users ×] [Create user ×] [+]                                    │
│                       ├───────────────────────────────────────────────────────────────────────┤
│ ▾ my-api              │ [GET ▾] [ {{base_url}}/users                              ] [Send]   │
│   ▾ users             │                                                                       │
│     GET  list         │ [Params] [Headers] [Body] [Auth] [Assertions]       [Visual | Raw]    │
│     POST create       │ ───────────────────────────────────────────────────────────────────── │
│     PUT  update       │ ✓ page          1                                                    │
│   ▸ auth              │ □ search                                                             │
│   ▸ orders            │                                                                       │
│                       │                                                                       │
│                       ├───────────────────────────────────────────────────────────────────────┤
│                       │ Response                 [200 OK]  [124 ms]  [2.4 KB]                │
│                       │ [Body] [Headers] [Timing] [Tests]                                     │
│                       │ {                                                                     │
│                       │   "data": [{ "id": 1, "name": "Example" }]                          │
│                       │ }                                                                     │
└───────────────────────┴───────────────────────────────────────────────────────────────────────┘
```

The sidebar is collapsible and resizable. The request/response divider is draggable. Request tabs display unsaved state and allow closing. The toolbar remains deliberately sparse.

### 3.2 Visual and raw modes

- **Visual:** method, URL, query params, headers, body, auth, and supported assertions/captures.
- **Raw:** complete `.hurl` document in CodeMirror, with syntax highlighting, search, diagnostics, and autocomplete.
- Switching modes does **not** serialize a new file; both views refer to the same CodeMirror document state or a shared authoritative document controller.
- The visual editor renders recognized fields; unrecognized sections remain intact. When unsupported syntax intersects a proposed edit, mark that field read-only and offer **Edit in Raw**.
- Do not silently discard comments, formatting, duplicate headers, variable interpolation, or unknown sections.
- Multi-entry files are edited visually one card per request; adding, removing and running up to a request work per card.

#### Supported visual syntax

What Visual mode edits, per request. "Kept" means the text is preserved byte for byte but not shown; "read-only" means shown with **Edit in Raw**. Every edit rewrites only its own span (see §6.2); an edit that would turn a readable request into a syntax error is refused and held, marked, in its field.

| Construct | Visual | Notes |
|---|---|---|
| Method, URL | Edit | `{{templates}}` kept as typed. |
| Query pairs in the URL | Edit (Params) | Written percent-encoded; turning one off moves it to `[Query]` as a `#~` row. |
| Headers, `[Query]`, `[Form]`, `[Multipart]` rows | Edit, add, remove, toggle | Duplicate keys are separate rows. Disabled rows are `#~ key: value`. Multipart file parts are `file,path; type` (no escape exists for `;`). |
| Body: none, ```` ```json ````, ```` ``` ````, any other fenced language | Edit | Edits between the fences; JSON↔Text changes only the fence word. Another language (e.g. ```` ```graphql ````) shows as Text. |
| Body: raw JSON (unfenced) | Edit | Written only while it parses (templates allowed); otherwise held, marked. |
| Body: one-line `` `text` ``, `file,…;`, `base64,…;`, `hex,…;`, raw XML | Read-only | |
| Auth: `[BasicAuth]`, `Authorization: Bearer`, API key header or `[Query]` row, `[Options]` `user` + `digest`/`ntlm`/`negotiate` | Edit (Auth) | API keys are recognised by name (`isApiKeyName`). |
| Auth: other Authorization schemes, `[Options] user` alone, an API key in the URL, more than one source | Read-only ("Other") | Never converted. |
| `[Captures]` | Edit, add, remove, toggle | Query and filters edited as text. |
| `HTTP` status, `[Asserts]` | Edit, add, remove, toggle | Pickers for all 18 queries, 32 filters, 26 predicates and nine value kinds (Hurl 8.1). Fenced/backtick values are read-only. |
| `[Options]` (other than auth), `[Cookies]`, response headers, response body, comments | Kept | Edited in Raw. |
| A request with a syntax error, no method/URL, or spans that don't read back | Read-only (whole card) | |

### 3.3 Keyboard behavior

| Shortcut | Action |
|---|---|
| Cmd/Ctrl+O | Open collection folder |
| Cmd/Ctrl+S | Save active file |
| Cmd/Ctrl+Enter | Execute current request or Hurl file |
| Cmd/Ctrl+P | Quick-open request by filename |
| Cmd/Ctrl+W | Close tab |
| Cmd/Ctrl+F | Find within focused editor/viewer |
| Escape | Dismiss popover/dialog or stop eligible action |

Shortcuts must respect focused inputs, operating system conventions, and accessibility settings.

## 4. Component architecture

```text
src/
├── app/
│   ├── App.tsx
│   ├── providers.tsx
│   └── routes/
├── components/
│   ├── ui/                  # shadcn-generated components
│   ├── layout/
│   │   ├── AppShell.tsx
│   │   ├── Toolbar.tsx
│   │   └── WorkspaceSplit.tsx
│   ├── collections/
│   │   ├── CollectionTree.tsx
│   │   ├── CollectionTreeItem.tsx
│   │   └── CollectionContextMenu.tsx
│   ├── requests/
│   │   ├── RequestTabs.tsx
│   │   ├── RequestComposer.tsx
│   │   ├── VisualRequestEditor.tsx
│   │   ├── RawHurlEditor.tsx
│   │   ├── HeadersEditor.tsx
│   │   ├── ParamsEditor.tsx
│   │   └── BodyEditor.tsx
│   └── responses/
│       ├── ResponseInspector.tsx
│       ├── ResponseBody.tsx
│       ├── ResponseHeaders.tsx
│       └── ResponseTiming.tsx
├── editor/
│   ├── document-controller.ts
│   ├── hurl-parser.ts
│   ├── source-ranges.ts
│   ├── source-patches.ts
│   ├── grammar/
│   └── codemirror/
├── features/
│   ├── collections/
│   ├── environments/
│   ├── execution/
│   └── preferences/
├── lib/
│   ├── tauri.ts
│   └── paths.ts
└── types/

src-tauri/
├── src/
│   ├── lib.rs
│   ├── commands/
│   │   ├── collections.rs
│   │   ├── documents.rs
│   │   ├── execution.rs
│   │   └── environments.rs
│   ├── services/
│   │   ├── hurl.rs
│   │   ├── filesystem.rs
│   │   └── process_registry.rs
│   └── models/
├── binaries/                # Target-triple-specific sidecars
└── capabilities/
```

### 4.1 Collection tree

Use React Aria's Tree semantics and interactions, styled using Tailwind/shadcn tokens. Implement:

- Directory expand/collapse, selection, focus, typeahead, arrow navigation, Home/End.
- File and folder icons, method badges, selected and hover states.
- Context menu: New Request, New Folder, Rename, Duplicate, Delete, Reveal in Finder/Explorer.
- Drag-and-drop reordering/moving **only after** safe filesystem semantics are implemented.
- Filesystem watch updates with debouncing and external-change detection.
- Empty, permission-denied, missing-directory, and broken-symlink states.

Use a React Aria Tree component rather than trying to make shadcn's Sidebar or Accordion behave as an accessible tree. shadcn's Sidebar/ScrollArea/ContextMenu may frame and style the tree.

### 4.2 Tabs and splits

Use shadcn Tabs or a custom accessible tablist for open requests, shadcn Resizable for sidebar and request/response panes, and shadcn DropdownMenu/Dialog for commands. Persist pane dimensions as local preferences, not in the collection.

## 5. Filesystem and collections

```text
my-api/
├── .gitignore
├── environments/
│   ├── local.env
│   ├── staging.env
│   └── production.env
├── users/
│   ├── list.hurl
│   ├── show.hurl
│   └── create.hurl
├── auth/
│   └── login.hurl
└── orders/
    └── list.hurl
```

A collection is a directory; a request is a `.hurl` file. Directories can be nested arbitrarily. Avoid introducing a mandatory manifest. Optional collection metadata may be added later only if necessary.

Use the Hurl-supported variable-file format for environments. Confirm the installed Hurl version's variable-file syntax and precedence before implementing the editor. Keep secrets out of Git through `.gitignore` guidance and a separate ignored local file or OS keychain integration. Display a warning before persisting credentials into tracked files.

### File safety

- Open folders via native dialog and retain only user-authorized roots.
- Canonicalize paths and enforce permitted-root boundaries on all mutations.
- Handle symlinks explicitly; do not follow a link outside an authorized root without permission.
- Write using temporary files and atomic replacement where supported.
- Detect external modifications before overwriting unsaved changes.
- Support safe rename/move, undo where feasible, and confirmation for destructive deletion.
- Never silently rewrite a file on merely opening or parsing it.

## 6. Source-preserving editing

### 6.1 Fundamental model

The persisted `.hurl` text is authoritative. Tree-sitter provides a *derived* syntax tree; the visual editor provides a *derived* field projection. Neither is persisted as a second request format.

```mermaid
flowchart LR
    F[.hurl file] --> D[CodeMirror document]
    D --> P[Tree-sitter parser]
    P --> V[Visual field projection]
    V --> E[Targeted source edit]
    E --> D
    D --> S[Explicit save]
    S --> F
    D --> X[Execute current snapshot]
    X --> H[Hurl sidecar]
```

### 6.2 Editing contract

1. Parse the current document and identify the selected request entry.
2. Find a specific syntax node and its exact source range.
3. Check that the node type and surrounding construct are supported.
4. Produce the smallest possible replacement or insertion.
5. Apply it as a CodeMirror transaction, preserving undo/redo.
6. Incrementally reparse and refresh the visual projection.
7. Preserve unrelated bytes, comments, whitespace, and ordering.
8. If an edit cannot be proven safe, refuse it in visual mode and open raw mode at the relevant range.

**Example:** changing `GET` to `POST` replaces only the method token, not the request entry or entire file.

### 6.3 UTF-8 and UTF-16 offsets

Tree-sitter node positions are typically byte-oriented for UTF-8 input, while CodeMirror offsets are UTF-16 code units. Implement explicit conversion utilities and test with emoji, accented text, and multi-byte Unicode before allowing visual edits. Prefer a single well-tested offset adapter over ad hoc arithmetic.

### 6.4 Incremental parsing

Use `web-tree-sitter` in the frontend, load the Hurl WASM grammar locally, and apply parser edits for document changes. Debounce expensive projections where appropriate but keep editor text updates immediate. For very large files, consider moving parsing to a Web Worker while maintaining coherent document versions.

### 6.5 Grammar evaluation

Evaluate existing Hurl grammars against current Hurl syntax: query, headers, JSON, form/multipart, options, captures, asserts, variables, comments, multiline strings, GraphQL, multiple entries, and errors. Verify grammar licensing, coverage, and maintenance. Maintain fixtures for syntax that is not yet supported. Tree-sitter parsing is structural; Hurl/hurlfmt remains authoritative for actual Hurl validity.

### 6.6 Error handling

- Invalid raw syntax must remain editable and savable.
- Display diagnostics with line/column and source location where available.
- Disable only visual controls affected by ambiguous or invalid syntax.
- Do not automatically format a document after edits.
- Run `hurlfmt` as a validation tool, not as an automatic serializer.

## 7. Request execution

Hurl is the only HTTP execution engine. Bundle pinned versions of `hurl` and `hurlfmt` as Tauri sidecars for supported OS/architectures. Avoid requiring a system installation for normal use.

```mermaid
sequenceDiagram
    actor User
    participant UI as React UI
    participant Rust as Tauri Rust
    participant Hurl as Hurl sidecar
    participant API as Remote API
    User->>UI: Click Send
    UI->>Rust: execute(snapshot, environment)
    Rust->>Rust: Validate permissions and create temp files
    Rust->>Hurl: Spawn with safe argv and output paths
    Hurl->>API: HTTP request(s)
    API-->>Hurl: HTTP response(s)
    Hurl-->>Rust: Metadata, body files, exit status
    Rust-->>UI: Structured execution result
    UI-->>User: Status, body, headers, timings
```

### 7.1 Execution behavior

- Execute **unsaved editor content** using an isolated temporary `.hurl` snapshot; never silently save it first.
- Preserve the collection working-directory semantics for relative referenced files. Explicitly define and test relative file resolution for temp snapshots; if necessary, stage snapshots in an appropriate directory and clean them up securely.
- Pass environment variables through supported Hurl flags or variable files.
- Use argument arrays, not a shell command string.
- Capture stdout, stderr, exit code, elapsed time, and per-entry metadata.
- Retrieve response body bytes independently of JSON metadata, including non-2xx and assertion-failure cases.
- Handle binary responses with preview/download/save rather than decoding them as UTF-8.
- Support cancellation by terminating the child process and cleaning up temporary artifacts.
- Put bounds on buffered output and memory; stream or spool large bodies to disk.
- Distinguish HTTP errors, Hurl syntax errors, assertion failures, timeouts, TLS errors, and process-launch failures.

### 7.2 Response inspector

Tabs: Body, Headers, Timing, Tests/Assertions. Show HTTP status, duration, and body size at the top. Format JSON/XML when recognized; retain an unmodified raw view. Provide Copy, Save Body, Search, and Wrap. For binary bodies, show MIME type, size, and safe preview when supported.

For multi-entry files, display an execution timeline or list of entries and allow selecting the corresponding response. Do not misleadingly present only the final response as the result of the entire workflow.

### 7.3 Execution result contract (conceptual)

```ts
interface ExecutionResult {
  id: string
  startedAt: string
  durationMs: number
  exitCode: number | null
  cancelled: boolean
  entries: Array<{
    index: number
    method?: string
    url?: string
    status?: number
    durationMs?: number
    responseHeaders: Array<[string, string]>
    body: { kind: 'text' | 'binary'; contentType?: string; size: number; handle: string }
    assertions?: Array<{ description: string; passed: boolean; message?: string }>
  }>
  stderr?: string
  error?: { kind: string; message: string }
}
```

This is a frontend-facing normalized model, **not** a claim about Hurl's exact JSON output schema. Implement an adapter against the pinned Hurl version and verify actual output fields using fixtures.

## 8. Tauri command boundary

```rust
// Illustrative signatures; choose concrete serializable types during implementation.
#[tauri::command]
async fn open_collection(path: String) -> Result<CollectionTree, AppError>;

#[tauri::command]
async fn read_document(path: String) -> Result<String, AppError>;

#[tauri::command]
async fn save_document(path: String, contents: String, expected_revision: String)
    -> Result<SaveResult, AppError>;

#[tauri::command]
async fn validate_hurl(contents: String) -> Result<Vec<Diagnostic>, AppError>;

#[tauri::command]
async fn execute_hurl(request: ExecuteRequest) -> Result<ExecutionResult, AppError>;

#[tauri::command]
async fn cancel_execution(id: String) -> Result<(), AppError>;
```

Use a process registry keyed by execution ID. Enforce Tauri capability scoping and avoid exposing unrestricted filesystem or arbitrary command execution to the webview. Rust should validate paths and sidecar arguments regardless of frontend checks.

## 9. Security and privacy

Hurli intentionally sends HTTP requests to arbitrary user-specified endpoints, including localhost. Treat this as a trusted desktop developer tool, but protect against accidental exposure and injection:

- Do not use `eval`, shell interpolation, or unrestricted sidecar arguments.
- Restrict filesystem mutations to authorized collection roots and selected save destinations.
- Keep credentials out of logs, error toasts, crash reports, and copied diagnostic bundles.
- Mask sensitive request headers and environment values in diagnostic displays.
- Store keychain-backed secrets by reference when supported; otherwise warn about plaintext variable files.
- Require explicit opt-in before opening external URLs from response content.
- Render HTML responses as text by default; if previewing HTML, sandbox it and prevent privileged Tauri API access.
- Do not add telemetry or remote update checks without an explicit product decision and disclosure.
- Document that requests can reach private/local services because that is the application's intended functionality.

## 10. Accessibility and visual standards

Use shadcn's default theme without branding-heavy overrides. Preserve its CSS variable system and light/dark color modes. Use consistent small spacing, subtle separators, native-feeling controls, and readable monospace editing.

React Aria should provide accessible tree roles, focus management, keyboard navigation, and selection semantics. All icon-only buttons need accessible names and tooltips. Expose response status through appropriate announcements without excessive live-region noise. Ensure resize handles and dialogs are keyboard accessible and focus returns correctly when overlays close.

## 11. State management

Keep three distinct categories of state:

1. **Persistent domain state:** `.hurl` files and environment files on disk.
2. **Session state:** open tabs, active document, unsaved CodeMirror documents, selected entry, in-flight executions.
3. **Preferences:** theme, pane sizes, recently opened folders, default environment, editor settings.

Do not duplicate full document text into multiple stores. The document controller owns active text and exposes derived projections. React components subscribe to the fields they need. Start with React context/hooks and small focused stores only where justified; avoid adding a broad state-management framework by default.

## 12. Testing strategy

### Unit tests

- Byte-offset/UTF-16 conversions, including Unicode.
- Source patches for methods, URLs, headers, query parameters, bodies, and assertions.
- Preservation of comments, whitespace, unknown sections, and duplicate headers.
- Safe behavior when grammar nodes are missing or malformed.
- Environment resolution and masking.

### Integration tests

- Open, rename, save, and delete collection files.
- External file modification conflict detection.
- Execute valid/invalid Hurl documents against a local fixture server.
- Capture 2xx, 4xx, 5xx, redirects, timeouts, TLS errors, assertion failures, and binary responses.
- Cancel long-running requests and confirm cleanup.
- Test chained requests and relative file references.

### End-to-end tests

- Keyboard-only navigation of collection tree and request tabs.
- Switch raw/visual without source loss.
- Edit visual header, undo, redo, save, reopen, and compare source.
- Open a multi-entry Hurl file and inspect each response.
- Verify packaged sidecars on macOS, Windows, and Linux.

### Source-preservation golden tests

Maintain a fixture corpus of real-world `.hurl` files. For each supported visual edit, assert that the resulting file differs only in the intended source span. Use byte-for-byte comparisons and snapshot tests. This is a release-blocking quality gate.

## 13. Delivery phases

### Phase 0 — Technical spikes

**Goal:** eliminate major uncertainties before building UI.

- Pin a Hurl release and inspect actual `hurl --json`, body output, and `hurlfmt` diagnostics.
- Evaluate candidate Tree-sitter Hurl grammars and WASM compilation.
- Prototype CodeMirror ↔ Tree-sitter parsing and source-range edits.
- Confirm sidecar packaging on all target platforms.

**Exit criterion:** a `.hurl` file can be parsed, edited at one source range, executed, and displayed without loss of source.

### Phase 1 — Application shell and collections

- Bootstrap Tauri 2 + React 19 + TypeScript + Tailwind 4.
- Install shadcn/ui using the default theme.
- Implement React Aria collection tree and native folder selection.
- Add tabs, resizable panes, read/save, recent folders, and unsaved indicators.

**Exit criterion:** users can browse and edit `.hurl` files locally.

### Phase 2 — Raw editor and execution

- Integrate CodeMirror with Hurl syntax highlighting.
- Add execution/cancellation commands and pinned sidecars.
- Implement response inspector, JSON formatting, error display, and binary handling.
- Add environment selection and variable-file execution.

**Exit criterion:** users can run arbitrary supported Hurl files and inspect results.

### Phase 3 — Visual editor

- Implement supported field projection and targeted transactions.
- Add method/URL, headers, params, JSON/text body, and basic/bearer auth.
- Disable unsafe visual edits and provide raw fallback.
- Add source-preservation golden tests.

**Exit criterion:** common requests can be edited visually without changing unrelated Hurl source.

### Phase 4 — Polish and release

- Keyboard shortcuts, quick-open, context menus, filesystem watch.
- Accessibility audit, performance profiling, crash handling.
- Signed/notarized packages where applicable and release automation.
- Documentation, examples, and contributor setup.

**Exit criterion:** reliable cross-platform desktop release with no account requirement.

## 14. Open questions and recommended defaults

| Question | Recommended initial decision |
|---|---|
| One file per request? | Encourage it; support multi-entry files in raw mode from day one |
| Multi-entry visual editing? | Defer until entry selection and source ranges are robust |
| Secrets storage? | Ignored local variable files first; OS keychain integration later |
| Response history? | In-memory recent runs initially; opt-in disk history later |
| Auto-save? | No; explicit save with unsaved indicator |
| External changes? | Detect and prompt rather than silently overwrite |
| Hurl installation? | Bundle pinned sidecars; optional external binary override later |
| Custom theme? | No; shadcn default light/dark theme |
| SQLite? | Not for MVP |
| CodeMirror language support? | Tree-sitter-based highlighting and diagnostics, with fallback for unsupported grammar constructs |

## 15. Definition of done for MVP

Hurli is MVP-ready when a developer can open a folder, browse `.hurl` files using an accessible tree, edit a request in raw or supported visual mode, select an environment, execute it through bundled Hurl, inspect status/body/headers/timing, cancel execution, save changes safely, and run the same files in CI without Hurli.

**Acceptance invariant:** no supported visual edit may silently discard or rewrite unrelated Hurl syntax.

## 16. References

- Hurl: https://github.com/Orange-OpenSource/hurl
- Hurl documentation: https://hurl.dev/docs/
- Tauri 2: https://v2.tauri.app/
- Tauri sidecars: https://v2.tauri.app/develop/sidecar/
- React Aria: https://react-spectrum.adobe.com/react-aria/
- shadcn/ui: https://ui.shadcn.com/
- CodeMirror 6: https://codemirror.net/
- Tree-sitter: https://tree-sitter.github.io/tree-sitter/
- web-tree-sitter: https://github.com/tree-sitter/tree-sitter/tree/master/lib/binding_web

---

*This specification is a build plan. Exact Hurl CLI output schemas, grammar coverage, and platform packaging details must be verified during Phase 0 against pinned dependency versions.*
