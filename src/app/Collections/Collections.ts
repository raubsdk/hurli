import { Signal } from "@artisansdk/architect";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { dirname, join } from "@tauri-apps/api/path";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { confirm, message, open } from "@tauri-apps/plugin-dialog";
import { readDir, readFile, watch, type UnwatchFn } from "@tauri-apps/plugin-fs";
import { DocumentController } from "../Editor/DocumentController";
import type { HurlParser } from "../Editor/HurlParser";
import { environmentFileKind, isEditableName } from "../Environments/names";
import { startTiming } from "../Workbench/timing";

/** Folders first, then names in natural order ("2" before "10"); the tree's order everywhere. */
const byFolderThenName = (a: Entry, b: Entry) => Number(b.isDirectory) - Number(a.isDirectory) || a.name.localeCompare(b.name, undefined, { numeric: true });

const isHurl = (entry: Entry) => !entry.isDirectory && !environmentFileKind(entry.name);

export interface Entry {
  path: string;
  name: string;
  isDirectory: boolean;
}

/** True when `path` is `folder` or anything inside it. */
export function within(path: string, folder: string): boolean {
  return path === folder || path.startsWith(`${folder}/`) || path.startsWith(`${folder}\\`);
}

/** Rewrites `path` as if `from` had moved to `to`. */
function rebase(path: string, from: string, to: string): string {
  return within(path, from) ? to + path.slice(from.length) : path;
}

interface State {
  root: string | null;
  directories: Record<string, Entry[]>;
  expanded: string[];
  opening: boolean;
  error: string | null;
  /** Open documents in tab order. `document` is the active one. */
  tabs: DocumentController[];
  document: DocumentController | null;
  loadingFile: string | null;
  documentError: string | null;
  /** Recently opened collection folders, newest first. */
  recent: string[];
  /** Method of each single-request file as saved on disk, where the grammar derives it. */
}

const recentKey = "hurli.recentFolders";
/** The open folder and its saved files' tabs, reopened at the next start (see start). Unsaved edits aren't kept: a
 *  normal quit asks about them first; after a crash they are lost. */
const sessionKey = "hurli.session";
interface Session { root: string; files: string[]; active: string | null }
const missingRoot = "This folder was moved, deleted, or can no longer be read. Open files keep their edits; open the folder again to continue.";

