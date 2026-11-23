import "reflect-metadata";
import React from "react";
import ReactDOM from "react-dom/client";
import { ApplicationProvider } from "@artisansdk/architect/react";
import App from "./App";
import { app } from "./app/bootstrap";
import "@raubjo/tooltip"; // auto-boots: shows a tooltip for any element with data-tooltip
import "./App.css";

function StartupError() {
  return (
    <main className="p-8" role="alert">
      <h1 className="text-xl font-semibold">Hurli could not open the workspace</h1>
      <p className="mt-3 text-sm text-muted">Close and reopen the app to try again.</p>
    </main>
  );
}

const root = ReactDOM.createRoot(document.getElementById("root")!);
let runtime: ReturnType<typeof app.run> | undefined;

try {
  // Own the application lifetime outside React's Strict Mode effect replay.
  runtime = app.run();
  root.render(
    <React.StrictMode>
      <ApplicationProvider container={runtime.container} errorFallback={<StartupError />}>
        <App />
      </ApplicationProvider>
    </React.StrictMode>,
  );
} catch (error) {
  console.error("Hurli startup failed:", error);
  root.render(<StartupError />);
}

if (import.meta.hot) {
  import.meta.hot.dispose(() => {
    root.unmount();
    if (runtime) {
      window.removeEventListener("beforeunload", runtime.stop);
      runtime.stop();
    }
  });
}
