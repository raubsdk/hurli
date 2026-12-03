# Performance samples

The files Sprint 6's performance budgets (S6.4 in `docs/Sprint Implementation Plan.md`) are measured against.
`generate.ts` writes them deterministically; `task bench` regenerates and times them.

| Sample | What it is |
|---|---|
| `requests/small.hurl` | 1 request (a typical file) |
| `requests/medium.hurl` | 50 requests, about 11 KB |
| `requests/large.hurl` | 577 requests, just under the 128 KB cap for Visual mode and highlighting |
| `requests/huge.hurl` | 6,850 requests, about 1.5 MB (Raw only, under the 2 MB editor limit) |
| `large-folder/` | 2,000 `.hurl` files in 200 folders up to five deep, plus 5,000 files the scan skips. Generated, not committed. |
| `responses/*.hurl` | One request per response sample, served by `server.ts`: 10 KB and 5 MB JSON, 50 MB text, 200 MB binary, 20 MB PNG, and small Protobuf (binary, and text-only) and MessagePack bodies for the Decoded view |

```sh
bun examples/samples/generate.ts            # write the samples
bun examples/samples/server.ts              # serve the responses on :8787 (PORT overrides)
bun test ./examples/samples/bench.ts        # projection, highlighting, keystrokes, JSON formatting
cd src-tauri && cargo test --release scan_large_sample -- --ignored --nocapture   # folder scan
```

Your own collection is the small-folder sample; it isn't copied here.
