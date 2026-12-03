import { Plugin, type Workbench } from "@artisansdk/workbench";
import { isTauri } from "@tauri-apps/api/core";
import { Menu } from "@tauri-apps/api/menu";
import { Code2, Download, FilePlus2, FileSearch, FlaskConical, FolderOpen, Monitor, Moon, Play, Save, Scale, Search, Settings2, Sun, TextWrap, X } from "lucide-react";
import { CommandPalette } from "../Workbench/CommandPalette";
import { FilePicker } from "../Workbench/FilePicker";
import { timings } from "../Workbench/timing";
import { OpenSourceLicenses } from "../Compliance/OpenSourceLicenses";
import { KeychainSecrets } from "../Environments/KeychainSecrets";
import { RequestWorkspace } from "./Workspace";
import { Tree } from "../Collections/Components/Tree";
import { HeaderActions } from "../Collections/Components/HeaderActions";
import { Settings } from "../Preferences/Settings";
import { Appearance, type Theme } from "../Preferences/Appearance";
import { EditorSettings } from "../Preferences/EditorSettings";
import { Collections } from "../Collections/Collections";
import { Execution } from "../Execution/Execution";
import { checkForUpdates } from "./updates";

const isMac = /Mac|iPhone|iPad/.test(navigator.platform);

/** Cmd (macOS) or Ctrl (elsewhere) + key, mapped to the command it runs. */
// The one owner of each Cmd/Ctrl shortcut: caught before CodeMirror or the webview (see boot), so they work in every
// field, the raw editor included. Workbench's own hotkeys skip editable targets, so none are registered there.
const shortcuts: Record<string, string> = { n: "request.new", o: "file.open", p: "file.quickOpen", s: "file.save", w: "tab.close", f: "editor.find", enter: "request.send", k: "commands", ",": "settings" };

export class WorkspacePlugin extends Plugin {
  public readonly id = "hurli.workspace";
  public readonly required = true;

  public constructor(protected readonly appearance: Appearance, protected readonly collections: Collections, protected readonly execution: Execution, protected readonly editor: EditorSettings) {
    super();
  }

  public register(workbench: Workbench): void {
    workbench.screen({ id: "requests", component: RequestWorkspace });
    workbench.screen({ id: "settings", component: Settings });
    workbench.tool({
      id: "collections",
      label: "Collections",
      icon: <FolderOpen size={18} aria-hidden="true" />,
      sidebar: "primary",
      component: Tree,
      actions: <HeaderActions />,
    });
    workbench.activity({
      id: "requests",
      label: "Collections",
      icon: <FolderOpen size={20} aria-hidden="true" />,
      activates: { screen: "requests", tool: "collections" },
    });
    workbench.activity({
      id: "settings",
      label: "Settings",
      icon: <Settings2 size={20} aria-hidden="true" />,
      placement: "bottom",
      activates: { screen: "settings" },
    });
    workbench.modal({ id: "commands", label: "Commands", component: CommandPalette });
    workbench.modal({ id: "files", label: "Open file by name", component: FilePicker });
    workbench.modal({ id: "licenses", label: "Open source licenses", component: OpenSourceLicenses });
    workbench.modal({ id: "keychain", label: "Keychain secrets", component: KeychainSecrets });
    workbench.command({ id: "licenses", label: "Open source licenses", icon: <Scale size={16} />, keywords: ["compliance", "legal", "notices", "third-party", "credits"], run: () => workbench.openModal("licenses") });
    workbench.command({ id: "commands", label: "Show commands", run: () => workbench.openModal("commands") });
    workbench.command({ id: "updates.check", icon: <Download size={16} />, label: "Check for updates", keywords: ["update", "upgrade", "version", "new"], run: () => void checkForUpdates(workbench, this.collections, false) });
    // A measuring aid for the S6.4 budgets, for development builds only.
    if (import.meta.env.DEV) workbench.command({
      id: "timings",
      icon: <FlaskConical size={16} />,
      label: "Show timings",
      keywords: ["performance", "speed", "measure"],
      run: () => workbench.toast(timings.size ? [...timings].map(([label, ms]) => `${label}: ${Math.round(ms)} ms`).join(" · ") : "No timings yet. Open a file, switch Raw and Visual, or run a request first.", { duration: 10000 }),
    });
    workbench.command({ id: "file.quickOpen", icon: <FileSearch size={16} />, label: "Open file by name…", keywords: ["go to", "find file", "search", "quick open"], run: () => workbench.openModal("files") });
    const active = () => this.collections.state.get().document;
    workbench.command({ id: "request.new", icon: <FilePlus2 size={16} />, label: "New request", keywords: ["untitled", "tab", "file"], run: () => { workbench.activate("requests"); this.collections.newRequest(); } });
    workbench.command({ id: "file.open", icon: <FolderOpen size={16} />, label: "Open folder…", keywords: ["collection", "directory"], run: () => void this.collections.openFolder().catch((error) => workbench.toast(error instanceof Error ? error.message : String(error), { variant: "negative" })) });
    workbench.command({ id: "file.save", icon: <Save size={16} />, label: "Save file", run: () => { const document = active(); if (document) void this.collections.save(document); } });
    workbench.command({ id: "tab.close", icon: <X size={16} />, label: "Close tab", keywords: ["file"], run: () => { const document = active(); if (document) void this.collections.close(document); } });
    workbench.command({ id: "request.send", icon: <Play size={16} />, label: "Send request", keywords: ["run", "execute"], run: () => { const document = active(); if (document) void this.execution.send(document); } });
    workbench.command({
      id: "editor.find",
      icon: <Search size={16} />,
      label: "Find in file",
      keywords: ["search"],
      run: () => {
        const document = active();
        if (document && document.kind === "hurl" && this.editor.state.get().mode === "visual") this.editor.set({ mode: "raw" }); // Find searches the source
        if (!document || document.find()) return;
        // The editor mounts when the requests screen renders.
        workbench.activate("requests");
        requestAnimationFrame(() => document.find());
      },
    });
    workbench.command({
      id: "requests",
      icon: <FolderOpen size={16} />,
      label: "Show requests",
      keywords: ["collections", "workspace"],
      run: () => workbench.activate("requests"),
    });
    workbench.command({
      id: "settings",
      icon: <Settings2 size={16} />,
      label: "Open settings",
      keywords: ["preferences", "appearance"],
      run: () => workbench.activate("settings"),
    });
    workbench.command({
      id: "editor.mode",
      icon: <Code2 size={16} />,
      label: "Switch between Visual and Raw editor",
      keywords: ["visual", "raw", "form", "source", "pretty"],
      run: () => this.editor.set({ mode: this.editor.state.get().mode === "visual" ? "raw" : "visual" }),
    });
    workbench.command({
      id: "editor.wrap",
      icon: <TextWrap size={16} />,
      label: "Toggle line wrapping in requests",
      keywords: ["wrap", "editor", "lines"],
      run: () => this.editor.set({ wrap: !this.editor.state.get().wrap }),
    });
    for (const theme of ["system", "light", "dark"] satisfies Theme[]) {
      workbench.command({
        id: `appearance.${theme}`,
        label: theme === "system" ? "Use system appearance" : `Use ${theme} appearance`,
        icon: theme === "system" ? <Monitor size={16} /> : theme === "light" ? <Sun size={16} /> : <Moon size={16} />,
        keywords: ["theme", "color"],
        run: () => this.appearance.setTheme(theme),
      });
    }
  }

