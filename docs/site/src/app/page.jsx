import Header, { GitHubIcon } from "../components/Header";

const structuredData = {
  "@context": "https://schema.org",
  "@type": "SoftwareApplication",
  name: "Hurli",
  applicationCategory: "DeveloperApplication",
  operatingSystem: "macOS, Windows, Linux",
  description: "A local-first desktop HTTP client powered by Hurl. Edit requests visually or as text, inspect responses, and keep your work in ordinary .hurl files.",
  url: "https://hurli.dev/",
  downloadUrl: "https://hurli.dev/downloads/",
  image: "https://hurli.dev/assets/hurli.png",
  offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
};

export default function Home() {
return (
<>
    <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(structuredData) }} />
    <Header />
    <main id="main">
        <section
            className="mx-auto w-[calc(100%-40px)] min-[641px]:w-[calc(100%-56px)] min-[901px]:w-[min(1160px,calc(100%-96px))] grid items-center gap-0 pt-12 pb-10 min-[641px]:min-h-145 min-[641px]:grid-cols-[1.3fr_1fr] min-[641px]:pt-16 min-[641px]:pb-23 min-[901px]:min-h-160 min-[901px]:gap-8 min-[1500px]:min-h-180"
            aria-labelledby="headline">
            <div>
                <h1 className="text-[clamp(48px,11vw,68px)] leading-[1.04] font-[750] tracking-[-.05em] min-[641px]:text-[clamp(48px,7.4vw,68px)] min-[901px]:text-[clamp(52px,6.3vw,84px)] [&_span]:text-accent"
                    id="headline">Your requests.<br /><span>Your files.</span></h1>
                <p className="mt-7 max-w-110 text-[17px] text-muted min-[641px]:text-lg">A local-first HTTP client
                    powered by <a className="underline underline-offset-4" href="https://hurl.dev/">Hurl</a>.</p>
                <div className="mt-8.5 flex flex-wrap items-center gap-6"><a
                        className="inline-flex min-h-13 items-center justify-center rounded-[7px] px-6.5 py-3.5 text-base font-bold transition-colors duration-120 motion-reduce:transition-none bg-white text-background hover:bg-neutral-200 hover:text-background"
                        href="/downloads/">Download</a><a
                        className="inline-flex min-h-11 items-center text-sm underline underline-offset-[5px]"
                        href="#workflow">Meet your new client</a></div>
            </div>
            <div className="relative mx-auto mt-7 mb-4 w-[min(300px,85%)] -rotate-8 min-[641px]:m-0 min-[641px]:-mr-2.5 min-[641px]:w-auto min-[901px]:mr-0 [&_img]:w-full"
                aria-hidden="true"><img src="/assets/hurli.png" width="1024" height="1024" alt=""
                    fetchPriority="high" /></div>
        </section>
        <div className="border-y border-line">
            <dl className="mx-auto w-[calc(100%-40px)] min-[641px]:w-[calc(100%-56px)] min-[901px]:w-[min(1160px,calc(100%-96px))] grid gap-6 py-8 text-sm text-muted min-[641px]:grid-cols-2 min-[641px]:gap-12 [&_dt]:mb-2 [&_dt]:font-semibold [&_dt]:text-foreground [&_dd]:leading-relaxed">
                <div><dt>No account needed</dt><dd>Open the app and get to work. No sign-up or workspace to join.</dd></div>
                <div><dt>Powered by <a className="underline underline-offset-4" href="https://hurl.dev/">Hurl</a></dt><dd>Chain requests, capture variables, and test a whole session in one file.</dd></div>
            </dl>
        </div>
        <section
            className="mx-auto w-[calc(100%-40px)] min-[641px]:w-[calc(100%-56px)] min-[901px]:w-[min(1160px,calc(100%-96px))] grid gap-10 py-16 min-[641px]:grid-cols-[1.1fr_1fr] min-[641px]:pt-28 min-[641px]:pb-30 min-[901px]:gap-25"
            id="workflow" aria-labelledby="workflow-heading">
            <div className="min-[641px]:sticky min-[641px]:top-12 min-[641px]:self-start">
                <p className="mb-6 font-mono text-sm text-muted"><span className="mr-2 text-accent" aria-hidden="true">//</span> Why Hurli?</p>
                <h2 id="workflow-heading">Keep your requests<br />with your code.</h2>
            </div>
            <div
                className="[&_article]:border-t [&_article]:border-line [&_article]:py-7 [&_article:first-child]:border-0 [&_article:first-child]:pt-0 [&_article:last-child]:pb-0 [&_p]:mt-3 [&_p]:text-base [&_p]:text-muted">
                <article>
                    <h3>Review requests like code.</h3>
                    <p>Store requests alongside the API they exercise. See what changed in a Git diff and share updates
                        through a pull request, without exporting a collection.</p>
                </article>
                <article>
                    <h3>Get a visual editor. Keep the source.</h3>
                    <p>Compose requests with forms and inspect responses in the app. Switch to raw Hurl whenever you
                        need it. Both views work on the same document, so there’s no second format to maintain or syntax to remember.</p>
                </article>
                <article>
                    <h3>Take a requests into CI.</h3>
                    <p>Run the same Hurl file from your desktop, terminal, or CI pipeline. Keep its assertions and
                        request chains together instead of rewriting them in a separate test tool.</p>
                </article>
            </div>
        </section>
        <section className="border-y border-line bg-surface" aria-labelledby="source-heading">
            <div
                className="mx-auto w-[calc(100%-40px)] min-[641px]:w-[calc(100%-56px)] min-[901px]:w-[min(1160px,calc(100%-96px))] grid items-center gap-10 py-16 min-[641px]:grid-cols-[1.15fr_1fr] min-[641px]:py-22 min-[901px]:gap-20">
                <figure
                    className="min-w-0 overflow-hidden rounded-[10px] border border-[#44424c] bg-background shadow-[0_24px_48px_#0002,0_4px_12px_#0002]">
                    <figcaption
                        className="flex flex-wrap justify-between gap-x-5 gap-y-2 border-b border-line px-6 py-4.5 text-[13px] text-muted [&>span:first-child]:font-mono [&>span:first-child]:text-foreground">
                        <span><span className="mr-2 text-accent" aria-hidden="true">//</span> login.hurl</span></figcaption>
                    <pre
                        className="overflow-x-auto px-6 py-7.5 whitespace-pre-wrap wrap-anywhere"><code className="font-mono text-sm leading-[1.9]"><span className="text-muted">{"# Log in; keep the session cookie."}</span>{"\n"}<span className="text-[#ff80c1]">POST</span>{" {{base_url}}/login\n"}<span className="text-[#b9a2f5]">[Form]</span>{"\nusername: {{username}}\npassword: {{password}}\n"}<span className="text-[#ff80c1]">HTTP</span>{" 200\n"}<span className="text-[#b9a2f5]">[Captures]</span>{'\nuser_id: jsonpath "$.user.id"\n\n'}<span className="text-muted">{"# Reuse the ID and the session."}</span>{"\n"}<span className="text-[#ff80c1]">GET</span>{" {{base_url}}/users/{{user_id}}\n"}<span className="text-[#ff80c1]">HTTP</span>{" 200\n"}<span className="text-[#b9a2f5]">[Asserts]</span>{'\njsonpath "$.id" == {{user_id}}'}</code></pre>
                    <div className="border-t border-line px-6 py-4 text-[13px] text-muted">Two requests. One file. A shared session.</div>
                </figure>
                <div className="max-sm:row-start-1 [&_p]:mt-6 [&_p]:text-muted">
                    <h2 id="source-heading">A whole flow.<br />One Hurl file.</h2>
                    <p>Chain requests in order, with a shared cookie session during the run. Log in once, then
                        let Hurl carry matching session cookies into the requests that follow.</p>
                    <p>Capture tokens, IDs, or other values from response bodies and headers. Reuse them as variables
                        in the next request, and add assertions to check each step.</p>
                    <a className="mt-6 inline-flex min-h-11 items-center text-sm underline underline-offset-[5px]"
                        href="https://hurl.dev/docs/capturing-response.html">Learn about Hurl captures</a>
                </div>
            </div>
        </section>
        <section
            className="mx-auto w-[calc(100%-40px)] min-[641px]:w-[calc(100%-56px)] min-[901px]:w-[min(1160px,calc(100%-96px))] py-18 text-center min-[641px]:pt-28 min-[641px]:pb-26 [&>img]:mx-auto [&>img]:mb-6.5 [&>h2]:text-[clamp(52px,6vw,76px)] [&>h2]:leading-[1.02] [&>h2]:tracking-[-.045em] [&>h2_span]:text-accent [&>p]:mt-6 [&>p]:text-muted [&>a]:mt-7"
            id="download" aria-labelledby="download-heading">
            <img src="/assets/hurli.png" width="80" height="80" alt="" loading="lazy" />
            <h2 id="download-heading">Make yourself<br /><span>at 127.0.0.1</span></h2>
            <p>Get Hurli for desktop.<br />Choose an installer for your platform on our downloads page.</p>
            <a className="inline-flex min-h-13 items-center justify-center rounded-[7px] px-6.5 py-3.5 text-base font-bold transition-colors duration-120 motion-reduce:transition-none bg-white text-background hover:bg-neutral-200 hover:text-background"
                href="/downloads/">Downloads</a>
            <p className="text-[13px] mt-4.5!">Built for macOS, Windows &amp; Linux</p>
        </section>
    </main>
    <footer
        className="mx-auto w-[calc(100%-40px)] min-[641px]:w-[calc(100%-56px)] min-[901px]:w-[min(1160px,calc(100%-96px))] flex flex-wrap items-center justify-between gap-x-8 gap-y-2 border-t border-line py-8">
        <a className="brand inline-flex items-center text-[30px] font-[750] tracking-[-1.5px] [&_img]:mr-1.5 [&_img]:w-9 min-[641px]:[&_img]:mr-2.5 min-[641px]:[&_img]:w-11"
            href="/">hurli<span className="text-accent">.</span></a>
        <div className="flex items-center gap-5">
            <a className="group inline-flex min-h-11 flex-wrap items-center justify-end gap-x-1 text-sm text-muted hover:text-foreground"
                href="https://www.raubstudios.com/">Crafted by <span className="text-foreground underline decoration-line underline-offset-4 group-hover:decoration-foreground">Raub Studios</span></a>
            <a className="inline-flex min-h-11 min-w-11 items-center justify-center text-muted hover:text-foreground" href="https://github.com/raubsdk/hurli" aria-label="Hurli on GitHub"><GitHubIcon /></a>
        </div>
    </footer>
</>
);
}
