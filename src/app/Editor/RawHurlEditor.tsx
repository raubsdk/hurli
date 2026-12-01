import { useEffect, useRef } from "react";
import { DocumentController } from "./DocumentController";
import { endTiming } from "../Workbench/timing";

export function RawHurlEditor({ document }: { document: DocumentController }) {
  const host = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!host.current) return;
    const unmount = document.mount(host.current);
    endTiming("Open file", "Raw ↔ Visual");
    return unmount;
  }, [document]);
  return <div ref={host} className="hurl-editor request-editor" />;
}
