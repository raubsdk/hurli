/**
 * Writes src-tauri/licenses/THIRD-PARTY-NOTICES.txt: the license texts of the Rust crates and JavaScript packages
 * compiled into Hurli, which their licenses (MIT, BSD, Apache-2.0…) require to ship with it. The bundled Hurl engine's
 * licenses are the other files in that folder. Packages with the same text share one copy.
 *
 *   bun scripts/notices.ts
 *
 * ponytail: all platforms' crates at once (a superset per build) and every runtime dependency in node_modules, bundled
 * or not; over-inclusive is safe, missing one isn't.
 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

const root = join(import.meta.dir, "..");
const out = join(root, "src-tauri/licenses/THIRD-PARTY-NOTICES.txt");
/** The same, for the app's open source license list (Window > Compliance), loaded only when it opens. */
const json = join(root, "src/app/Compliance/notices.json");

interface Package { name: string; version: string; license: string; authors: string; texts: string[] }

/**
 * The standard text for a package that ships no license file, under the first of these its license allows (a
 * dual-licensed package may be used under either). Apache-2.0's full text appears in this file already, from the many
 * packages that include it.
 */
const fallbacks: Record<string, (holder: string, pkg: Package) => string> = {
  MIT: (holder) => `MIT License

Copyright (c) ${holder}

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated
documentation files (the "Software"), to deal in the Software without restriction, including without limitation the
rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit
persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the
Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE
WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR
COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR
OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.`,
  "Apache-2.0": (holder) => `Copyright ${holder}

Licensed under the Apache License, Version 2.0 (the full text appears elsewhere in this file). Unless required by
applicable law or agreed to in writing, software distributed under the License is distributed on an "AS IS" BASIS,
WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.`,
  "BSD-3-Clause": (holder) => `Copyright (c) ${holder}

Redistribution and use in source and binary forms, with or without modification, are permitted provided that the
following conditions are met:

1. Redistributions of source code must retain the above copyright notice, this list of conditions and the following
   disclaimer.
2. Redistributions in binary form must reproduce the above copyright notice, this list of conditions and the following
   disclaimer in the documentation and/or other materials provided with the distribution.
3. Neither the name of the copyright holder nor the names of its contributors may be used to endorse or promote products
   derived from this software without specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS" AND ANY EXPRESS OR IMPLIED WARRANTIES,
INCLUDING, BUT NOT LIMITED TO, THE IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE
DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT HOLDER OR CONTRIBUTORS BE LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL,
SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR
SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON ANY THEORY OF LIABILITY,
WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE
OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.`,
  Zlib: (holder) => `Copyright (c) ${holder}

This software is provided 'as-is', without any express or implied warranty. In no event will the authors be held
liable for any damages arising from the use of this software.

Permission is granted to anyone to use this software for any purpose, including commercial applications, and to alter
it and redistribute it freely, subject to the following restrictions:

1. The origin of this software must not be misrepresented; you must not claim that you wrote the original software. If
   you use this software in a product, an acknowledgment in the product documentation would be appreciated but is not
   required.
2. Altered source versions must be plainly marked as such, and must not be misrepresented as being the original
   software.
3. This notice may not be removed or altered from any source distribution.`,
  "MPL-2.0": (_holder, pkg) => `This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/. Hurli uses it unmodified; its source is
available at https://crates.io/crates/${pkg.name}/${pkg.version}.`,
};

