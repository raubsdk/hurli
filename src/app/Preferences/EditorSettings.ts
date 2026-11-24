import { Signal } from "@artisansdk/architect";
import { EditorView } from "@codemirror/view";

export const fontSizes = [12, 13, 14, 15, 16] as const;
export type FontSize = (typeof fontSizes)[number];
export interface EditorPreferences { fontSize: FontSize; wrap: boolean }

const storageKey = "hurli.editor";
const defaults: EditorPreferences = { fontSize: 13, wrap: false };

/**
 * Editor preferences for this device: font size (request editor and response body) and line wrapping (request
 * editor; the response has its own Wrap button). Applied as CSS on the root (see App.css), so every open editor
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
        notice: null,
      });
    } catch {
      this.state.set({ ...defaults, notice: "Saved editor settings are unavailable. Changes apply to this session." });
    }
    this.apply();
  }

  public set(change: Partial<EditorPreferences>): void {
    const { fontSize, wrap } = { ...this.state.get(), ...change };
    let notice: string | null = null;
    try {
      localStorage.setItem(storageKey, JSON.stringify({ fontSize, wrap }));
    } catch {
      notice = "Editor settings changed for this session, but could not be saved.";
    }
    this.state.set({ fontSize, wrap, notice });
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
