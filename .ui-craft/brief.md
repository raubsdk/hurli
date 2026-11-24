# Hurli design brief

Hurli is a local-first desktop HTTP client for developers. `.hurl` files remain authoritative; the UI helps users navigate, edit, and inspect them without creating another request format.

Use Architect 0.7.4 for application services and the local Workbench package for the shell. React 19, Tailwind 4, system fonts, neutral light/dark surfaces, subtle separators, and compact controls follow the project specification. Use Lucide icons consistently. Motion is limited to brief interaction feedback; respect reduced motion.

The shell uses a sparse toolbar, modern activity rail, persistent Collections sidebar, and a main workspace. Settings replaces the main workspace, not the sidebar. The signature detail is the keyboard-accessible command palette. No decorative dashboard metrics, placeholder requests, or simulated responses.

## Learned constraints

- 2026-11-23: No empty request screen. The workspace always shows a request: an unsaved "Untitled" one when nothing else is open. New requests come from the + button right after the last tab, File › New Request, or Cmd/Ctrl+N. Reason: the user wants to start typing a request immediately.

- 2026-11-23: No app header bar. The native title bar already names the app; the command palette is reached with Cmd/Ctrl+K, View › Commands… on macOS, and a Commands button at the right end of the tab strip, which always shows on the requests screen. Reason: the user found the header unneeded but wanted a visible way in.

- 2026-11-23: Toggle icon buttons show their state visually, not only through `aria-pressed`: on is a `--selected` filled square in the foreground color, off is muted until hovered. Reason: the user couldn't tell whether Wrap lines was on.

- 2026-11-23: Toasts are Hurli's own component: a compact row (36px minimum) that hugs its text, with the context menu's ring and shadow, Lucide icons, and 28px icon buttons. Don't reuse `.wb-icon-button` outside the activity rail; Hurli sizes it to 44px. Reason: Workbench's default toast was too tall and didn't match the UI.

- 2026-11-23: Compact text fields inside panels (such as editor find/replace) show focus by darkening their own 1px border to the foreground color, not with the global 2px outline. Reason: the user found the outline ring too heavy around small inputs.

- 2026-11-23: With a collection open, put Open folder in the Collections header and New file beside the collection name. Show the collection path only as the name's tooltip. Keep the full-width Open folder button for the empty state.

- 2026-11-23: Use the shadcn AI Elements React Aria file-tree pattern (Disclosure folders and Button files), not the Base UI version. Keep rows left aligned with 8px padding, nested indentation, and a persistent open/closed chevron for every folder. This replaces the original React Aria Tree composition; Workbench still owns the shell.

- 2026-11-20: The Collections empty state offers an Open folder button instead of explanatory text about `.hurl` folders. Reason: the user wants an immediate action there.
- 2026-11-20: Activity-rail button backgrounds are 36px squares centered in the 48px rail, with an expanded 44px hit area. Reason: the user wants visible space between the gray backgrounds and both rail edges.
- 2026-11-20: Keep appearance choices compact: 4px vertical padding and a 32px minimum height. Reason: the user found the original 44px controls too vertically padded.
- 2026-11-20: No left-edge border or inset stripe on the active activity-rail button. Keep the background and foreground selection treatment. Reason: the user dislikes the added left-side marker.
- 2026-11-20: The user requires Workbench's **modern** shell with the activity rail. The primary sidebar must **always and only** contain the filesystem tree, named **Collections**. Keep it visible and resizable; never replace it with settings or other tools. Do not switch to the mobile/bottom-navigation shell on narrow windows.

## Current slice

Application bootstrap, native Collections folder selection and lazy file tree, CodeMirror source editing, guarded method control, Send/Cancel, and a compact response pane. Keep Collections permanent while settings replaces the main workspace. Response bodies remain text; preserve duplicate headers and show explicit empty/error states. Source changes and response previews are distinct, and running never implicitly saves an editor buffer. Cmd+S / Ctrl+S and an explicit Save button save the current file; save errors retain edits. Open files appear as tabs with unsaved dots. Editor find uses CodeMirror's own panel, restyled with these tokens and placed at the top.

## Acceptance

Modern rail remains present; Collections remains the only primary tool across screen changes. Settings and commands work with a keyboard. Focus indicators, dialog focus containment, light/dark tokens, and reduced motion are implemented. Runtime checks remain pending explicit user instruction.
