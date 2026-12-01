import DocsLayout from "../../../components/DocsLayout";
import { docs, og } from "../../../lib/docs";

export const dynamicParams = false;

export function generateStaticParams() {
  return docs().map(({ slug }) => ({ slug }));
}

export async function generateMetadata({ params }) {
  const { slug } = await params;
  const page = docs().find((candidate) => candidate.slug === slug);
  const title = `${page.title} — Hurli docs`;
  const url = `/docs/${slug}/`;
  return {
    title,
    description: page.description,
    alternates: { canonical: url },
    openGraph: { type: "article", title, description: page.description, url, images: [og] },
  };
}

export default async function DocPage({ params }) {
  const { slug } = await params;
  const pages = docs();
  const index = pages.findIndex((page) => page.slug === slug);
  const [page, previous, next] = [pages[index], pages[index - 1], pages[index + 1]];
  return (
    <DocsLayout pages={pages} current={slug}>
      <article className="docs-prose" dangerouslySetInnerHTML={{ __html: `<h1>${page.title}</h1>${page.html}` }} />
      <nav aria-label="Previous and next" className="mt-16 flex justify-between gap-6 border-t border-line pt-6 text-sm">
        {previous ? <a href={`/docs/${previous.slug}/`}>← {previous.title}</a> : <span />}
        {next && <a href={`/docs/${next.slug}/`}>{next.title} →</a>}
      </nav>
    </DocsLayout>
  );
}
