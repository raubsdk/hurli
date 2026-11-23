import { Signal } from "@artisansdk/architect";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { dirname, join } from "@tauri-apps/api/path";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { confirm, open } from "@tauri-apps/plugin-dialog";
import { readDir, readFile, stat, watch, type UnwatchFn } from "@tauri-apps/plugin-fs";
import { DocumentController } from "../Editor/DocumentController";
import type { HurlParser } from "../Editor/HurlParser";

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
  document: DocumentController | null;
  loadingFile: string | null;
  documentError: string | null;
}

export class Collections {
  public constructor(protected parser: HurlParser) {}

  public readonly state = new Signal<State>({
    root: null,
    directories: {},
    expanded: [],
    opening: false,
    error: null,
    document: null,
    loadingFile: null,
    documentError: null,
  });

  protected generation = 0;
  protected fileRequest = 0;
  protected loadingDirectories = new Set<string>();
  protected documents = new Map<string, DocumentController>();
  protected unlistenClose: (() => void) | null = null;
  protected unwatch: UnwatchFn | null = null;
  protected disposed = false;
  protected confirmingClose = false;

  public start(): void {
    this.disposed = false;
    window.addEventListener("beforeunload", this.beforeUnload);
    if (!isTauri()) return;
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

  public stop(): void {
    this.disposed = true;
    this.unlistenClose?.();
    this.unlistenClose = null;
    this.unwatch?.();
    this.unwatch = null;
    window.removeEventListener("beforeunload", this.beforeUnload);
  }

  public hasUnsavedChanges(): boolean {
    return Array.from(this.documents.values()).some((document) => document.changes.get().dirty);
  }

  protected beforeUnload = (event: BeforeUnloadEvent): void => {
    if (!this.hasUnsavedChanges()) return;
    event.preventDefault();
    event.returnValue = "";
  };

  public async openFolder(): Promise<void> {
    if (this.state.get().opening) return;
    if (!isTauri()) {
      this.state.update((state) => ({ ...state, error: "Open Hurli’s desktop app to choose a folder." }));
      return;
    }

    this.state.update((state) => ({ ...state, opening: true, error: null }));
    try {
      const selected = await open({
        title: "Open collection folder",
        directory: true,
        multiple: false,
        recursive: true,
        defaultPath: this.state.get().root ?? undefined,
      });
      if (selected === null) return;
      const entries = await this.readEntries(selected);
      this.generation++;
      this.fileRequest++;
      this.loadingDirectories.clear();
      this.state.set({
        root: selected,
        directories: { [selected]: entries },
        expanded: [],
        opening: true,
        error: null,
        document: null,
        loadingFile: null,
        documentError: null,
      });
      void this.watchRoot(selected);
      const files = entries.filter((entry) => !entry.isDirectory);
      if (files.length === 1) await this.openFile(files[0]);
    } catch {
      this.state.update((state) => ({ ...state, error: "Could not open the folder. Check that it still exists and you have permission to read it." }));
    } finally {
      this.state.update((state) => ({ ...state, opening: false }));
    }
  }

  public async expandDirectory(path: string): Promise<void> {
    if (this.state.get().directories[path] || this.loadingDirectories.has(path)) return;
    const generation = this.generation;
    this.loadingDirectories.add(path);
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
    const request = ++this.fileRequest;
    const existing = this.documents.get(entry.path);
    if (existing) {
      this.state.update((state) => ({ ...state, document: existing, loadingFile: null, documentError: null }));
      return;
    }
    this.state.update((state) => ({ ...state, loadingFile: entry.path, documentError: null }));
    try {
      const info = await stat(entry.path);
      if (info.size > 2 * 1024 * 1024) {
        throw new Error("This file is larger than the 2 MB editor limit.");
      }
      const bytes = await readFile(entry.path);
      if (bytes.byteLength > 2 * 1024 * 1024) throw new Error("This file is larger than the 2 MB editor limit.");
      const source = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
      if (request !== this.fileRequest) return;
      const document = new DocumentController(entry.path, entry.name, source, this.parser);
      this.documents.set(entry.path, document);
      this.state.update((state) => ({ ...state, document, loadingFile: null }));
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

  public setExpanded(path: string, open: boolean): void {
    this.state.update((state) => ({ ...state, expanded: open ? [...new Set([...state.expanded, path])] : state.expanded.filter((folder) => folder !== path) }));
    if (open) void this.expandDirectory(path);
  }

  /** Moves a file or folder into `directory`, optionally renaming it. Open documents, loaded and expanded folders follow it. */
  public async move(path: string, directory: string, name?: string): Promise<void> {
    const root = this.state.get().root;
    if (!root) throw new Error("Open a collection first.");
    const affected = this.documentsWithin(path);
    if (affected.some((document) => document.moving || document.persistence.get().saving)) throw new Error("Wait for the current file operation to finish.");
    affected.forEach((document) => { document.moving = true; });
    try {
      const destination = await invoke<string>("move_document", { root, path, directory, name });
      if (destination === path) return;
      for (const document of affected) {
        this.documents.delete(document.path);
        document.path = rebase(document.path, path, destination);
        if (document.path === destination) document.name = destination.split(/[\\/]/).pop() ?? document.name;
        this.documents.set(document.path, document);
      }
      this.fileRequest++;
      this.state.update((state) => ({
        ...state,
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
    const root = this.state.get().root;
    if (!root) throw new Error("Open a collection first.");
    const affected = this.documentsWithin(path);
    if (affected.some((document) => document.moving || document.persistence.get().saving)) throw new Error("Wait for the current file operation to finish.");
    affected.forEach((document) => { document.moving = true; });
    try {
      const active = this.state.get().document;
      const wasActive = !!active && affected.includes(active);
      const id = await invoke<string>("delete_document", { root, path });
      affected.forEach((document) => this.documents.delete(document.path));
      this.fileRequest++;
      this.state.update((state) => ({
        ...state,
        document: wasActive ? null : state.document,
        loadingFile: null,
        expanded: state.expanded.filter((folder) => !within(folder, path)),
        directories: Object.fromEntries(Object.entries(state.directories).filter(([folder]) => !within(folder, path)).map(([folder, entries]) => [folder, entries.filter((entry) => entry.path !== path)])),
      }));
      return {
        commit: () => invoke("finish_delete", { id }),
        undo: async () => {
          if (affected.some((document) => this.documents.has(document.path))) throw new Error("A file is already open at that path. Close it before restoring.");
          await invoke("undo_delete", { id });
          affected.forEach((document) => this.documents.set(document.path, document));
          if (this.state.get().root !== root) return;
          await this.refreshDirectories();
          if (wasActive && active) this.state.update((state) => ({ ...state, document: active }));
        },
      };
    } finally {
      affected.forEach((document) => { document.moving = false; });
    }
  }

  protected documentsWithin(path: string): DocumentController[] {
    return [...this.documents.values()].filter((document) => within(document.path, path));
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

  /** Creates an empty "untitled.hurl" (then "untitled 2.hurl", …) in the collection root, opens it and returns its path. */
  public async createUntitled(): Promise<string> {
    const { root } = this.state.get();
    if (!root) throw new Error("Open a collection first.");
    const generation = this.generation;
    const file = await this.createUnique(root, "untitled");
    await this.refreshDirectories();
    if (generation === this.generation) await this.openFile(file);
    return file.path;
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
        void this.refreshDirectories();
        for (const document of this.documents.values()) void document.checkDisk();
      }, { recursive: true, delayMs: 300 });
      if (generation !== this.generation || this.disposed) unwatch();
      else this.unwatch = unwatch;
    } catch {
      if (generation === this.generation) this.state.update((state) => ({ ...state, error: "Hurli can't watch this folder, so changes made outside Hurli won't appear. Reopen the folder to refresh." }));
    }
  }

  // ponytail: rereads every loaded folder on any change; narrow to the event's parent folders if big trees get slow.
  protected async refreshDirectories(): Promise<void> {
    const generation = this.generation;
    const folders = Object.keys(this.state.get().directories);
    const fresh = await Promise.all(folders.map((folder) => this.readEntries(folder).then((entries) => entries, () => null)));
    if (generation !== this.generation) return;
    this.state.update((state) => {
      const directories = { ...state.directories };
      folders.forEach((folder, index) => {
        const entries = fresh[index];
        if (entries) directories[folder] = entries;
        else delete directories[folder]; // folder was deleted or renamed
      });
      return { ...state, directories };
    });
  }

  protected async readEntries(path: string): Promise<Entry[]> {
    const entries = await readDir(path);
    const visible = entries.filter((entry) =>
      !entry.isSymlink && !entry.name.startsWith(".hurli-deleted-") && (entry.isDirectory || (entry.isFile && entry.name.toLowerCase().endsWith(".hurl"))),
    );
    const children = await Promise.all(visible.map(async (entry) => ({
      path: await join(path, entry.name),
      name: entry.name,
      isDirectory: entry.isDirectory,
    })));
    return children.sort((a, b) => Number(b.isDirectory) - Number(a.isDirectory) || a.name.localeCompare(b.name, undefined, { numeric: true }));
  }
}
