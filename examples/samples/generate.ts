/**
 * Writes the performance samples (see README.md). Deterministic: running it again gives the same bytes.
 *
 *   bun examples/samples/generate.ts            request files (kept in the repo) + large-folder/ (ignored by git)
 */
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const here = import.meta.dir;
const VISUAL_LIMIT = 128 * 1024; // HurlParser.project's cap
const EDITOR_LIMIT = 2 * 1024 * 1024; // Rust's read limit

/** Request `i`: one of five shapes (JSON POST, GET with query and asserts, form PUT, Basic-auth DELETE, multipart). */
function request(i: number): string {
  const lines = [`# Request ${i}`];
  switch (i % 5) {
    case 0:
      lines.push(
        `POST https://api.example.com/v1/items?trace=${i}`,
        "Accept: application/json",
        "Authorization: Bearer {{token}}",
        `X-Request-Id: req-${i}`,
        "```json",
        `{"name": "item ${i}", "tags": ["alpha", "beta"], "count": ${i}, "owner": "{{user_id}}"}`,
        "```",
        "HTTP 201",
        "[Captures]",
        `item_${i}: jsonpath "$.id"`,
        "[Asserts]",
        'header "Content-Type" contains "json"',
        `jsonpath "$.name" == "item ${i}"`,
      );
      break;
    case 1:
      lines.push(
        `GET https://api.example.com/v1/items/{{item_${i - 1}}}`,
        "Accept: application/json",
        "X-API-Key: {{api_key}}",
        "[Query]",
        "limit: 20",
        `page: ${i}`,
        "filter: status:active",
        "HTTP 200",
        "[Asserts]",
        "status == 200",
        'jsonpath "$.items" count > 0',
        'jsonpath "$.items[0].id" exists',
        "duration < 1000",
      );
      break;
    case 2:
      lines.push(
        `PUT https://api.example.com/v1/profile/${i}`,
        "Content-Language: en",
        "#~ X-Debug: true",
        "[Form]",
        `name: Person ${i}`,
        "email: {{email}}",
        "newsletter: true",
        "HTTP 204",
      );
      break;
    case 3:
      lines.push(
        `DELETE https://api.example.com/v1/items/${i}`,
        "[BasicAuth]",
        "{{user}}: {{password}}",
        "HTTP *",
        "[Asserts]",
        "status < 500",
      );
      break;
    default:
      lines.push(
        "POST https://api.example.com/v1/uploads",
        "Authorization: Bearer {{token}}",
        "[Multipart]",
        `title: Upload ${i}`,
        "file: file,data.bin; application/octet-stream",
        "HTTP 201",
        "[Captures]",
        `upload_${i}: header "Location"`,
      );
  }
  return lines.join("\n") + "\n";
}

const file = (count: number) => Array.from({ length: count }, (_, i) => request(i + 1)).join("\n");

function write(path: string, text: string) {
  mkdirSync(join(path, ".."), { recursive: true });
  writeFileSync(path, text);
}

// Request files: S (one request), M (50), L (as many requests as fit under Visual mode's 128 KB cap), XL (Raw only).
let large = 200;
while (Buffer.byteLength(file(large + 1)) < VISUAL_LIMIT) large++;
let huge = 2500;
while (Buffer.byteLength(file(huge)) < 1.5 * 1024 * 1024) huge += 50;
const requests = { "small.hurl": file(1), "medium.hurl": file(50), "large.hurl": file(large), "huge.hurl": file(huge) };
for (const [name, text] of Object.entries(requests)) {
  if (Buffer.byteLength(text) > EDITOR_LIMIT) throw new Error(`${name} is over the editor limit`);
  write(join(here, "requests", name), text);
}

// One file per response sample, against server.ts.
const responses = { "json-10k": "10 KB JSON", "json-5m": "5 MB JSON", "text-50m": "50 MB text", "bytes-200m": "200 MB, past the view limit", "png-20m": "20 MB PNG", "protobuf": "Protobuf, binary", "protobuf-text": "Protobuf of text fields only, which arrives as text", "msgpack": "MessagePack" };
for (const [route, label] of Object.entries(responses)) {
  write(join(here, "responses", `${route}.hurl`), `# ${label} (run examples/samples/server.ts first)\nGET http://localhost:8787/${route}\nHTTP 200\n`);
}

// Large folder: 200 folders up to five deep, ten .hurl files in each (2,000), and 5,000 files the scan skips (other
// extensions, and a node_modules it never enters).
const folder = join(here, "large-folder");
rmSync(folder, { recursive: true, force: true });
for (let k = 0; k < 200; k++) {
  const depth = (k % 5) + 1;
  const path = [`area-${k % 8}`, ...Array.from({ length: depth - 1 }, (_, level) => `level${level + 2}-${(k >> level) % 3}`), `folder-${k}`];
  const directory = join(folder, ...path);
  for (let f = 0; f < 10; f++) write(join(directory, `request-${f}.hurl`), request(k * 10 + f + 1));
  for (let f = 0; f < 12; f++) write(join(directory, `fixture-${f}.${f % 2 ? "json" : "txt"}`), `{"fixture": ${f}}\n`);
}
for (let f = 0; f < 2600; f++) write(join(folder, "node_modules", `package-${f % 100}`, `file-${f}.js`), "module.exports = {};\n");

const sizes = Object.entries(requests).map(([name, text]) => `${name} ${(Buffer.byteLength(text) / 1024).toFixed(1)} KB, ${text.split("\n# Request").length} requests`);
console.log(sizes.join("\n"));
console.log("large-folder: 2,000 .hurl files in 200 folders; 2,400 other files; node_modules with 2,600");
