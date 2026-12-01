import Header from "../../components/Header";
import { og } from "../../lib/docs";
import { githubRepositoryUrl } from "../../lib/releases";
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

export default function Downloads() {
  return (
    <>
      <Header />
      <main className="mx-auto w-[calc(100%-40px)] max-w-5xl py-16 min-[641px]:py-24">
        <h1 className="text-5xl font-semibold tracking-tight">Download Hurli</h1>
        <Releases />
        <noscript><p className="mt-8">Enable JavaScript to list downloads here, or use the GitHub releases link below.</p></noscript>
        <p className="mt-10 border-t border-line pt-8"><a className="inline-flex min-h-11 items-center text-sm underline underline-offset-4" href={`${githubRepositoryUrl}/releases`}>View all releases on GitHub</a></p>
      </main>
    </>
  );
}
