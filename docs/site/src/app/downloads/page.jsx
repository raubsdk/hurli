import Header from "../../components/Header";
import { og } from "../../lib/docs";
import { githubApiReleasesUrl, githubRepositoryUrl } from "../../lib/releases";
import Releases from "./Releases";

export const metadata = {
  title: "Download Hurli — Releases for macOS, Windows, and Linux",
  description: "Download available Hurli installers for macOS, Windows, and Linux, directly from GitHub releases.",
  alternates: { canonical: "/downloads/" },
  openGraph: {
    title: "Download Hurli",
    description: "Available installers for macOS, Windows, and Linux.",
    url: "/downloads/",
    images: [og],
  },
};

// Baked in at build time so the page arrives with buttons; the Pages workflow rebuilds on each published release.
async function latestRelease() {
  try {
    const response = await fetch(`${githubApiReleasesUrl}/latest`, {
      headers: { Accept: "application/vnd.github+json", ...(process.env.GITHUB_TOKEN && { Authorization: `Bearer ${process.env.GITHUB_TOKEN}` }) },
    });
    const release = response.ok ? await response.json() : null;
    return typeof release?.tag_name === "string" && Array.isArray(release.assets) ? release : null;
  } catch {
    return null; // ponytail: build-time miss falls back to the client fetch
  }
}

export default async function Downloads() {
  const initial = await latestRelease();
  return (
    <>
      <Header />
      <main className="mx-auto w-[calc(100%-40px)] max-w-5xl py-16 min-[641px]:py-24">
        <h1 className="text-5xl font-semibold tracking-tight">Download Hurli</h1>
        <Releases initial={initial} />
        <noscript><p className="mt-8">Enable JavaScript to list downloads here, or use the GitHub releases link below.</p></noscript>
        <p className="mt-10 border-t border-line pt-8"><a className="inline-flex min-h-11 items-center text-sm underline underline-offset-4" href={`${githubRepositoryUrl}/releases`}>View all releases on GitHub</a></p>
      </main>
    </>
  );
}