function fallback(pkg: Package): string {
  const allowed = pkg.license.split(/\s+(?:OR|AND)\s+|\//).map((id) => id.replace(/[()]/g, "").trim());
  const id = Object.keys(fallbacks).find((candidate) => allowed.includes(candidate));
  const holder = pkg.authors || `the ${pkg.name} authors`;
  return id ? `(No license file in the package; it declares ${pkg.license}. Used under ${id}:)\n\n${fallbacks[id](holder, pkg)}` : `(No license file in the package; it declares ${pkg.license}.)`;
}

const licenseFiles = (directory: string) => readdirSync(directory)
  .filter((file) => /^(licen[cs]e|copying|notice)/i.test(file))
  .sort()
  .map((file) => readFileSync(join(directory, file), "utf8").replace(/\r\n/g, "\n").trim());

/** Crates reachable from hurli through normal (not dev or build) dependencies. */
function crates(): Package[] {
  const metadata = JSON.parse(Bun.spawnSync(["cargo", "metadata", "--format-version", "1", "--manifest-path", join(root, "src-tauri/Cargo.toml")]).stdout.toString());
  const nodes = new Map<string, { deps: { pkg: string; dep_kinds: { kind: string | null }[] }[] }>(metadata.resolve.nodes.map((node: { id: string }) => [node.id, node]));
  const packages = new Map<string, { name: string; version: string; license: string | null; authors: string[]; manifest_path: string }>(metadata.packages.map((pkg: { id: string }) => [pkg.id, pkg]));
  const seen = new Set<string>();
  const queue = [metadata.resolve.root as string];
  while (queue.length) {
    const id = queue.pop()!;
    if (seen.has(id)) continue;
    seen.add(id);
    for (const dep of nodes.get(id)?.deps ?? []) if (dep.dep_kinds.some((kind) => kind.kind === null)) queue.push(dep.pkg);
  }
  seen.delete(metadata.resolve.root);
  return [...seen].map((id) => packages.get(id)!).map((pkg) => ({ name: pkg.name, version: pkg.version, license: pkg.license ?? "see text", authors: pkg.authors.map((author) => author.replace(/\s*<[^>]*>/, "")).join(", "), texts: licenseFiles(dirname(pkg.manifest_path)) }));
}

/** The root package.json's dependencies and theirs, as installed. */
function javascript(): Package[] {
  const found = new Map<string, Package>();
  const visit = (name: string) => {
    const directory = join(root, "node_modules", name);
    if (found.has(name) || !existsSync(join(directory, "package.json"))) return;
    const pkg = JSON.parse(readFileSync(join(directory, "package.json"), "utf8"));
    const license = typeof pkg.license === "string" ? pkg.license : pkg.license?.type ?? "see text";
    const author = typeof pkg.author === "string" ? pkg.author.replace(/\s*[<(][^>)]*[>)]/g, "") : pkg.author?.name ?? "";
    found.set(name, { name, version: pkg.version, license, authors: author, texts: licenseFiles(directory) });
    for (const dependency of Object.keys(pkg.dependencies ?? {})) visit(dependency);
  };
  for (const dependency of Object.keys(JSON.parse(readFileSync(join(root, "package.json"), "utf8")).dependencies)) visit(dependency);
  return [...found.values()];
}

/** Packages sharing a license text, in name order. */
function grouped(packages: Package[]): Map<string, Package[]> {
  const groups = new Map<string, Package[]>();
  for (const pkg of packages.sort((a, b) => a.name.localeCompare(b.name) || a.version.localeCompare(b.version))) {
    const text = pkg.texts.join("\n\n") || fallback(pkg);
    groups.set(text, [...(groups.get(text) ?? []), pkg]);
  }
  return groups;
}

function section(title: string, packages: Package[]): string {
  const groups = grouped(packages);
  const blocks = [...groups].map(([text, group]) => `${group.map((pkg) => `${pkg.name} ${pkg.version} (${pkg.license})`).join("\n")}\n\n${text}`);
  return `${"=".repeat(80)}\n${title}\n${"=".repeat(80)}\n\n${blocks.join(`\n\n${"-".repeat(80)}\n\n`)}\n`;
}

const rust = crates();
const js = javascript();
writeFileSync(out, `Third-party notices for Hurli

Hurli is MIT licensed (see LICENSE). It includes the software below, under the licenses that follow each list.
The bundled Hurl engine and its libraries are covered by the other files in this folder.

${section(`Rust crates (${rust.length})`, rust)}
${section(`JavaScript packages (${js.length})`, js)}`);
const texts: string[] = [];
const index = new Map<string, number>();
const entries = ([["Rust", rust], ["JavaScript", js]] as const).flatMap(([ecosystem, packages]) => [...grouped(packages)].flatMap(([text, group]) => {
  if (!index.has(text)) index.set(text, texts.push(text) - 1);
  return group.map((pkg) => ({ name: pkg.name, version: pkg.version, license: pkg.license, ecosystem, text: index.get(text)! }));
}));
writeFileSync(json, JSON.stringify({ packages: entries.sort((a, b) => a.name.localeCompare(b.name) || a.version.localeCompare(b.version)), texts }));
const unmatched = [...rust, ...js].filter((pkg) => !pkg.texts.length && fallback(pkg).endsWith(".)")).map((pkg) => `${pkg.name} ${pkg.version} (${pkg.license})`);
console.log(`Wrote ${out}: ${rust.length} crates, ${js.length} JavaScript packages${unmatched.length ? `; no license text for ${unmatched.join(", ")}` : ""}`);
