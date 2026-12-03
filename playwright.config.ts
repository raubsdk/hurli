import { defineConfig, devices } from "@playwright/test";

// UI tests: the Vite app in WebKit (the engine behind the macOS app's WKWebView), with Tauri's native side replaced
// by tests/ui/tauri.js. Files are *.ui.ts so bun test, which runs *.test.ts and *.spec.ts, leaves them alone.
// With UI_COVERAGE set (task test:ui:coverage), Vite instruments the source, so it gets a server of its own rather
// than reusing a running `bun run dev`.
const coverage = !!process.env.UI_COVERAGE;
const port = coverage ? 1430 : 1420;

export default defineConfig({
  testDir: "tests/ui",
  testMatch: "**/*.ui.ts",
  fullyParallel: true,
  use: { baseURL: `http://localhost:${port}`, trace: "retain-on-failure" },
  projects: [{ name: "webkit", use: { ...devices["Desktop Safari"], viewport: { width: 1280, height: 800 } } }],
  webServer: { command: `bun run dev --port ${port}`, url: `http://localhost:${port}`, reuseExistingServer: !coverage },
});
