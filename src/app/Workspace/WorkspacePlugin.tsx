import { Plugin, type Workbench } from "@artisansdk/workbench";
import { FolderOpen, Settings2 } from "lucide-react";
import { CommandPalette } from "../Workbench/CommandPalette";
import { RequestWorkspace } from "./Workspace";
import { Tree } from "../Collections/Components/Tree";
import { HeaderActions } from "../Collections/Components/HeaderActions";
import { Settings } from "../Preferences/Settings";
import { Appearance, type Theme } from "../Preferences/Appearance";

export class WorkspacePlugin extends Plugin {
  public readonly id = "hurli.workspace";
   readonly required = true;

  public constructor(protected readonly appearance: Appearance) {
    super();
  }

   register(workbench: Workbench): void {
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
    for (const theme of ["system", "light", "dark"] satisfies Theme[]) {
      workbench.command({
        id: `appearance.${theme}`,
        label: theme === "system" ? "Use system appearance" : `Use ${theme} appearance`,
        keywords: ["theme", "color"],
        run: () => this.appearance.setTheme(theme),
      });
    }
  }

   boot(workbench: Workbench): void {
    workbench.activate("requests");
  }
}
