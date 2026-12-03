import { Signal } from "@artisansdk/architect";
import { invoke } from "@tauri-apps/api/core";
import { confirm } from "@tauri-apps/plugin-dialog";
import type { Collections } from "../Collections/Collections";
import type { DocumentController } from "../Editor/DocumentController";
import { hasLiteralCredentials } from "../Editor/auth";

/** One environment from Rust's `list_environments` (see src-tauri/src/environments.rs for the file rules). */
interface Environment {
  id: string;
  name: string;
  label: string;
  /** Files in precedence order, lowest first. */
  variables: string[];
  secrets: string[];
  secretsStatus: "none" | "ignored" | "tracked" | "unknown";
  /** Secrets files git doesn't ignore, or can't answer for. */
  unprotected: [string, "tracked" | "unknown"][];
}

interface EnvironmentsState {
  root: string | null;
  list: Environment[];
  /** The chosen environment's id, or null to run without one. */
  selected: string | null;
  error: string | null;
  /** A remembered choice whose files are gone; the picker says so once. */
  dropped: string | null;
}

const storageKey = "hurli.environment";

function remembered(): Record<string, string> {
  try {
    const value = JSON.parse(localStorage.getItem(storageKey) ?? "{}");
    return value && typeof value === "object" ? value : {};
  } catch {
    return {};
  }
}

function remember(root: string, id: string | null): void {
  try {
    const choices = remembered();
    if (id) choices[root] = id;
    else delete choices[root];
    localStorage.setItem(storageKey, JSON.stringify(choices));
  } catch {
    // ponytail: the choice lasts this session only when storage is unavailable.
  }
}

/** The open collection's environments and the one each run uses, remembered per collection. */
export class Environments {
  public readonly state = new Signal<EnvironmentsState>({ root: null, list: [], selected: null, error: null, dropped: null });
  protected unsubscribe: Array<() => void> = [];
  protected request = 0;
  /** Tabs whose save warning was accepted; asked once per tab. */
  protected warned = new WeakSet<DocumentController>();
  /** Tabs whose literal-credentials warning was accepted; also asked once per tab. */
  protected credentialsWarned = new WeakSet<DocumentController>();

  public constructor(protected readonly collections: Collections) {}

  public start(): void {
    this.collections.confirmSave = (document, ask) => this.confirmSave(document, ask);
    // Rescan when another folder opens, or when the watcher sees files change (its creates, renames, moves and
    // deletes included). Not when the tree merely expands a folder: that changes nothing on disk.
    let root = this.collections.state.get().root;
    this.unsubscribe = [
      this.collections.state.subscribe((state) => {
        if (state.root === root) return;
        root = state.root;
        void this.refresh();
      }),
      this.collections.changed.subscribe(() => void this.refresh()),
    ];
    void this.refresh();
  }

  public stop(): void {
    this.collections.confirmSave = async () => true;
    this.unsubscribe.forEach((unsubscribe) => unsubscribe());
    this.unsubscribe = [];
  }

  /** What a run passes to Rust, or null to run without an environment. */
  public current(): { root: string; environment: string } | null {
    const { root, selected } = this.state.get();
    return root && selected ? { root, environment: selected } : null;
  }

  /** The picker has told the user about `dropped` and `error`; don't repeat them. */
  public acknowledge(): void {
    this.state.update((state) => (state.dropped || state.error ? { ...state, dropped: null, error: null } : state));
  }

  public select(id: string | null): void {
    const { root } = this.state.get();
    if (!root) return;
    remember(root, id);
    this.state.update((state) => ({ ...state, selected: id, dropped: null }));
    void this.loadVariables();
  }

  protected namesRequest = 0;

  /** The chosen environment's variable names (never values; keychain names included) into Collections, for `{{` completion. */
  public async loadVariables(): Promise<void> {
    const request = ++this.namesRequest;
    const current = this.current();
    const names = current ? await invoke<string[]>("environment_variable_names", current).catch(() => []) : [];
    if (request === this.namesRequest) this.collections.variables.set(names);
  }

  /** Whether saving `path` needs a warning first: a secrets file git tracks, or git can't vouch for. */
  public unprotected(path: string): "tracked" | "unknown" | null {
    for (const environment of this.state.get().list) {
      const found = environment.unprotected.find(([file]) => file === path);
      if (found) return found[1];
    }
    return null;
  }

  /** Before saving a secrets file git doesn't ignore (or can't vouch for), or a request with a password or token
   *  written in it, say so once per tab. */
  protected async confirmSave(document: DocumentController, ask = true): Promise<boolean> {
    return await this.confirmSecretsFile(document, ask) && await this.confirmCredentials(document, ask);
  }

  protected async confirmCredentials(document: DocumentController, ask = true): Promise<boolean> {
    if (document.kind !== "hurl" || !document.parser || this.credentialsWarned.has(document)) return true;
    const entries = await document.parser.project(document.snapshot());
    if (!entries || !hasLiteralCredentials(entries)) return true;
    if (!ask) return false;
    const ok = await confirm(`“${document.name}” has a password or token written in it, so anyone with the file can read it. A {{variable}} from a secrets file (.env.secrets) keeps it out.`, {
      title: "Save credentials in the file?", kind: "warning", okLabel: "Save anyway", cancelLabel: "Keep editing",
    });
    if (ok) this.credentialsWarned.add(document);
    return ok;
  }

  protected async confirmSecretsFile(document: DocumentController, ask = true): Promise<boolean> {
    const status = this.unprotected(document.path);
    if (!status || this.warned.has(document)) return true;
    if (!ask) return false;
    const ok = await confirm(status === "tracked"
      ? `Git doesn't ignore “${document.name}”, so its secrets could be committed. Add it to .gitignore to keep them out of the repository.`
      : `Hurli can't tell whether git ignores “${document.name}” (git isn't available, or this folder isn't a repository). If it's in a repository, make sure .gitignore covers it.`, {
      title: "Save secrets file?", kind: "warning", okLabel: "Save anyway", cancelLabel: "Keep editing",
    });
    if (ok) this.warned.add(document);
    return ok;
  }

  public async refresh(): Promise<void> {
    const root = this.collections.state.get().root;
    const request = ++this.request;
    if (!root) {
      this.state.set({ root: null, list: [], selected: null, error: null, dropped: null });
      void this.loadVariables();
      return;
    }
    try {
      const list = await invoke<Environment[]>("list_environments", { root });
      if (request !== this.request) return;
      const current = this.state.get();
      const wanted = current.root === root ? current.selected : remembered()[root] ?? null;
      const selected = wanted && list.some((environment) => environment.id === wanted) ? wanted : null;
      if (wanted && !selected) remember(root, null);
      this.state.set({ root, list, selected, error: null, dropped: wanted && !selected ? wanted : null });
      void this.loadVariables();
    } catch (error) {
      if (request === this.request) this.state.update((state) => ({ ...state, root, error: error instanceof Error ? error.message : String(error) }));
    }
  }
}
