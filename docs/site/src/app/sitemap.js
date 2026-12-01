import { docs } from "../lib/docs";

export const dynamic = "force-static";

export default function sitemap() {
  const paths = ["/", "/downloads/", "/docs/", ...docs().map(({ slug }) => `/docs/${slug}/`)];
  return paths.map((path) => ({ url: `https://hurli.dev${path}` }));
}
