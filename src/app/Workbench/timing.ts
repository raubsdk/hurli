/**
 * In-app timings for the S6.4 budgets: a start, then an end once the result has painted (the frame after it renders).
 * Development builds only: "Show timings" in the command palette lists the latest of each; release builds record
 * nothing. Dev builds run React's development mode, so read these as upper bounds against the release budgets.
 */
export type TimingLabel = "Open file" | "Raw ↔ Visual" | "Response shown";

const starts = new Map<TimingLabel, number>();
export const timings = new Map<TimingLabel, number>();

export function startTiming(label: TimingLabel): void {
  if (!import.meta.env.DEV) return;
  starts.set(label, performance.now());
}

/** Ends `label` if it was started; a stray end (nothing started) does nothing. */
export function endTiming(...labels: TimingLabel[]): void {
  for (const label of labels) {
    const start = starts.get(label);
    if (start === undefined) continue;
    starts.delete(label);
    requestAnimationFrame(() => setTimeout(() => timings.set(label, performance.now() - start)));
  }
}
