/**
 * Writes src-tauri/target/latest.json, the file Hurli's updater reads from the latest GitHub release
 * (plugins.updater.endpoints in tauri.conf.json). Run by `task release` after `task build:all`; the argument is the
 * repository, e.g. `bun scripts/latest-json.ts raubsdk/hurli`.
 *
 * Each platform's update is the file below with the signature Tauri wrote beside it (`<file>.sig`, made with
 * TAURI_SIGNING_PRIVATE_KEY at build time). The updater rejects the whole file when any platform is incomplete, so a
 * missing build or signature stops here instead. Linux updates only the AppImage; .deb and .rpm installs don't update
 * themselves. The universal macOS app serves both Mac architectures.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";

const repository = process.argv[2];
if (!repository) throw new Error("Pass the GitHub repository, e.g. raubsdk/hurli.");
const root = join(import.meta.dir, "..");
const target = join(root, "src-tauri/target");
const { version } = JSON.parse(readFileSync(join(root, "src-tauri/tauri.conf.json"), "utf8"));
const tag = `v${version}`;

const mac = join(target, "universal-apple-darwin/release/bundle/macos/Hurli.app.tar.gz");
const files: Record<string, string> = {
  "darwin-aarch64": mac,
  "darwin-x86_64": mac,
  "windows-x86_64": join(target, `x86_64-pc-windows-msvc/release/bundle/nsis/Hurli_${version}_x64-setup.exe`),
  "linux-x86_64": join(target, `linux-bundle/amd64/Hurli_${version}_amd64.AppImage`),
  "linux-aarch64": join(target, `linux-bundle/arm64/Hurli_${version}_aarch64.AppImage`),
};

const platforms: Record<string, { signature: string; url: string }> = {};
for (const [platform, file] of Object.entries(files)) {
  if (!existsSync(file) || !existsSync(`${file}.sig`)) {
    throw new Error(`${platform}: ${file} or its .sig is missing. Build every platform with TAURI_SIGNING_PRIVATE_KEY set.`);
  }
  platforms[platform] = {
    signature: readFileSync(`${file}.sig`, "utf8").trim(),
    url: `https://github.com/${repository}/releases/download/${tag}/${encodeURIComponent(basename(file))}`,
  };
}

// The release notes' first paragraph, when they're written.
const notesFile = join(root, "docs/release-notes", `${tag}.md`);
const notes = existsSync(notesFile) ? readFileSync(notesFile, "utf8").split(/\n\s*\n/)[0].trim() : undefined;

const output = join(target, "latest.json");
writeFileSync(output, JSON.stringify({ version, notes, pub_date: new Date().toISOString(), platforms }, null, 2) + "\n");
console.log(`Wrote ${output} for ${tag}: ${Object.keys(platforms).join(", ")}`);
