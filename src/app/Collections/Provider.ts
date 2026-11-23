import { ServiceProvider, type ContainerContract } from "@artisansdk/architect";
import { HurlParser } from "../Editor/HurlParser";
import { Collections } from "./Collections";

/**
 * Registers the open collection folder, its file tree and its open documents.
 */
export class Provider extends ServiceProvider {
  register(container: ContainerContract): void {
    container.singleton(Collections, () => new Collections(container.get(HurlParser)))
  }

  boot(container: ContainerContract): void {
    container.get(Collections).start()
  }

  destroy(container: ContainerContract): void {
    if (container.bound(Collections)) container.get(Collections).stop()
  }
}