/** A thrown value as text; Tauri commands reject with plain strings. */
function reason(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export class Collections {
  public constructor(protected parser: HurlParser) {}

  public readonly state = new Signal<State>({
    root: null,
    directories: {},
    expanded: [],
    opening: false,
    error: null,
    tabs: [],
    document: null,
    loadingFile: null,
    documentError: null,
    recent: [],
  });

  protected generation = 0;
  protected fileRequest = 0;
  /** Folder reads in flight, so a second request for the same folder waits on the first. */
  protected loadingDirectories = new Map<string, Promise<void>>();
  protected unlistenClose: (() => void) | null = null;
  protected unwatch: UnwatchFn | null = null;
  protected disposed = false;
  protected confirmingClose = false;
  protected untitledKeys = 0;

  public start(): void {
    this.disposed = false;
    try {
      const recent: unknown = JSON.parse(localStorage.getItem(recentKey) ?? "[]");
      if (Array.isArray(recent)) this.state.update((state) => ({ ...state, recent: recent.filter((path) => typeof path === "string") }));
    } catch {
      // No saved recents; the list starts empty.
    }
    this.ensureTab();
    window.addEventListener("beforeunload", this.beforeUnload);
    if (!isTauri()) return;
    this.restoreSession();
    void getCurrentWindow().onCloseRequested(async (event) => {
      if (!this.hasUnsavedChanges()) return;
      event.preventDefault();
      if (this.confirmingClose) return;
      this.confirmingClose = true;
      try {
        const discard = await confirm("Your unsaved edits will be lost. Keep Hurli open to save them before quitting.", {
          title: "Discard unsaved changes?", kind: "warning", okLabel: "Discard and quit", cancelLabel: "Keep editing",
        });
        if (discard) {
          window.removeEventListener("beforeunload", this.beforeUnload);
          await getCurrentWindow().destroy();
        }
      } catch {
        this.state.update((state) => ({ ...state, documentError: "Could not close the window. Your unsaved edits are still open." }));
      } finally {
        this.confirmingClose = false;
      }
    }).then((unlisten) => {
      if (this.disposed) unlisten();
      else this.unlistenClose = unlisten;
    }).catch(() => {
      this.state.update((state) => ({ ...state, documentError: "Could not enable the unsaved-changes quit prompt. Copy your edits before closing Hurli." }));
    });
  }

  /** Reopens the last session's folder and tabs, then keeps the session saved as tabs change. A folder that's gone is
   *  dropped (openFolder says so in recents); files that are gone are skipped. */
  protected restoreSession(): void {
    let session: Session | null = null;
    try {
      const saved: unknown = JSON.parse(localStorage.getItem(sessionKey) ?? "null");
      if (saved && typeof saved === "object" && typeof (saved as Session).root === "string" && Array.isArray((saved as Session).files)) session = saved as Session;
    } catch {
      // Nothing saved, or storage unavailable: start empty.
    }
    const save = () => {
      this.unsaveSession?.();
      let last = "";
      this.unsaveSession = this.state.subscribe(({ root, tabs, document }) => {
        if (!root) return;
        const next = JSON.stringify({ root, files: tabs.filter((tab) => !tab.untitled).map((tab) => tab.path), active: document && !document.untitled ? document.path : null } satisfies Session);
        if (next === last) return;
        last = next;
        try { localStorage.setItem(sessionKey, next); } catch { /* storage unavailable: nothing to reopen next time */ }
      });
    };
    if (!session) return save();
    void this.openFolder(session.root, session).catch(() => { try { localStorage.removeItem(sessionKey); } catch { /* ignore */ } }).finally(save);
  }

  protected unsaveSession: (() => void) | null = null;

  public stop(): void {
    this.unsaveSession?.();
    this.unsaveSession = null;
    this.disposed = true;
    this.unlistenClose?.();
    this.unlistenClose = null;
    this.unwatch?.();
    this.unwatch = null;
    window.removeEventListener("beforeunload", this.beforeUnload);
  }

  public hasUnsavedChanges(): boolean {
    return this.state.get().tabs.some((document) => document.changes.get().dirty);
  }

  protected find(path: string): DocumentController | undefined {
    return this.state.get().tabs.find((document) => document.path === path);
  }

  /** Opens a new, empty, unsaved request: "Untitled", then "Untitled 2"… among the open tabs. */
  public newRequest(): DocumentController {
    const { tabs, root } = this.state.get();
    const taken = new Set(tabs.filter((tab) => tab.untitled).map((tab) => tab.name));
    let number = 1;
    while (taken.has(number === 1 ? "Untitled" : `Untitled ${number}`)) number++;
    // The key never repeats, so a closed request's results can't attach to a new one.
    const document = new DocumentController(`untitled:${++this.untitledKeys}`, number === 1 ? "Untitled" : `Untitled ${number}`, "", this.parser);
    document.untitled = true;
    document.environmentVariables = () => this.variables.get();
    document.directory = root;
    this.fileRequest++;
    this.state.update((state) => ({ ...state, tabs: [...state.tabs, document], document, loadingFile: null, documentError: null }));
    return document;
  }

  /** There is always a request to type into: an empty one replaces the last closed tab. */
  protected ensureTab(): void {
    if (!this.state.get().tabs.length) this.newRequest();
  }

  /** Moves a tab to `index` in the tab order, clamped to the ends. */
  public moveTab(document: DocumentController, index: number): void {
    this.state.update((state) => {
      const from = state.tabs.indexOf(document);
      const to = Math.max(0, Math.min(index, state.tabs.length - 1));
      if (from < 0 || from === to) return state;
      const tabs = state.tabs.filter((tab) => tab !== document);
      tabs.splice(to, 0, document);
      return { ...state, tabs };
    });
  }

  public activate(document: DocumentController): void {
    if (document !== this.state.get().document) startTiming("Open file");
    this.fileRequest++;
    this.state.update((state) => ({ ...state, document, loadingFile: null, documentError: null }));
  }

  /** Closes a tab, asking first when it has unsaved edits. Resolves false when the user keeps it open. */
  public async close(document: DocumentController): Promise<boolean> {
    if (document.changes.get().dirty && !await confirm("Your unsaved edits to this file will be lost.", {
      title: `Close “${document.name}” without saving?`, kind: "warning", okLabel: "Discard changes", cancelLabel: "Keep editing",
    })) return false;
    this.state.update((state) => {
      const index = state.tabs.indexOf(document);
      if (index < 0) return state;
      const tabs = state.tabs.filter((tab) => tab !== document);
      return { ...state, tabs, document: state.document === document ? tabs[Math.min(index, tabs.length - 1)] ?? null : state.document };
    });
    this.ensureTab();
    return true;
  }

  /** Close the current tabs in order, stopping when the user keeps one open. */
  public async closeTabs(except?: DocumentController): Promise<boolean> {
    const tabs = [...this.state.get().tabs];
    if (except) this.activate(except);
    for (const tab of tabs) {
      if (tab !== except && !await this.close(tab)) return false;
    }
    return true;
  }

  /** The chosen environment's variable names, for `{{` completion. Environments keeps it current. */
  public readonly variables = new Signal<string[]>([]);

  /** Bumped when the watcher sees files change on disk (not when the tree merely loads a folder), for Environments. */
  public readonly changed = new Signal(0);

  /** Asked before every save; false keeps the edits unsaved. Environments sets it to warn about secrets files git
   *  doesn't ignore, and about passwords or tokens written into a request. With `ask` false nothing is shown: it says
   *  whether saving needs no warning (or the warning was already accepted). */
  public confirmSave: (document: DocumentController, ask?: boolean) => Promise<boolean> = async () => true;

  /**
   * A save nobody asked for (Settings › Save automatically): only an open, saved, writable file that matches the disk
   * and needs no warning. Anything that would ask first, or a disk conflict, waits for an explicit save.
   */
  public async autosave(document: DocumentController): Promise<void> {
    if (document.untitled || document.readOnly || document.moving || document.deleted.get() || document.external.get() !== null
      || !document.changes.get().dirty || !this.state.get().tabs.includes(document)) return;
    if (await this.confirmSave(document, false)) await document.save();
  }

  /** Saves, and on a disk conflict lets the user overwrite, reload the disk version, or keep editing. */
  public async save(document: DocumentController): Promise<void> {
    if (document.untitled) return this.saveUntitled(document);
    if (!await this.confirmSave(document)) return;
    if (await document.save() !== "conflict") return;
    const choice = await message(`“${document.name}” changed on disk after Hurli opened it. Overwrite it with your edits, or reload the disk version? Reloading can be undone with ${/Mac/.test(navigator.platform) ? "Cmd" : "Ctrl"}+Z.`, {
      title: "File changed on disk", kind: "warning", buttons: { yes: "Overwrite", no: "Reload from disk", cancel: "Keep editing" },
    });
    // Custom buttons resolve to their label on some platforms and to Yes/No on others.
    if (choice === "Overwrite" || choice === "Yes") {
      await document.save(true);
    } else if (choice === "Reload from disk" || choice === "No") {
      await document.checkDisk();
      if (document.external.get() !== null) document.reload();
      else document.persistence.update((value) => ({ ...value, error: "The disk version can't be loaded (it was deleted or isn't UTF-8). Your edits are still open." }));
    }
  }

  protected beforeUnload = (event: BeforeUnloadEvent): void => {
    if (!this.hasUnsavedChanges()) return;
    event.preventDefault();
    event.returnValue = "";
  };

  /**
   * Opens `path` (a recent folder), or asks for one. Open tabs close; unsaved edits prompt first.
   * Rejects with a sentence for the caller to show as an error toast. A missing recent folder is removed from Recent first.
   */
  /** Opens a folder: the given one, or one the user picks. `restore` reopens those tabs (see restoreSession). */
  public async openFolder(path?: string, restore?: { files: string[]; active: string | null }): Promise<void> {
    if (this.state.get().opening) return;
    if (!isTauri()) throw new Error("Open Hurli’s desktop app to choose a folder.");

    this.state.update((state) => ({ ...state, opening: true, error: null }));
    let selected: string | null = path ?? null;
    try {
      selected ??= await open({
        title: "Open collection folder",
        directory: true,
        multiple: false,
        recursive: true,
        defaultPath: this.state.get().root ?? undefined,
      });
      if (selected === null) return;
      // Opening also brings every file's contents local in the background (iCloud may have evicted them; see Rust's prefetch).
      const directories = await this.scan(selected, true);
      const entries = directories[selected] ?? [];
      const same = selected === this.state.get().root; // reopening the current folder refreshes it and keeps tabs
      if (!same && this.hasUnsavedChanges() && !await confirm("Opening another folder closes your open files, and their unsaved edits will be lost.", {
        title: "Discard unsaved changes?", kind: "warning", okLabel: "Discard and open", cancelLabel: "Keep editing",
      })) return;
      this.generation++;
      this.fileRequest++;
      this.loadingDirectories.clear();
      this.pendingExpand.clear();
      const recent = [selected, ...this.state.get().recent.filter((folder) => folder !== selected)].slice(0, 8);
      this.saveRecent(recent);
      this.state.set({
        root: selected,
        directories,
        expanded: [],
        opening: true,
        error: null,
        tabs: same ? this.state.get().tabs : [],
        document: same ? this.state.get().document : null,
        loadingFile: null,
        documentError: null,
        recent,
      });
      void this.watchRoot(selected);
      const files = entries.filter(isHurl);
      if (restore) {
        // One at a time: a later openFile supersedes one still loading.
        const known = new Map(Object.values(directories).flat().map((entry) => [entry.path, entry]));
        for (const file of restore.files) {
          const entry = known.get(file);
          if (entry) await this.openFile(entry);
        }
        const active = restore.active ? this.find(restore.active) : null;
        if (active) this.activate(active);
      } else if (files.length === 1 && !same) await this.openFile(files[0]);
      this.ensureTab();
    } catch (error) {
      const text = reason(error).toLowerCase();
      if (path && /os error 2\b|not found|no such file/.test(text)) {
        this.forgetRecent(path);
        throw new Error("That folder no longer exists.");
      }
      if (/forbidden|not allowed|permission/.test(text)) throw new Error("Hurli doesn’t have permission to read that folder. Choose it again with Open folder to grant access.");
      throw new Error("Could not open the folder. Check that it still exists and you have permission to read it.");
    } finally {
      this.state.update((state) => ({ ...state, opening: false }));
    }
  }

  /** An untitled request's first save creates "untitled.hurl" (then "untitled 2.hurl"…) at the collection root. */
  protected async saveUntitled(document: DocumentController): Promise<void> {
    const root = this.state.get().root;
    if (!root) {
      document.persistence.set({ saving: false, error: "Open a folder to save this request. It’s saved at the folder’s top level." });
      return;
    }
    if (!document.changes.get().dirty || document.persistence.get().saving) return;
    if (!await this.confirmSave(document)) return;
    try {
      // ponytail: if the write fails, the empty file create_document made stays behind; delete it if that shows up.
      const file = await this.createUnique(root, "untitled");
      if (!await document.saveAs(file.path, file.name)) return;
      this.state.update((state) => ({ ...state, tabs: [...state.tabs] })); // re-render the tab under its new name
      await this.refreshDirectories();
    } catch (error) {
      document.persistence.set({ saving: false, error: reason(error) });
    }
  }

  public forgetRecent(path: string): void {
    const recent = this.state.get().recent.filter((folder) => folder !== path);
    this.saveRecent(recent);
    this.state.update((state) => ({ ...state, recent }));
  }

  protected saveRecent(recent: string[]): void {
    try {
      localStorage.setItem(recentKey, JSON.stringify(recent));
    } catch {
      // ponytail: recents last this session only when storage is unavailable; nothing else depends on them.
    }
  }

  public expandDirectory(path: string): Promise<void> {
    if (this.state.get().directories[path]) return Promise.resolve();
    const loading = this.loadingDirectories.get(path) ?? this.loadDirectory(path);
    this.loadingDirectories.set(path, loading);
    return loading;
  }

  protected async loadDirectory(path: string): Promise<void> {
    const generation = this.generation;
    try {
      const entries = await this.readEntries(path);
      if (generation !== this.generation) return;
      this.state.update((state) => ({ ...state, directories: { ...state.directories, [path]: entries }, error: null }));
    } catch {
      if (generation !== this.generation) return;
      this.state.update((state) => ({ ...state, error: "Could not read that folder. Check its permissions, then collapse and expand it to retry." }));
    } finally {
      if (generation === this.generation) this.loadingDirectories.delete(path);
    }
  }

  public async openFile(entry: Entry): Promise<void> {
    if (entry.isDirectory) return;
    startTiming("Open file");
    const existing = this.find(entry.path);
    if (existing) return this.activate(existing);
    const request = ++this.fileRequest;
    this.state.update((state) => ({ ...state, loadingFile: entry.path, documentError: null }));
    try {
      // One round trip: Rust checks the size limit and UTF-8, and reports read-only.
      const { source, readOnly } = await invoke<{ source: string; readOnly: boolean }>("read_document", { path: entry.path });
      if (request !== this.fileRequest) return;
      const document = new DocumentController(entry.path, entry.name, source, this.parser, environmentFileKind(entry.name) ? "env" : "hurl");
      document.readOnly = readOnly;
      document.environmentVariables = () => this.variables.get();
      this.state.update((state) => {
        // The lone empty Untitled the app starts with (see ensureTab) gives way to the first file opened.
        const [only] = state.tabs;
        const placeholder = state.tabs.length === 1 && only.untitled && only.state.doc.length === 0 ? only : null;
        return { ...state, tabs: [...state.tabs.filter((tab) => tab !== placeholder), document], document, loadingFile: null };
      });
    } catch (error) {
      if (request !== this.fileRequest) return;
      this.state.update((state) => ({
        ...state,
        loadingFile: null,
        documentError: error instanceof Error && error.message.includes("2 MB")
          ? error.message
          : "Could not read this Hurl file. Check its permissions and UTF-8 encoding, then select it again to retry.",
      }));
    }
  }

  /** Folders asked to open whose entries are still loading; collapsing one before they arrive cancels it. */
  protected pendingExpand = new Set<string>();

  /**
   * Opens or closes a folder. An unloaded folder opens only once its entries are read, so the tree's open animation
   * runs straight to its final height instead of to "Loading…" and then jumping.
   */
  public setExpanded(path: string, open: boolean): void {
    const mark = (open: boolean) => this.state.update((state) => ({ ...state, expanded: open ? [...new Set([...state.expanded, path])] : state.expanded.filter((folder) => folder !== path) }));
    if (!open) {
      this.pendingExpand.delete(path);
      return mark(false);
    }
    if (this.state.get().directories[path]) return mark(true);
    this.pendingExpand.add(path);
    void this.expandDirectory(path).finally(() => {
      if (this.pendingExpand.delete(path)) mark(true); // false when collapsed (or another folder opened) meanwhile
    });
  }

  /** Moves a file or folder into `directory`, optionally renaming it. Open documents, loaded and expanded folders follow it. */
  public async move(path: string, directory: string, name?: string): Promise<void> {
    const { root, affected } = this.claim(path);
    try {
      const destination = await invoke<string>("move_document", { root, path, directory, name });
      if (destination === path) return;
      for (const document of affected) {
        document.path = rebase(document.path, path, destination);
        if (document.path === destination) document.name = destination.split(/[\\/]/).pop() ?? document.name;
      }
      this.fileRequest++;
      this.state.update((state) => ({
        ...state,
        tabs: [...state.tabs], // re-render tab labels
        loadingFile: null,
        expanded: state.expanded.map((folder) => rebase(folder, path, destination)),
        directories: Object.fromEntries(Object.entries(state.directories).map(([folder, entries]) => [rebase(folder, path, destination), entries.map((entry) => ({ ...entry, path: rebase(entry.path, path, destination) }))])),
      }));
      await this.refreshDirectories();
    } finally {
      affected.forEach((document) => { document.moving = false; });
    }
  }

  public async rename(path: string, name: string): Promise<void> {
    await this.move(path, await dirname(path), name);
  }

  /** Deletes a file or folder, recoverably until `commit` runs. Open documents inside it close and come back on undo. */
  public async delete(path: string): Promise<{ undo: () => Promise<void>; commit: () => Promise<void> }> {
    const { root, affected } = this.claim(path);
    try {
      const active = this.state.get().document;
      const wasActive = !!active && affected.includes(active);
      const id = await invoke<string>("delete_document", { root, path });
      this.fileRequest++;
      this.state.update((state) => {
        const tabs = state.tabs.filter((document) => !affected.includes(document));
        return {
          ...state,
          tabs,
          document: wasActive ? tabs[Math.min(state.tabs.indexOf(active!), tabs.length - 1)] ?? null : state.document,
          loadingFile: null,
          expanded: state.expanded.filter((folder) => !within(folder, path)),
          directories: Object.fromEntries(Object.entries(state.directories).filter(([folder]) => !within(folder, path)).map(([folder, entries]) => [folder, entries.filter((entry) => entry.path !== path)])),
        };
      });
      this.ensureTab();
      return {
        commit: () => invoke("finish_delete", { id }),
        undo: async () => {
          if (affected.some((document) => this.find(document.path))) throw new Error("A file is already open at that path. Close it before restoring.");
          await invoke("undo_delete", { id });
          if (this.state.get().root !== root) return;
          this.state.update((state) => ({ ...state, tabs: [...state.tabs, ...affected], document: wasActive && active ? active : state.document }));
          await this.refreshDirectories();
        },
      };
    } finally {
      affected.forEach((document) => { document.moving = false; });
    }
  }

  /** The open root and the documents inside `path`, marked moving; the caller clears the mark when it's done. Throws
   *  without a collection, or while one of those documents is already moving or saving. */
  protected claim(path: string): { root: string; affected: DocumentController[] } {
    const root = this.state.get().root;
    if (!root) throw new Error("Open a collection first.");
    const affected = this.documentsWithin(path);
    if (affected.some((document) => document.moving || document.persistence.get().saving)) throw new Error("Wait for the current file operation to finish.");
    affected.forEach((document) => { document.moving = true; });
    return { root, affected };
  }

  protected documentsWithin(path: string): DocumentController[] {
    return this.state.get().tabs.filter((document) => within(document.path, path));
  }

  /**
   * Copies files and folders dropped from the file manager into `directory` (Rust never replaces anything: a taken name
   * gets " 2"). A single Hurl file opens. Resolves how many items were copied.
   */
  public async importFiles(paths: string[], directory: string): Promise<number> {
    const root = this.state.get().root;
    if (!root) throw new Error("Open a collection first.");
    const created = await invoke<string[]>("import_files", { root, directory, paths });
    await this.refreshDirectories();
    if (directory !== root) this.setExpanded(directory, true);
    const name = created.length === 1 ? created[0].split(/[\\/]/).pop() ?? "" : "";
    if (isEditableName(name) && !environmentFileKind(name)) await this.openFile({ path: await join(directory, name), name, isDirectory: false });
    return created.length;
  }

  /** Copies the file as saved on disk to "<name> copy.hurl" (then "copy 2", …) beside it, and opens the copy. */
  public async duplicateFile(path: string): Promise<void> {
    if (!this.state.get().root) throw new Error("Open a collection first.");
    const directory = await dirname(path);
    const source = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(await readFile(path));
    const copy = await this.createUnique(directory, `${(path.split(/[\\/]/).pop() ?? "").replace(/\.hurl$/i, "")} copy`);
    await invoke("save_document", { path: copy.path, source, expectedSource: "" });
    await this.refreshDirectories();
    await this.openFile(copy);
  }

  /**
   * Creates an empty "untitled.hurl" (then "untitled 2.hurl", …) in `directory` (default: the collection root), opens
   * it and returns its path.
   */
  public async createUntitled(directory?: string): Promise<string> {
    const { root } = this.state.get();
    if (!root) throw new Error("Open a collection first.");
    const generation = this.generation;
    const parent = directory ?? root;
    const file = await this.createUnique(parent, "untitled");
    await this.refreshDirectories();
    if (parent !== root) this.setExpanded(parent, true);
    if (generation === this.generation) await this.openFile(file);
    return file.path;
  }

  /** Creates "New Folder" (then "New Folder 2", …) in `directory` (default: the collection root) and returns it. */
  public async createFolder(directory?: string): Promise<string> {
    const { root } = this.state.get();
    if (!root) throw new Error("Open a collection first.");
    const parent = directory ?? root;
    for (let attempt = 1; ; attempt++) {
      try {
        const path = await invoke<string>("create_folder", { directory: parent, name: `New Folder${attempt > 1 ? ` ${attempt}` : ""}` });
        await this.refreshDirectories();
        if (parent !== root) this.setExpanded(parent, true);
        return path;
      } catch (error) {
        if (attempt >= 100 || !String(error).includes("already exists")) throw error;
      }
    }
  }

  /** Creates the empty environment file `name` (e.g. `.env.staging`) at the collection root and opens it. */
  public async createEnvironment(name: string): Promise<void> {
    const { root } = this.state.get();
    if (!root) throw new Error("Open a collection first.");
    const path = await invoke<string>("create_document", { directory: root, name });
    await this.refreshDirectories();
    await this.openFile({ path, name, isDirectory: false });
  }

  // create_document never overwrites, so try "<base>.hurl", "<base> 2.hurl", … until a name is free.
  protected async createUnique(directory: string, base: string): Promise<Entry> {
    for (let attempt = 1; ; attempt++) {
      const name = `${base}${attempt > 1 ? ` ${attempt}` : ""}.hurl`;
      try {
        return { path: await invoke<string>("create_document", { directory, name }), name, isDirectory: false };
      } catch (error) {
        if (attempt >= 100 || !String(error).includes("already exists")) throw error;
      }
    }
  }

  // Picks up files created, deleted or renamed outside Hurli.
  protected async watchRoot(root: string): Promise<void> {
    this.unwatch?.();
    this.unwatch = null;
    const generation = this.generation;
    try {
      // ponytail: rechecks every open document on any change; filter by event.paths if many files stay open.
      const unwatch = await watch(root, () => {
        this.changed.update((count) => count + 1);
        void this.refreshDirectories();
        for (const document of this.state.get().tabs) void document.checkDisk();
      }, { recursive: true, delayMs: 300 });
      if (generation !== this.generation || this.disposed) unwatch();
      else this.unwatch = unwatch;
    } catch {
      if (generation === this.generation) this.state.update((state) => ({ ...state, error: "Hurli can't watch this folder, so changes made outside Hurli won't appear. Reopen the folder to refresh." }));
    }
  }

  /** Re-scans the whole collection (one Rust walk) after a change on disk. */
  protected async refreshDirectories(): Promise<void> {
    const generation = this.generation;
    const root = this.state.get().root;
    if (!root) return;
    const directories = await this.scan(root).catch(() => null);
    if (generation !== this.generation) return;
    this.state.update((state) => directories
      ? { ...state, directories, error: state.error === missingRoot ? null : state.error }
      : { ...state, directories: {}, error: missingRoot });
  }

  /**
   * Every folder of the collection with its sorted entries, from one Rust walk, so folders open with their contents
   * already known. ponytail: reads the whole tree up front; go back to per-folder reads if huge collections open slowly.
   */
  protected async scan(root: string, prefetch = false): Promise<Record<string, Entry[]>> {
    const tree = await invoke<Record<string, Entry[]>>("scan_collection", { root, prefetch });
    for (const entries of Object.values(tree)) entries.sort(byFolderThenName);
    return tree;
  }

  protected async readEntries(path: string): Promise<Entry[]> {
    const entries = await readDir(path);
    const visible = entries.filter((entry) =>
      // Hidden folders (.git) stay out, as in Rust's environment discovery; dot-files show only as environment files.
      !entry.isSymlink && !entry.name.startsWith(".hurli-deleted-") && (entry.isDirectory ? !entry.name.startsWith(".") && entry.name !== "node_modules" : entry.isFile && isEditableName(entry.name)),
    );
    const children = await Promise.all(visible.map(async (entry) => ({
      path: await join(path, entry.name),
      name: entry.name,
      isDirectory: entry.isDirectory,
    })));
    return children.sort(byFolderThenName);
  }
}
