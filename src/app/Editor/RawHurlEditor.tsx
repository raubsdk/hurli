import { useEffect, useRef } from "react";
import { DocumentController } from "./DocumentController";

export function RawHurlEditor({ document }: { document: DocumentController }) {
  const host = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (host.current) return document.mount(host.current);
  }, [document]);
  return <div ref={host} className="hurl-editor request-editor" />;
}
