import { expect, test } from "bun:test";
import { Collections } from "../src/app/Collections/Collections";
import type { DocumentController } from "../src/app/Editor/DocumentController";

const tab = (name: string) => ({ name }) as DocumentController;

function collection(tabs: DocumentController[], keepOpen?: DocumentController) {
  const closed: DocumentController[] = [];
  let active = tabs[0];
  const state = { tabs };
  const collections = {
    state: { get: () => state },
    activate: (document: DocumentController) => { active = document; },
    close: async (document: DocumentController) => {
      if (document === keepOpen) return false;
      closed.push(document);
      state.tabs = state.tabs.filter((candidate) => candidate !== document);
      if (!state.tabs.length) state.tabs.push(tab("Untitled"));
      return true;
    },
  } as unknown as Collections;
  return { closed, state, active: () => active, closeTabs: (except?: DocumentController) => Collections.prototype.closeTabs.call(collections, except) };
}

test("Close All closes the original tabs and leaves the replacement empty tab", async () => {
  const tabs = [tab("one"), tab("two")];
  const model = collection(tabs);
  expect(await model.closeTabs()).toBe(true);
  expect(model.closed).toEqual(tabs);
  expect(model.state.tabs.map((document) => document.name)).toEqual(["Untitled"]);
});

test("Close Others keeps and activates the context tab", async () => {
  const [one, two, three] = [tab("one"), tab("two"), tab("three")];
  const model = collection([one, two, three]);
  expect(await model.closeTabs(two)).toBe(true);
  expect(model.closed).toEqual([one, three]);
  expect(model.state.tabs).toEqual([two]);
  expect(model.active()).toBe(two);
});

test("bulk closing stops as soon as a close is cancelled", async () => {
  const [one, two, three] = [tab("one"), tab("two"), tab("three")];
  const model = collection([one, two, three], two);
  expect(await model.closeTabs()).toBe(false);
  expect(model.closed).toEqual([one]);
  expect(model.state.tabs).toEqual([two, three]);
});
