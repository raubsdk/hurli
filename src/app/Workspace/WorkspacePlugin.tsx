import { Plugin, type Workbench } from "@artisansdk/workbench";
import { isTauri } from "@tauri-apps/api/core";
import { Menu } from "@tauri-apps/api/menu";
import { FolderOpen, Settings2 } from "lucide-react";
import { CommandPalette } from "../Workbench/CommandPalette";
import { RequestWorkspace } from "./Workspace";
import { Tree } from "../Collections/Components/Tree";
import { HeaderActions } from "../Collections/Components/HeaderActions";
import { Settings } from "../Preferences/Settings";
import { Appearance, type Theme } from "../Preferences/Appearance";
import { EditorSettings } from "../Preferences/EditorSettings";
import { Collections } from "../Collections/Collections";
import { Execution } from "../Execution/Execution";

const isMac = /Mac|iPhone|iPad/.test(navigator.platform);

/** Cmd (macOS) or Ctrl (elsewhere) + key, mapped to the command it runs. */
const shortcuts: Record<string, string> = { n: "request.new", o: "file.open", s: "file.save", w: "tab.close", f: "editor.find", enter: "request.send" };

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
    workbench.hotkey({
      id: "commands",
      label: "Show commands",
      keys: "$mod+k",
      run: () => workbench.openModal("commands"),
    });
    workbench.hotkey({
      id: "settings",
      label: "Open settings",
      keys: "$mod+,",
      run: () => {
        if (!workbench.activeModalId) workbench.activate("settings");
      },
    });
    const active = () => this.collections.state.get().document;
    workbench.command({ id: "request.new", label: "New request", keywords: ["untitled", "tab", "file"], run: () => { workbench.activate("requests"); this.collections.newRequest(); } });
    workbench.command({ id: "file.open", label: "Open folder…", keywords: ["collection", "directory"], run: () => void this.collections.openFolder().catch((error) => workbench.toast(error instanceof Error ? error.message : String(error), { variant: "negative" })) });
    workbench.command({ id: "file.save", label: "Save file", run: () => { const document = active(); if (document) void this.collections.save(document); } });
    workbench.command({ id: "tab.close", label: "Close tab", keywords: ["file"], run: () => { const document = active(); if (document) void this.collections.close(document); } });
    workbench.command({ id: "request.send", label: "Send request", keywords: ["run", "execute"], run: () => { const document = active(); if (document) void this.execution.send(document); } });
    workbench.command({
      id: "editor.find",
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
      label: "Show requests",
      keywords: ["collections", "workspace"],
      run: () => workbench.activate("requests"),
    });
    workbench.command({
      id: "settings",
      label: "Open settings",
      keywords: ["preferences", "appearance"],
      run: () => workbench.activate("settings"),
    });
    workbench.command({
      id: "editor.mode",
      label: "Switch between Visual and Raw editor",
      keywords: ["visual", "raw", "form", "source", "pretty"],
      run: () => this.editor.set({ mode: this.editor.state.get().mode === "visual" ? "raw" : "visual" }),
    });
    workbench.command({
      id: "editor.wrap",
      label: "Toggle line wrapping in requests",
      keywords: ["wrap", "editor", "lines"],
      run: () => this.editor.set({ wrap: !this.editor.state.get().wrap }),
    });
    for (const theme of ["system", "light", "dark"] satisfies Theme[]) {
      workbench.command({
        id: `appearance.${theme}`,
        label: theme === "system" ? "Use system appearance" : `Use ${theme} appearance`,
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
      if (command === "editor.find" && event.target instanceof Element && event.target.closest(".response-viewer, .visual-body")) return;
      event.preventDefault();
      event.stopPropagation();
      if (!event.repeat) workbench.runCommand(command);
    };
    window.addEventListener("keydown", onKey, true);
    if (isTauri() && isMac) void this.installMenu(workbench).catch((error) => console.error("Hurli menu unavailable:", error));
    return () => window.removeEventListener("keydown", onKey, true);
  }

  /**
   * Replaces Tauri's default macOS menu, whose File > Close Window owns Cmd+W. When the page handles a shortcut,
   * WebKit doesn't pass it on to the menu, so these accelerators fire only for clicks or unhandled keys.
   */
  protected async installMenu(workbench: Workbench): Promise<void> {
    const run = (command: string) => () => workbench.runCommand(command);
    const menu = await Menu.new({
      items: [
        { text: "Hurli", items: [{ item: { About: null } }, { item: "Separator" }, { item: "Services" }, { item: "Separator" }, { item: "Hide" }, { item: "HideOthers" }, { item: "ShowAll" }, { item: "Separator" }, { item: "Quit" }] },
        { text: "File", items: [
          { text: "New Request", accelerator: "Cmd+N", action: run("request.new") },
          { text: "Open Folder…", accelerator: "Cmd+O", action: run("file.open") },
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
        { text: "View", items: [{ text: "Commands…", accelerator: "Cmd+K", action: () => workbench.openModal("commands") }, { item: "Separator" }, { item: "Fullscreen" }] },
        { text: "Window", items: [{ item: "Minimize" }, { item: "Maximize" }, { item: "Separator" }, { item: "BringAllToFront" }] },
      ],
    });
    await menu.setAsAppMenu();
  }
}
