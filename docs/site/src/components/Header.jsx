export function GitHubIcon() {
    return (<svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" focusable="false"><path d="M12 .297C5.37.297 0 5.67 0 12.297c0 5.303 3.438 9.8 8.205 11.385.6.113.82-.258.82-.577 0-.285-.01-1.04-.015-2.04-3.338.724-4.043-1.61-4.043-1.61-.546-1.387-1.333-1.756-1.333-1.756-1.09-.745.083-.729.083-.729 1.205.084 1.838 1.237 1.838 1.237 1.07 1.835 2.807 1.305 3.492.998.108-.776.418-1.305.762-1.605-2.665-.3-5.467-1.332-5.467-5.93 0-1.31.467-2.38 1.236-3.22-.124-.303-.536-1.524.117-3.176 0 0 1.008-.322 3.301 1.23a11.52 11.52 0 0 1 3.003-.404c1.02.005 2.047.138 3.006.404 2.291-1.552 3.297-1.23 3.297-1.23.655 1.652.243 2.873.12 3.176.77.84 1.235 1.91 1.235 3.22 0 4.61-2.807 5.625-5.479 5.922.43.372.823 1.102.823 2.222 0 1.606-.015 2.898-.015 3.293 0 .322.216.694.825.576C20.565 22.092 24 17.592 24 12.297c0-6.627-5.373-12-12-12" /></svg>);
}

export default function Header() {
    return (
    <header
        className="mx-auto w-[calc(100%-40px)] min-[641px]:w-[calc(100%-56px)] min-[901px]:w-[min(1160px,calc(100%-96px))] flex min-h-22 items-center justify-between gap-3 min-[641px]:min-h-27 min-[641px]:gap-6 [&_.brand]:max-sm:text-[26px]">
        <a className="brand inline-flex items-center hover:text-inherit text-[30px] font-[750] tracking-[-1.5px] [&_img]:mr-1.5 [&_img]:w-9 min-[641px]:[&_img]:mr-2.5 min-[641px]:[&_img]:w-11"
            href="/" aria-label="Hurli home"><img src="/assets/hurli.png" width="44" height="44" alt="" />hurli<span
                className="text-accent">.</span></a>
        <nav className="flex items-center gap-4 text-sm font-[550] min-[641px]:gap-8 [&_a]:inline-flex [&_a]:min-h-11 [&_a]:items-center max-sm:[&_a:first-child]:hidden"
            aria-label="Main navigation">
            <a href="/#workflow">Why Hurli</a>
            <a href="/docs/">Docs</a>
            <a className="min-w-11 justify-center" href="https://github.com/raubsdk/hurli" aria-label="Hurli on GitHub"><GitHubIcon /></a>
            <a className="rounded-md border border-[#63606c] px-3 hover:border-accent min-[641px]:px-4.75"
                href="/downloads/">Downloads</a>
        </nav>
    </header>
    );
}
