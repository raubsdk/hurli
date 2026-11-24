import { ServiceProvider, type ContainerContract } from "@artisansdk/architect";
import { Collections } from "../Collections/Collections";
import { Environments } from "./Environments";

/**
 * Registers the open collection's environments and the one runs use. Needs Collections; Execution reads it.
 */
export class Provider extends ServiceProvider {
  register(container: ContainerContract): void {
    container.singleton(Environments, () => new Environments(container.get(Collections)))
  }

  boot(container: ContainerContract): void {
    container.get(Environments).start()
  }

  destroy(container: ContainerContract): void {
    if (container.bound(Environments)) container.get(Environments).stop()
  }
}
