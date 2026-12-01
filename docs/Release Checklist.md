# Release checklist

Sprint 7's release checks (S7.3) for one release candidate. Run the automated part on the build machine, then the
manual part on each platform with the packaged app. Record results in the evidence table at the end, and copy them
into the plan's S7.3 entry. A check that isn't run is a release blocker, not a pass.

## 1. Automated checks (build machine)

| Check | Command | Passes when |
|---|---|---|
| App tests | `bun test` | 0 failures |
| Types | `bunx tsc --noEmit -p .` | no output |
| Web build | `bun run build` | builds |
| Rust tests | `cd src-tauri && cargo test` | 0 failures |
| Source preservation | `task test:corpus` | 0 failures over Hurl 8.1.0's corpus |
| Performance | `task bench` | no `OVER` lines; folder scan under 500 ms |
| Website | `cd docs/site && node --test && bun run build` | builds every docs page |
| Notices | `task notices` | runs; commit any change to the notices files |

## 2. Packages

Build with `task build:mac`, `task build:windows` and `task build:linux` (or `task build:all`). Then install each package
on a machine or VM that has **no Hurl installed and no Hurli source tree**:

| Platform | Package | Install check |
|---|---|---|
| macOS (Apple Silicon and Intel) | universal `.dmg` | Opens without a Gatekeeper warning (signed and notarized) |
| Windows x64 | NSIS `.exe` | Installs; SmartScreen warns (unsigned, a known blocker) |
| Linux x86_64 and arm64 | `.deb`, `.rpm`, `.AppImage` | Installs (or runs, for the AppImage) |

## 3. Smoke test (each platform, packaged app)

Use `examples/samples` copied to the test machine, and a folder of your own requests.

1. **Open:** open a folder; the tree lists its files; open a file; quit and reopen Hurli. The folder and tabs come back.
2. **Run:** send a request to a real HTTPS API; the response, headers, timing and tests show. Run a file with an
   assertion that fails; the outcome says **Assertion failed** and the Tests tab lists it.
3. **Part of a file:** on `examples/samples/requests/medium.hurl`, use **Run only this request** and **Run to here** on a
   later card. Results appear only on the cards that ran.
4. **Concurrent runs:** start `bun examples/samples/server.ts` on the build machine (or the test machine, with Bun), run
   `responses/text-50m.hurl`, and while it runs, run another file. Both spinners show; the second finishes first.
   Cancel one; the other carries on. Quit while two run; Hurli closes promptly.
5. **Environments:** select an environment that sets `{{host}}`; run; the value is used. Run with no environment; the
   outcome says **Missing variable** and names it. A secret's value shows as `***`.
6. **Saving:** edit in Visual and in Raw, save, and check the file on disk with a text editor or `git diff`: only the
   edited text changed. Save a secrets file that Git doesn't ignore; Hurli warns first.
7. **Files:** rename, move (drag), duplicate and delete a file, then **Undo** the delete. Change an open file outside
   Hurli; Hurli offers **Reload**.
8. **Large files:** open `examples/samples/requests/large.hurl`; switch Visual and Raw; scroll the cards fast; type in a
   card and in Raw. Nothing stalls. In a development build, **Show timings** in the command palette lists the open,
   Raw ↔ Visual and response times against the budgets in the plan (S6.4).
9. **Responses:** run `responses/json-5m.hurl` (Pretty view), `png-20m.hurl` (preview) and `bytes-200m.hurl` (cut-off
   message; **Save** writes all 200 MB).
10. **Navigation:** <kbd>Cmd/Ctrl+P</kbd> from inside the Raw editor opens Open file by name; <kbd>Cmd/Ctrl+K</kbd> from a
    Visual field opens the palette; with the response panel expanded, <kbd>Esc</kbd> in the palette closes only the
    palette.
11. **Licenses:** Window › Compliance (macOS) or **Open source licenses** (palette) lists Hurli, the Hurl engine's
    components and the libraries, with their texts.
12. **Memory (macOS):** with the 50 MB response open, add Hurli's and its Web Content process's memory in Activity
    Monitor; under 500 MB.

## 4. Accessibility flows (each platform)

1. **Keyboard only:** open a folder, open a file by name, edit a header in Visual, choose an environment, send, read
   the response, and save, without the mouse (Sprint 6 acceptance).
2. **Screen reader** (VoiceOver on macOS, NVDA on Windows, Orca on Linux): every button is named; the tree, tabs and
   cards announce their state; running and finished runs are announced once.
3. **Minimum window:** shrink to 560 × 480; every control stays reachable.
4. **Reduced motion and themes:** with reduced motion on, nothing slides or spins in a way that can't be stopped; light
   and dark themes are both readable.

## 5. Evidence

| Check | macOS | Windows | Linux x86_64 | Linux arm64 |
|---|---|---|---|---|
| Automated (build machine) | | n/a | n/a | n/a |
| Package installs | | | | |
| Smoke 1–12 | | | | |
| Accessibility 1–4 | | | | |
| Tester, date | | | | |
