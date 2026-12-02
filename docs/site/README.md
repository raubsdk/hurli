# Hurli website

Landing page for **hurli.dev**. Next.js App Router with React and Tailwind CSS v4. The site exports static files for GitHub Pages. It is its own Bun project inside the app repo; the app's `package.json` doesn't include it.

## Local development

Use Node.js 22 or newer and Bun. From the repo root, run `task site:dev` and open http://localhost:3000 (or `bun install && bun run dev` inside `docs/`).

Run `bun run build` to generate the static site in `out/`. GitHub Pages serves that directory; no Next.js server is needed. The site targets the root of `hurli.dev`, not a GitHub repository subpath.

See [Next.js static exports](https://nextjs.org/docs/app/guides/static-exports) and [Tailwind with Next.js](https://tailwindcss.com/docs/installation/framework-guides/nextjs).

## Publish

1. `.github/workflows/pages.yml` at the repo root builds this directory on pushes to `main` that touch `docs/`.
2. In **Settings → Pages**, select **GitHub Actions** as the source. Run the **Publish website** workflow if the initial push happened before Pages was enabled.
3. Set **hurli.dev** as the custom domain in Pages settings. A CNAME file does not configure domains for an Actions deployment.
4. At the domain's DNS provider, point the apex (`@`) A records to:

   ```text
   185.199.108.153
   185.199.109.153
   185.199.110.153
   185.199.111.153
   ```

5. Enable **Enforce HTTPS** in Pages settings once the certificate is available.

References: [GitHub Pages workflows](https://docs.github.com/en/pages/getting-started-with-github-pages/using-custom-workflows-with-github-pages) and [custom domains](https://docs.github.com/en/pages/configuring-a-custom-domain-for-your-github-pages-site/managing-a-custom-domain-for-your-github-pages-site).

## Downloads

Download buttons open `/downloads/`, which loads releases and installer assets from the repository in `NEXT_PUBLIC_RELEASE_REPOSITORY`. The GitHub Pages workflow injects `raubsdk/hurli` at build time. For local development, copy `.env.example` to `.env.local` and change the `owner/repository` value if needed. Publish an app release with installers to make them available. Prereleases are labeled; installer filenames and versions are not hardcoded.

The app's existing release workflow produces drafts. Those must be published before visitors can download them. Platform availability is determined by the actual release assets.

## Editing

- `src/app/page.jsx`: page content and Tailwind utility classes.
- `src/app/layout.jsx`: document layout and metadata.
- `src/app/globals.css`: Tailwind theme and shared base styles.
- `public/assets/hurli.png`: existing Hurli app icon.
- `next.config.mjs`: static export configuration.
- `postcss.config.mjs`: Tailwind integration.
- `../.github/workflows/pages.yml`: builds Next.js and publishes `docs/out/`.

No build, browser, or automated verification was run, as requested. Repository creation, deployment, and DNS configuration have not been performed.

## Automatic downloads

`/downloads/` shows the latest published release, fetched at build time so the page arrives with its buttons. The Website workflow rebuilds on every published release; if the build-time fetch fails, the page fetches the release in the browser instead. Drafts and prereleases are excluded. Asset filenames remain visible to distinguish architecture and package format. The page groups `.dmg` as macOS, `.exe`/`.msi` as Windows, and `.AppImage`/`.deb`/`.rpm` as Linux; signatures, update archives, and source archives are omitted.

GitHub API availability and unauthenticated rate limits apply. Loading failures offer retry and a direct GitHub releases link. No token is shipped to the browser.

Installer classification tests are in `src/app/downloads/installers.test.js` (run with `node --test src/app/downloads/installers.test.js` when verification is authorized). They have not been run.