  public boot(workbench: Workbench): () => void {
    workbench.activate("requests");
    // Workbench hotkeys skip contenteditable targets, which would miss CodeMirror; capture before the editor or webview does.
    const onKey = (event: KeyboardEvent) => {
      if (!(isMac ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey) || event.altKey || event.shiftKey || event.isComposing) return;
      const command = shortcuts[event.key.toLowerCase()];
      if (!command || workbench.activeModalId) return;
      // Find inside the response viewer or a Visual body searches just that, through CodeMirror's own keymap.
      if (command === "editor.find" && event.target instanceof Element && event.target.closest(".response-viewer, .hex-view, .hex-find, .visual-body")) return;
      event.preventDefault();
      event.stopPropagation();
      if (!event.repeat) workbench.runCommand(command);
    };
    window.addEventListener("keydown", onKey, true);
    if (isTauri() && isMac) void this.installMenu(workbench).catch((error) => console.error("Hurli menu unavailable:", error));
    // Released builds look for an update shortly after starting, unless Settings › Updates says not to.
    const updates = isTauri() && !import.meta.env.DEV && this.editor.state.get().checkUpdates
      ? setTimeout(() => void checkForUpdates(workbench, this.collections, true), 5000) : undefined;
    return () => {
      clearTimeout(updates);
      window.removeEventListener("keydown", onKey, true);
    };
  }

  /**
   * Replaces Tauri's default macOS menu, whose File > Close Window owns Cmd+W. When the page handles a shortcut,
   * WebKit doesn't pass it on to the menu, so these accelerators fire only for clicks or unhandled keys.
   */
  protected async installMenu(workbench: Workbench): Promise<void> {
    const run = (command: string) => () => workbench.runCommand(command);
    const menu = await Menu.new({
      items: [
        { text: "Hurli", items: [{ item: { About: null } }, { text: "Check for Updates…", action: run("updates.check") }, { item: "Separator" }, { item: "Services" }, { item: "Separator" }, { item: "Hide" }, { item: "HideOthers" }, { item: "ShowAll" }, { item: "Separator" }, { item: "Quit" }] },
        { text: "File", items: [
          { text: "New Request", accelerator: "Cmd+N", action: run("request.new") },
          { text: "Open Folder…", accelerator: "Cmd+O", action: run("file.open") },
          { text: "Open File by Name…", accelerator: "Cmd+P", action: run("file.quickOpen") },
          { text: "Save", accelerator: "Cmd+S", action: run("file.save") },
          { item: "Separator" },
          { text: "Close Tab", accelerator: "Cmd+W", action: run("tab.close") },
        ] },
        { text: "Edit", items: [
          { item: "Undo" }, { item: "Redo" }, { item: "Separator" }, { item: "Cut" }, { item: "Copy" }, { item: "Paste" }, { item: "SelectAll" },
          { item: "Separator" },
          { text: "Find…", accelerator: "Cmd+F", action: run("editor.find") },
        ] },
        { text: "Request", items: [{ text: "Send", accelerator: "Cmd+Enter", action: run("request.send") }] },
        { text: "View", items: [{ text: "Commands…", accelerator: "Cmd+K", action: run("commands") }, { text: "Settings…", accelerator: "Cmd+,", action: run("settings") }, { item: "Separator" }, { item: "Fullscreen" }] },
        { text: "Window", items: [{ item: "Minimize" }, { item: "Maximize" }, { item: "Separator" }, { item: "BringAllToFront" }, { item: "Separator" }, { text: "Compliance", action: run("licenses") }] },
      ],
    });
    await menu.setAsAppMenu();
  }
}
