import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import istanbul from "vite-plugin-istanbul";
// @ts-expect-error type error without @types/node package
import process from "node:process";
const host = process.env.TAURI_DEV_HOST;

// https://vite.dev/config/
export default defineConfig(() => ({
  plugins: [
    react(),
    tailwindcss(),
    // `task test:ui:coverage` only: counts what the UI tests run (window.__coverage__, collected by tests/ui/fixtures.ts).
    ...(process.env.UI_COVERAGE ? [istanbul({ include: "src/*", extension: [".ts", ".tsx"] })] : []),
  ],
  resolve: {
    // Local Workbench brings nested dependencies; hooks, proxies, and panels must share their runtimes.
    dedupe: [
      "react",
      "react-dom",
      "@artisansdk/architect",
      "valtio",
      "react-resizable-panels",
    ],
  },

  // Vite options tailored for Tauri development and only applied in `tauri dev` or `tauri build`
  //
  // 1. prevent Vite from obscuring rust errors
  clearScreen: false,
  // 2. tauri expects a fixed port, fail if that port is not available
  server: {
    port: 1420,
    strictPort: true,
    host: host || false,
    hmr: host
      ? {
          protocol: "ws",
          host,
          port: 1421,
        }
      : undefined,
    watch: {
      // 3. tell Vite to ignore watching `src-tauri`
      ignored: ["**/src-tauri/**"],
    },
  },
}));
