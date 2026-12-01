import DocsLayout from "../../components/DocsLayout";
import { docs, og } from "../../lib/docs";

export const metadata = {
  title: "Hurli documentation",
  description: "How to use Hurli: collections, visual and raw editing, running requests, environments and secrets, shortcuts, the Hurl CLI, and troubleshooting.",
  alternates: { canonical: "/docs/" },
  openGraph: { title: "Hurli documentation", description: "How to use Hurli, the local-first desktop client for Hurl files.", url: "/docs/", images: [og] },
};

export default function Docs() {
  const pages = docs();
  return (
    <DocsLayout pages={pages}>
      <h1 className="text-5xl font-semibold tracking-tight">Documentation</h1>
      <p className="mt-6 max-w-2xl text-lg text-muted">Hurli is a desktop client for Hurl files. Everything you do in it is ordinary Hurl text in your own folders, so the same files run in your terminal and CI.</p>
      <ul className="mt-12 grid gap-6 min-[641px]:grid-cols-2">
        {pages.map((page) => (
          <li key={page.slug} className="border-t border-line pt-5">
            <a className="text-lg font-semibold" href={`/docs/${page.slug}/`}>{page.title}</a>
            <p className="mt-2 text-sm text-muted">{page.description}</p>
          </li>
        ))}
      </ul>
    </DocsLayout>
  );
}
