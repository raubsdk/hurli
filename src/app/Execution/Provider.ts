import { ServiceProvider, type ContainerContract } from "@artisansdk/architect";
import { Collections } from "../Collections/Collections";
import { Environments } from "../Environments/Environments";
import { EditorSettings } from "../Preferences/EditorSettings";
import type { DocumentController } from "../Editor/DocumentController";
import { Execution } from "./Execution";

/**
 * Registers the Hurl runner and the latest result for each file. Results, and the response bodies Rust keeps
 * for them, last only while their file is open in a tab.
 */
export class Provider extends ServiceProvider {
  protected unsubscribe: (() => void) | null = null;

  public register(container: ContainerContract): void {
    container.singleton(Execution, () => new Execution(() => container.get(Environments).current(), () => container.get(EditorSettings).state.get().history));
  }

  public boot(container: ContainerContract): void {
    const execution = container.get(Execution);
    // Results are keyed by path; a document whose path changed (rename, move, first save) carries its result along.
    let paths = new Map<DocumentController, string>();
    this.unsubscribe = container.get(Collections).state.subscribe(({ tabs }) => {
      for (const tab of tabs) {
        const before = paths.get(tab);
        if (before !== undefined && before !== tab.path) execution.move(before, tab.path);
      }
      paths = new Map(tabs.map((tab) => [tab, tab.path]));
      execution.keepOnly(tabs.map((tab) => tab.path));
    });
  }

  public destroy(container: ContainerContract): void {
    this.unsubscribe?.();
    this.unsubscribe = null;
    if (container.bound(Execution)) container.get(Execution).stop();
  }
}
