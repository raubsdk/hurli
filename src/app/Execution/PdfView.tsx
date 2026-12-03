import { useEffect, useRef, useState } from "react";
import { GlobalWorkerOptions, getDocument, type PDFDocumentProxy, type RenderTask } from "pdfjs-dist/legacy/build/pdf.mjs";
import worker from "pdfjs-dist/legacy/build/pdf.worker.min.mjs?url";

// The legacy build: the newest pdf.js expects JavaScript that the WebKit of older supported macOS versions lacks.
GlobalWorkerOptions.workerSrc = worker;

/** Pages past this many aren't drawn. ponytail: a fixed cap; virtualize the page list if long PDFs need all pages. */
const PAGE_LIMIT = 500;

/**
 * A PDF response drawn page by page with pdf.js, from its bytes: nothing is fetched, no PDF script runs, and links
 * aren't active (pages are pictures). A page draws when it scrolls near the view. Loaded only when a PDF is shown
 * (ResponsePane imports it lazily). ponytail: standard fonts and CJK character maps aren't bundled, so a PDF that
 * relies on them draws with system fonts.
 */
export default function PdfView({ bytes }: { bytes: Uint8Array }) {
  const [pdf, setPdf] = useState<{ document: PDFDocumentProxy; ratio: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    setPdf(null);
    setError(null);
    // pdf.js takes ownership of the buffer it's given, and the hex view still reads these bytes.
    const task = getDocument({ data: bytes.slice(), enableXfa: false });
    // A replaced load (new bytes, or React re-running the effect) rejects with "Loading aborted"; ignore it.
    let current = true;
    task.promise
      .then(async (document) => {
        const first = (await document.getPage(1)).getViewport({ scale: 1 });
        if (current) setPdf({ document, ratio: first.width / first.height });
      })
      .catch((reason: unknown) => { if (current) setError(`This PDF can't be shown: ${reason instanceof Error ? reason.message : String(reason)}`); });
    return () => {
      current = false;
      void task.destroy();
    };
  }, [bytes]);
  if (error) return <p role="alert" className="px-4 py-3 text-sm">{error}</p>;
  if (!pdf) return <p role="status" className="px-4 py-3 text-sm text-muted">Loading PDF…</p>;
  const count = pdf.document.numPages;
  return (
    <div className="pdf-view">
      {Array.from({ length: Math.min(count, PAGE_LIMIT) }, (_, index) => <Page key={index} document={pdf.document} number={index + 1} count={count} ratio={pdf.ratio} />)}
      {count > PAGE_LIMIT && <p className="text-xs text-muted">Showing the first {PAGE_LIMIT} of {count} pages. Save the body to read the rest.</p>}
    </div>
  );
}

function Page({ document, number, count, ratio }: { document: PDFDocumentProxy; number: number; count: number; ratio: number }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [near, setNear] = useState(false);
  const [drawn, setDrawn] = useState<number | null>(null); // the page's own ratio, once drawn
  useEffect(() => {
    const element = canvas.current;
    if (!element) return;
    const observer = new IntersectionObserver(([entry]) => { if (entry.isIntersecting) setNear(true); }, { rootMargin: "800px 0px" });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    if (!near) return;
    let task: RenderTask | null = null;
    let cancelled = false;
    void document.getPage(number).then((page) => {
      const element = canvas.current;
      if (cancelled || !element) return;
      const natural = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: (element.clientWidth / natural.width) * devicePixelRatio });
      element.width = Math.floor(viewport.width);
      element.height = Math.floor(viewport.height);
      setDrawn(natural.width / natural.height);
      task = page.render({ canvas: element, viewport });
      task.promise.catch(() => { /* cancelled, or a damaged page: it stays blank */ });
    });
    return () => {
      cancelled = true;
      task?.cancel();
    };
  }, [near, document, number]);
  return <canvas ref={canvas} className="pdf-page" style={{ aspectRatio: drawn ?? ratio }} role="img" aria-label={`Page ${number} of ${count}`} />;
}
