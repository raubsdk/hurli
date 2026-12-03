/**
 * Serves the response samples on http://localhost:8787 (PORT overrides) for examples/samples/responses/*.hurl.
 * Bodies are built on first request and kept in memory, so they never sit in the repo.
 *
 *   bun examples/samples/server.ts
 */
import { json, MB, msgpack, png, protobuf, protobufText, text } from "./payloads";

const routes: Record<string, [string, () => string | Buffer]> = {
  "/json-10k": ["application/json", () => json(10 * 1024)],
  "/json-5m": ["application/json", () => json(5 * MB)],
  "/text-50m": ["text/plain; charset=utf-8", () => text(50 * MB)],
  "/bytes-200m": ["application/octet-stream", () => Buffer.alloc(200 * MB, 0x61)],
  "/png-20m": ["image/png", () => png(20 * MB)],
  "/protobuf": ["application/x-protobuf", protobuf],
  "/protobuf-text": ["application/x-protobuf", protobufText],
  "/msgpack": ["application/msgpack", msgpack],
};
const cache = new Map<string, string | Buffer>();

const server = Bun.serve({
  port: Number(process.env.PORT ?? 8787),
  fetch(request) {
    const route = routes[new URL(request.url).pathname];
    if (!route) return new Response("Not found", { status: 404 });
    const [type, build] = route;
    const path = new URL(request.url).pathname;
    if (!cache.has(path)) cache.set(path, build());
    return new Response(cache.get(path)!, { headers: { "Content-Type": type } });
  },
});
console.log(`Response samples on http://localhost:${server.port}: ${Object.keys(routes).join(" ")}`);
