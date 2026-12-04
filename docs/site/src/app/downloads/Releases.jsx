"use client";

import { useEffect, useState } from "react";
import { githubApiReleasesUrl, githubRepositoryUrl } from "../../lib/releases";
import { installers } from "./installers";

const button = "inline-flex min-h-11 items-center justify-center rounded-md bg-white px-5 py-2 text-sm font-semibold text-background hover:bg-neutral-200 hover:text-background";

export default function Releases({ initial }) {
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState(initial ? { status: "ready", release: initial, error: "" } : { status: "loading", release: null, error: "" });

  useEffect(() => {
    // The page arrives with the release its build found. Check again quietly: a build can run before GitHub lists a
    // release published seconds earlier as the latest, and a stale page would otherwise stay stale until the next build.
    // Without a build-time release, or after Try again, show loading and errors.
    const quiet = !!initial && attempt === 0;
    const controller = new AbortController();
    async function load() {
      if (!quiet) setState({ status: "loading", release: null, error: "" });
      try {
        // ponytail: /latest skips pre-releases and drafts; older releases live behind the GitHub link
        const response = await fetch(`${githubApiReleasesUrl}/latest`, {
          headers: { Accept: "application/vnd.github+json" },
          signal: controller.signal,
        });
        if (response.status === 404) return quiet || setState({ status: "ready", release: null, error: "" });
        if (!response.ok) {
          throw new Error(response.status === 403 || response.status === 429
            ? "GitHub is limiting requests right now. Try again later or download from GitHub directly."
            : "Couldn’t load the latest release from GitHub. Try again or use the GitHub link below.");
        }
        const release = await response.json();
        if (!release || typeof release.tag_name !== "string" || !Array.isArray(release.assets)) {
          throw new Error("GitHub returned an unexpected response. Download from GitHub directly or try again.");
        }
        if (!controller.signal.aborted) setState({ status: "ready", release, error: "" });
      } catch (error) {
        if (controller.signal.aborted || quiet) return;
        setState({ status: "error", release: null, error: error instanceof TypeError
          ? "Couldn’t reach GitHub. Check your connection or use the GitHub link below."
          : error.message });
      }
    }
    load();
    return () => controller.abort();
  }, [attempt, initial]);

  const { release } = state;
  const files = release ? installers(release.assets, githubRepositoryUrl) : [];

  return (
    <div className="mt-10">
      {release && (
        <article className="border-t border-line pt-8">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <h2 className="text-2xl">{release.tag_name}</h2>
            <a className="inline-flex min-h-11 items-center text-sm underline underline-offset-4" href={`${githubRepositoryUrl}/releases/tag/${encodeURIComponent(release.tag_name)}`}>Release notes</a>
          </div>
          {files.length === 0 ? <p className="mt-6 text-muted">No installers are available for this release yet. Check its release notes for other assets.</p> : (
            <div className="mt-6 grid gap-8 md:grid-cols-3">
              {["macOS", "Windows", "Linux"].map((platform) => {
                const available = files.filter((file) => file.platform === platform);
                return (
                  <section key={platform} aria-label={`${platform} downloads for ${release.tag_name}`}>
                    <h3 className="text-lg">{platform}</h3>
                    {available.length ? <ul className="mt-3 space-y-3">{available.map((file) => (
                      <li key={file.url}><a className="inline-flex min-h-11 max-w-full items-center rounded-md bg-white px-4 py-3 text-sm font-semibold text-background hover:bg-neutral-200 hover:text-background [overflow-wrap:anywhere]" href={file.url} title={file.name}>{file.label}</a></li>
                    ))}</ul> : <p className="mt-3 text-sm text-muted">No installer in this release.</p>}
                  </section>
                );
              })}
            </div>
          )}
        </article>
      )}
      <div role="status" aria-live="polite">
        {state.status === "loading" && <p className="text-muted">Loading the latest release…</p>}
        {state.status === "error" && <p className="text-muted">{state.error}</p>}
        {state.status === "ready" && !release && <p className="text-muted">No public releases yet. Downloads will appear here when a release is published.</p>}
      </div>
      {state.status === "error" && <button type="button" className={`${button} mt-4`} onClick={() => setAttempt((value) => value + 1)}>Try again</button>}
    </div>
  );
}
