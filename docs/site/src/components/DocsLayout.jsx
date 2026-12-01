import Header from "./Header";

/** A docs page: the guide's contents beside the article. */
export default function DocsLayout({ pages, current, children }) {
  return (
    <>
      <Header />
      <div className="mx-auto w-[calc(100%-40px)] min-[641px]:w-[calc(100%-56px)] min-[901px]:w-[min(1160px,calc(100%-96px))] grid gap-10 pb-24 min-[901px]:grid-cols-[220px_minmax(0,1fr)] min-[901px]:gap-16">
        <nav aria-label="Documentation" className="text-sm min-[901px]:sticky min-[901px]:top-8 min-[901px]:self-start">
          <p className="mb-3 font-mono text-xs text-muted"><span className="mr-2 text-accent" aria-hidden="true">//</span>Guide</p>
          <ul className="grid gap-1 max-[900px]:flex max-[900px]:flex-wrap max-[900px]:gap-x-4">
            {pages.map((page) => (
              <li key={page.slug}>
                <a href={`/docs/${page.slug}/`} aria-current={page.slug === current ? "page" : undefined}
                  className="inline-flex min-h-9 items-center text-muted hover:text-foreground aria-[current=page]:font-semibold aria-[current=page]:text-foreground">{page.title}</a>
              </li>
            ))}
          </ul>
        </nav>
        <main id="main" className="min-w-0">{children}</main>
      </div>
    </>
  );
}
