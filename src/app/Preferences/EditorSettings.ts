import { Signal } from "@artisansdk/architect";
import { EditorView } from "@codemirror/view";
import { startTiming } from "../Workbench/timing";

export const fontSizes = [12, 13, 14, 15, 16] as const;
export type FontSize = (typeof fontSizes)[number];
export type EditorMode = "visual" | "raw";
export type ResponseView = "body" | "headers" | "timing" | "tests";
export type ResponseFormat = "rendered" | "pretty" | "raw" | "hex";
export interface EditorPreferences {
  fontSize: FontSize;
  wrap: boolean;
  mode: EditorMode;
  /** The response pane's own choices: its Wrap button, its tab, and how the body is formatted. */
  responseWrap: boolean;
  responseView: ResponseView;
  responseFormat: ResponseFormat;
  /** Save a file a moment after typing stops, and when leaving its tab (see Collections.autosave). */
  autosave: boolean;
  /** Keep each run of a saved file in Hurli's app data (Rust's history.rs). */
  history: boolean;
  /** Look for a newer Hurli when it starts (Workspace/updates.ts). */
  checkUpdates: boolean;
}

const storageKey = "hurli.editor";
const defaults: EditorPreferences = { fontSize: 13, wrap: false, mode: "raw", responseWrap: true, responseView: "body", responseFormat: "rendered", autosave: true, history: false, checkUpdates: true };
const views: ResponseView[] = ["body", "headers", "timing", "tests"];
const formats: ResponseFormat[] = ["rendered", "pretty", "raw", "hex"];

/**
 * Editor preferences for this device: font size (request editor and response body), line wrapping (request
 * editor), whether requests open in Visual or Raw, and the response pane's Wrap, tab and body format (each the last one used). Applied as CSS on the root (see App.css), so every open editor
 * follows without being rebuilt.
 */
export class EditorSettings {
  public readonly state = new Signal<EditorPreferences & { notice: string | null }>({ ...defaults, notice: null });

  public start(): void {
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey) ?? "{}");
      this.state.set({
        fontSize: fontSizes.includes(saved.fontSize) ? saved.fontSize : defaults.fontSize,
        wrap: typeof saved.wrap === "boolean" ? saved.wrap : defaults.wrap,
        mode: saved.mode === "visual" || saved.mode === "raw" ? saved.mode : defaults.mode,
        responseWrap: typeof saved.responseWrap === "boolean" ? saved.responseWrap : defaults.responseWrap,
        responseView: views.includes(saved.responseView) ? saved.responseView : defaults.responseView,
        responseFormat: formats.includes(saved.responseFormat) ? saved.responseFormat : defaults.responseFormat,
        autosave: typeof saved.autosave === "boolean" ? saved.autosave : defaults.autosave,
        history: typeof saved.history === "boolean" ? saved.history : defaults.history,
        checkUpdates: typeof saved.checkUpdates === "boolean" ? saved.checkUpdates : defaults.checkUpdates,
        notice: null,
      });
    } catch {
      this.state.set({ ...defaults, notice: "Saved editor settings are unavailable. Changes apply to this session." });
    }
    this.apply();
  }

  public set(change: Partial<EditorPreferences>): void {
    if (change.mode && change.mode !== this.state.get().mode) startTiming("Raw ↔ Visual");
    const { notice: _, ...preferences } = { ...this.state.get(), ...change };
    let notice: string | null = null;
    try {
      localStorage.setItem(storageKey, JSON.stringify(preferences));
    } catch {
      notice = "Editor settings changed for this session, but could not be saved.";
    }
    this.state.set({ ...preferences, notice });
    this.apply();
  }

  protected apply(): void {
    const { fontSize, wrap } = this.state.get();
    const root = document.documentElement;
    root.style.setProperty("--editor-font-size", `${fontSize}px`);
    root.toggleAttribute("data-editor-wrap", wrap);
    // CodeMirror measures line heights and wrapping itself; ask open editors to measure again.
    for (const element of Array.from(document.querySelectorAll<HTMLElement>(".cm-editor"))) EditorView.findFromDOM(element)?.requestMeasure();
  }
}
