/**
 * Bumps Hurli's version everywhere it's written: package.json, src-tauri/tauri.conf.json (which `task release` tags
 * from), src-tauri/Cargo.toml and Hurli's own entry in src-tauri/Cargo.lock. `task version:major|minor|patch`, or
 * `bun scripts/version.ts patch`. Each file changes only on its version line, and all four must agree first.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export type Part = "major" | "minor" | "patch";

/** The next version: a major or minor bump resets what follows it. */
export function bump(version: string, part: Part): string {
  const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(version);
  if (!match) throw new Error(`"${version}" isn't a major.minor.patch version.`);
  const [major, minor, patch] = match.slice(1).map(Number);
  return part === "major" ? `${major + 1}.0.0` : part === "minor" ? `${major}.${minor + 1}.0` : `${major}.${minor}.${patch + 1}`;
}

/** Each file and the one line that holds its version (the first match). */
const files: [string, RegExp][] = [
  ["package.json", /^(  "version": ")([^"]+)(",)$/m],
  ["src-tauri/tauri.conf.json", /^(  "version": ")([^"]+)(",)$/m],
  ["src-tauri/Cargo.toml", /^(version = ")([^"]+)(")$/m],
  ["src-tauri/Cargo.lock", /^(name = "hurli"\nversion = ")([^"]+)(")$/m],
];

if (import.meta.main) {
  const part = process.argv[2];
  if (part !== "major" && part !== "minor" && part !== "patch") throw new Error("Pass major, minor or patch.");
  const root = join(import.meta.dir, "..");
  const read = files.map(([file, line]) => {
    const text = readFileSync(join(root, file), "utf8");
    const found = line.exec(text);
    if (!found) throw new Error(`No version line found in ${file}.`);
    return { file, line, text, version: found[2] };
  });
  const current = read[0].version;
  const odd = read.filter(({ version }) => version !== current);
  if (odd.length) throw new Error(`The versions disagree: ${read.map(({ file, version }) => `${file} ${version}`).join(", ")}. Fix them first.`);
  const next = bump(current, part);
  for (const { file, line, text } of read) writeFileSync(join(root, file), text.replace(line, `$1${next}$3`));
  console.log(`${current} → ${next} in ${files.map(([file]) => file).join(", ")}. Write docs/release-notes/v${next}.md before releasing.`);
}
