import { ServiceProvider, type ContainerContract } from "@artisansdk/architect";
import { HurlParser } from "./HurlParser";

/** 
 * Registers the editor's shared services. Documents are per-file and created by Collections, not the container.
 */
export class Provider extends ServiceProvider {
   register(container: ContainerContract): void {
    container.singleton(HurlParser, () => new HurlParser())
  }

   boot(container: ContainerContract): void {
    container.get(HurlParser).preload()
  }

   destroy(container: ContainerContract): void {
    if (container.bound(HurlParser)) container.get(HurlParser).stop()
  }
}
