import { ServiceProvider, type ContainerContract } from "@artisansdk/architect";
import { Workbench } from "@artisansdk/workbench";
import { WorkspacePlugin } from "../Workspace/WorkspacePlugin";

/**
 * Registers the workbench shell and boots it with Hurli's plugin. Components that replace the shell's own slots live in this namespace.
 */
export class Provider extends ServiceProvider {
   register(container: ContainerContract): void {
    container.singleton(Workbench, () => new Workbench());
  }

   boot(container: ContainerContract): void {
    container.get(Workbench).use(container.get(WorkspacePlugin)).boot();
  }

   destroy(container: ContainerContract): void {
    if (container.bound(Workbench)) container.get(Workbench).stop();
  }
}
