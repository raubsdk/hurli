# Hurli tokens

The implementation lives in `src/App.css`.

- Primitive colors: Tailwind's neutral ramp and white. No branded accent; selected controls and focus use contrasting neutral foregrounds, following the specification.
- Semantic tokens: background, surface, foreground, muted, border, and selected. `--search-match` / `--search-match-current` are the one functional tint (amber) for editor find results; the current match also gets a foreground ring so it never relies on color alone. System appearance resolves to explicit light/dark mode; an explicit user choice takes precedence.
- Component tokens: Workbench `--wb-*` variables map to those semantic tokens. Package skin remains responsible for shell mechanics.
- Typography: system sans, 14px interface text, 12px metadata, 24px empty-state heading; system monospace for filenames and keyboard hints.
- Spacing: Tailwind's 4px-based scale, 8–16px controls, 24px screen padding.
- Controls: 6px radius; dialogs 12px. Modern activity rail: 48px; Collections: 260px initially, minimum 200px, resizable but not collapsible.
- Motion: 120ms color feedback; no entrance choreography. Native dialogs provide focus containment and Escape behavior.
