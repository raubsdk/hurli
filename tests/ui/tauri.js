// Stands in for Tauri's native side when the UI tests run the Vite app in a plain browser: the window.__TAURI_INTERNALS__
// object that @tauri-apps/api and its plugins talk to (the same shape as @tauri-apps/api/mocks). Injected before the
// app loads by fixtures.ts with the test's fixtures in window.__HURLI__:
//   files:   { "/path/file.hurl": "text" }, what read_document and the fs plugin read
//   bodies:  { "store/a": "text" | [bytes] | { size } }, what read_body serves; { size } is that many bytes counting 0–255
//   results: { run_hurl: RunResult, …any other command: its return value }
// Every call lands in window.__HURLI__.calls as [command, args], for tests to check what the app sent.
(() => {
  const hurli = window.__HURLI__;
  hurli.calls = [];
  const generated = new Map();
  const encode = (value) => {
    if (typeof value === "string") return new TextEncoder().encode(value);
    if (Array.isArray(value)) return Uint8Array.from(value);
    if (!generated.has(value.size)) generated.set(value.size, Uint8Array.from({ length: value.size }, (_, at) => at % 256));
    return generated.get(value.size);
  };
  const base = (path) => path.slice(path.lastIndexOf("/") + 1);
  const handlers = {
    read_body: ({ body, offset, length }) => encode(hurli.bodies[body] ?? "").slice(offset, offset + length).buffer,
    read_document: ({ path }) => ({ source: hurli.files[path] ?? "", revision: "1" }),
    move_document: ({ path, directory, name }) => `${directory}/${name ?? base(path)}`,
    create_document: ({ directory, name }) => `${directory}/${name}`,
    "plugin:fs|read_file": ({ path }) => [...encode(hurli.files[path] ?? "")],
    "plugin:menu|new": () => [1, "menu"],
    "plugin:path|resolve_directory": () => "/home",
    "plugin:path|dirname": ({ path }) => path.slice(0, path.lastIndexOf("/")) || "/",
    "plugin:path|join": ({ paths }) => paths.join("/").replace(/\/+/g, "/"),
  };
  const callbacks = new Map();
  let next = 1;
  window.isTauri = true;
  window.__TAURI_INTERNALS__ = {
    metadata: { currentWindow: { label: "main" }, currentWebview: { windowLabel: "main", label: "main" } },
    callbacks,
    transformCallback(callback, once = false) {
      const id = next++;
      callbacks.set(id, (data) => { if (once) callbacks.delete(id); return callback?.(data); });
      return id;
    },
    unregisterCallback: (id) => callbacks.delete(id),
    runCallback: (id, data) => callbacks.get(id)?.(data),
    convertFileSrc: (path) => path,
    async invoke(command, args = {}) {
      hurli.calls.push([command, args]);
      if (command in hurli.results) return structuredClone(hurli.results[command]);
      return handlers[command]?.(args) ?? null;
    },
  };
  window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener: () => {} };
})();
