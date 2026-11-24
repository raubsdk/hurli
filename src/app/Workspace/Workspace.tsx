import { useEffect, useState } from "react";
import { useService, useSignal } from "@artisansdk/architect/react";
import { Collections } from "../Collections/Collections";
import { DocumentWorkspace } from "./Components/DocumentWorkspace";
import { Tabs } from "./Components/Tabs";

export function RequestWorkspace() {
  const collections = useService(Collections);
  const { document, loadingFile, documentError } = useSignal(collections.state);
  // Most files open within a frame or two; announce only a read that takes long enough to notice.
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    setSlow(false);
    if (!loadingFile) return;
    const timer = setTimeout(() => setSlow(true), 300);
    return () => clearTimeout(timer);
  }, [loadingFile]);
  return (
    <main id="workspace" tabIndex={-1} className="flex h-full min-h-0 flex-col">
      <Tabs />
      {loadingFile && slow && <p role="status" className="border-b border-border px-4 py-2 text-sm text-muted">Opening file…</p>}
      {documentError && <p role="alert" className="border-b border-border px-4 py-2 text-sm">{documentError}</p>}
      {/* Collections keeps at least one tab open, so this is empty only for the instant a folder is switching. */}
      {document && (
        <div id="request-panel" role="tabpanel" aria-labelledby={`tab-${document.path}`} className="flex min-h-0 flex-1 flex-col">
          <DocumentWorkspace document={document} />
        </div>
      )}
    </main>
  );
}
