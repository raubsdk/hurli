import { Signal } from "@artisansdk/architect";

export type Theme = "system" | "light" | "dark";

const storageKey = "hurli.appearance";

export class Appearance {
  public readonly state = new Signal<{ theme: Theme; notice: string | null }>({
    theme: "system",
    notice: null,
  });

  protected readonly media = window.matchMedia("(prefers-color-scheme: dark)");

  public start(): void {
    try {
      const saved = localStorage.getItem(storageKey);
      if (saved === "light" || saved === "dark" || saved === "system") {
        this.state.set({ theme: saved, notice: null });
      }
    } catch {
      this.state.set({
        theme: "system",
        notice: "Saved appearance is unavailable. Changes apply to this session.",
      });
    }

    this.apply();
    this.media.addEventListener("change", this.apply);
  }

  public setTheme(theme: Theme): void {
    let notice: string | null = null;
    try {
      localStorage.setItem(storageKey, theme);
    } catch {
      notice = "Appearance changed for this session, but could not be saved.";
    }
    this.state.set({ theme, notice });
    this.apply();
  }

  public stop(): void {
    this.media.removeEventListener("change", this.apply);
  }

  protected apply = (): void => {
    const { theme } = this.state.get();
    const resolved = theme === "system" ? (this.media.matches ? "dark" : "light") : theme;
    document.documentElement.dataset.theme = resolved;
    document.documentElement.style.colorScheme = resolved;
  };
}
