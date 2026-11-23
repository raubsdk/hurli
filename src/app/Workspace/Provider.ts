import { ServiceProvider, type ContainerContract } from "@artisansdk/architect";
import { Appearance } from "../Preferences/Appearance";
import { WorkspacePlugin } from "./WorkspacePlugin";

/**
 * Registers the plugin that adds Hurli's screens, sidebar and commands to the workbench.
 */
export class Provider extends ServiceProvider {
   register(container: ContainerContract): void {
    container.singleton(WorkspacePlugin, () => new WorkspacePlugin(container.get(Appearance)))
  }
}
