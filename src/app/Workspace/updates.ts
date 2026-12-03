import type { Workbench } from "@artisansdk/workbench";
import { invoke } from "@tauri-apps/api/core";
import { confirm } from "@tauri-apps/plugin-dialog";
import { openUrl } from "@tauri-apps/plugin-opener";
import { relaunch } from "@tauri-apps/plugin-process";
import { check, type Update } from "@tauri-apps/plugin-updater";
import type { Collections } from "../Collections/Collections";

const RELEASES = "https://github.com/raubsdk/hurli/releases/latest";
const openReleases = { label: "Open releases", onClick: () => void openUrl(RELEASES) };
const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

/**
 * Looks for a newer Hurli: the updater plugin reads latest.json from the latest GitHub release (tauri.conf.json) and
 * checks the update's signature before installing. `quiet` (the check at start) says nothing unless there's one.
 * A Linux .deb or .rpm install can't update itself (Rust's can_update), so it points to the download page.
 */
export async function checkForUpdates(workbench: Workbench, collections: Collections, quiet: boolean): Promise<void> {
  if (!await invoke<boolean>("can_update").catch(() => false)) {
    if (!quiet) workbench.toast("This copy of Hurli can't update itself. Download the new version from GitHub.", { action: openReleases });
    return;
  }
  let update: Update | null;
  try {
    update = await check({ timeout: 30_000 });
  } catch (error) {
    if (!quiet) workbench.toast(`Couldn't check for updates: ${message(error)}`, { variant: "negative" });
    return;
  }
  if (!update) {
    if (!quiet) workbench.toast("Hurli is up to date.", { variant: "positive" });
    return;
  }
  const found = update;
  workbench.toast(`Hurli ${found.version} is available.`, {
    duration: Infinity,
    action: { label: "Install and restart", onClick: () => void install(found, workbench, collections) },
  });
}

/** Installing restarts Hurli (on Windows the installer closes it), so unsaved edits are asked about first. */
async function install(update: Update, workbench: Workbench, collections: Collections): Promise<void> {
  if (collections.hasUnsavedChanges() && !await confirm("Installing the update restarts Hurli, and your unsaved edits will be lost.", {
    title: "Discard unsaved changes?", kind: "warning", okLabel: "Install and restart", cancelLabel: "Keep editing",
  })) return;
  const progress = workbench.toast(`Downloading Hurli ${update.version}…`, { duration: Infinity });
  try {
    await update.downloadAndInstall();
    await relaunch();
  } catch (error) {
    workbench.dismissToast(progress);
    workbench.toast(`Couldn't install the update: ${message(error)}`, { variant: "negative", action: openReleases });
  }
}
