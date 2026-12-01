import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { Marked } from "marked";

const directory = join(process.cwd(), "content/docs");

/** Headings get ids, so sections can be linked (#environments). */
const markdown = new Marked({
  renderer: {
    heading({ tokens, depth }) {
      const text = this.parser.parseInline(tokens);
      const id = text.replace(/<[^>]+>/g, "").toLowerCase().replace(/&[a-z]+;/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
      return `<h${depth} id="${id}">${text}</h${depth}>\n`;
    },
  },
});

/**
 * The user guide: content/docs/NN-slug.md, in file-name order. Each starts with front matter (`title`, `description`);
 * the rest is Markdown, rendered at build time (the site is a static export).
 */
export function docs() {
  return readdirSync(directory).filter((file) => file.endsWith(".md")).sort().map((file) => {
    const source = readFileSync(join(directory, file), "utf8");
    const front = /^---\n([\s\S]*?)\n---\n/.exec(source);
    if (!front) throw new Error(`${file} has no front matter`);
    const meta = Object.fromEntries(front[1].split("\n").map((line) => [line.slice(0, line.indexOf(":")).trim(), line.slice(line.indexOf(":") + 1).trim()]));
    return { slug: file.replace(/^\d+-/, "").replace(/\.md$/, ""), title: meta.title, description: meta.description, html: markdown.parse(source.slice(front[0].length)) };
  });
}

/** Link-preview image for every page (1200×630); child openGraph objects replace the parent's, so each page lists it. */
export const og = { url: "/assets/og.png", width: 1200, height: 630, alt: "Hurli — Your requests. Your files." };
