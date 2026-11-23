import { ServiceProvider, type ContainerContract } from "@artisansdk/architect";
import { Execution } from "./Execution";

/**
 * Registers the Hurl runner and the latest result for each file.
 */
export class Provider extends ServiceProvider {
   register(container: ContainerContract): void {
    container.singleton(Execution, () => new Execution())
  }

   destroy(container: ContainerContract): void {
    if (container.bound(Execution)) container.get(Execution).stop()
  }
}
