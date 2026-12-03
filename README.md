# Hurli

A lightweight, local-first desktop HTTP client powered by [Hurl](https://hurl.dev).

Open a folder of `.hurl` files and treat it as a collection: edit requests visually or as raw Hurl, run them with the bundled Hurl engine, and inspect the response. No accounts, no cloud, no proprietary collection format.

> **Notice:** Hurli is an independent project. It is not affiliated with, associated with, or endorsed by [Hurl](https://hurl.dev) or Orange. Hurl is bundled unmodified under its [Apache 2.0 license](src-tauri/licenses/hurl-LICENSE).

**Documentation:** [hurli.dev/docs](https://hurli.dev/docs/): getting started, editing, running, environments and secrets, shortcuts, the Hurl CLI and CI, and troubleshooting.

## Why Hurli

- **Your files are the source of truth.** Visual edits are surgical text changes to the `.hurl` file. Anything the visual editor doesn't understand is left untouched and stays editable in raw mode.
- **Runs exactly like the CLI.** Requests go through the real `hurl` binary, not a separate HTTP implementation, so a request that works in Hurli works in your terminal and CI.
- **Git-friendly.** Collections are ordinary directories. Commit them, diff them, review them.
- **Offline and private.** Nothing to sign in to, no telemetry.

## Install

Download the build for your platform from the Releases page:

| Platform | File |
|---|---|
| macOS (Apple Silicon and Intel) | `Hurli_<version>_universal.dmg` |
| Windows (x64) | `Hurli_<version>_x64-setup.exe` |
| Linux (x86_64 / arm64) | `.deb`, `.rpm` or `.AppImage` |

The macOS build is signed and notarized. The Windows installer is unsigned, so SmartScreen may warn on first launch.

## Environments

Hurli picks up Hurl variable files anywhere in the collection:

| File | Meaning |
|---|---|
| `.env` | Variables shared by every environment |
| `.env.<name>` or `<name>.env` | Variables for environment `<name>` |
| `.env.secrets` or `secrets.env` | Shared secrets |
| `.env.secrets.<name>` or `<name>.secrets.env` | Secrets for environment `<name>` |

Files use Hurl's `key=value` format with `#` comments. Precedence, lowest first: shared variables, environment variables, shared secrets, environment secrets. Keep secrets files out of Git.

## Development

Requirements: [Bun](https://bun.sh), [Rust](https://rustup.rs), [Task](https://taskfile.dev), and the [Tauri prerequisites](https://tauri.app/start/prerequisites/) for your OS.

```sh
task init        # install JS dependencies
task sidecars    # download the pinned Hurl engine and grammar for this machine
task dev:desktop # run the app with hot reload
task test        # run the Bun and Rust test suites
task test:ui     # drive the UI in WebKit (Playwright), with Tauri's native side stood in for
task test:ui:coverage  # the same, instrumented; report in coverage/ui/index.html
```

`task` with no arguments lists every task.

### Project layout

| Path | Contents |
|---|---|
| `src/` | React + TypeScript frontend (CodeMirror editor, tree-sitter Hurl parsing) |
| `src-tauri/` | Rust backend: filesystem access, environments, running Hurl |
| `scripts/` | Sidecar download, notarization, Linux build image |
| `tests/` | Frontend tests (`bun test`); `tests/ui/` UI tests (`task test:ui`) |
| `docs/` | The hurli.dev website (`task site:dev`; the user guide is Markdown in `docs/site/content/docs`), plus the specification and sprint notes |

## Releasing

Releases are built locally, not in CI. From a Mac:

```sh
task build:mac      # universal DMG, signed and notarized (needs .env, see below)
task build:windows  # NSIS installer, cross-compiled with cargo-xwin
task build:linux    # deb, rpm and AppImage for x86_64 and arm64, in Docker
task release        # upload everything to a draft GitHub release for the current version
```

`task build:all` runs the three builds in sequence. The version comes from `src-tauri/tauri.conf.json`.

Extra tools:

- **Windows:** `cargo install cargo-xwin`, `brew install llvm nsis`, `rustup target add x86_64-pc-windows-msvc`
- **Linux:** Docker. arm64 builds natively; x86_64 runs under emulation and is slower.
- **Upload:** the GitHub CLI (`brew install gh && gh auth login`)
- **macOS signing:** copy `.env.example` to `.env` and fill in `APPLE_SIGNING_IDENTITY`, `APPLE_API_KEY`, `APPLE_API_ISSUER` and `APPLE_API_KEY_PATH`.

## License

Hurli is released under the [MIT License](LICENSE). Bundled third-party licenses, including the notices for the libraries compiled into the app, are in [`src-tauri/licenses/`](src-tauri/licenses/).
