import { useService, useSignal } from "@artisansdk/architect/react";
import { FileCode2 } from "lucide-react";
import { Collections } from "../Collections/Collections";
import { DocumentWorkspace } from "./Components/DocumentWorkspace";
import { Tabs } from "./Components/Tabs";

export function RequestWorkspace() {
  const collections = useService(Collections);
  const { document, loadingFile, documentError } = useSignal(collections.state);
  return (
    <main id="workspace" tabIndex={-1} className="flex h-full min-h-0 flex-col">
      <Tabs />
      {loadingFile && <p role="status" className="border-b border-border px-4 py-2 text-sm text-muted">Opening file…</p>}
      {documentError && <p role="alert" className="border-b border-border px-4 py-2 text-sm">{documentError}</p>}
      {document ? (
        <div id="request-panel" role="tabpanel" aria-labelledby={`tab-${document.path}`} className="flex min-h-0 flex-1 flex-col">
          <DocumentWorkspace document={document} />
        </div>
      ) : (
        <div className="flex flex-1 items-center justify-center p-8">
          <div className="max-w-sm text-center">
            <FileCode2 size={32} strokeWidth={1.25} aria-hidden="true" className="mx-auto mb-5 text-muted" />
            <h1 className="text-2xl font-semibold tracking-tight">No request open</h1>
            <p className="mt-3 text-sm leading-relaxed text-muted">Open a folder, then select a Hurl file from Collections.</p>
          </div>
        </div>
      )}
    </main>
  );
}
