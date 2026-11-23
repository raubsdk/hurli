import { ServiceProvider, type ContainerContract } from "@artisansdk/architect";
import { Appearance } from "./Appearance";

/**
 * Registers the user's preferences. Appearance starts here so the saved theme applies before the workbench renders.
 */
export class Provider extends ServiceProvider {
   register(container: ContainerContract): void {
    container.singleton(Appearance, () => new Appearance())
  }

   boot(container: ContainerContract): void {
    container.get(Appearance).start()
  }

   destroy(container: ContainerContract): void {
    if (container.bound(Appearance)) container.get(Appearance).stop()
  }
}
