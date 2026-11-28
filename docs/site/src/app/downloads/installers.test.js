import assert from "node:assert/strict";
import test from "node:test";
import { installers } from "./installers.js";

const repositoryUrl = "https://github.com/example/hurli";
const asset = (name, extra = {}) => ({ name, state: "uploaded", browser_download_url: `${repositoryUrl}/releases/download/v1/${name}`, ...extra });

test("groups Tauri installers while excluding signatures and update archives", () => {
  const files = installers(["Hurli_0.1.0_universal.dmg", "Hurli_0.1.0_x64-setup.exe", "Hurli_0.1.0_x64_en-US.msi", "Hurli-0.1.0-1.x86_64.rpm", "Hurli_0.1.0_amd64.deb", "Hurli_0.1.0_amd64.AppImage", "Hurli.app.tar.gz", "Hurli.dmg.sig", "source.zip"].map((name) => asset(name)), repositoryUrl);
  assert.deepEqual(files.map((file) => [file.platform, file.label]), [
    ["macOS", "DMG · Universal"],
    ["Windows", "EXE · x64"],
    ["Windows", "MSI · x64"],
    ["Linux", "AppImage · x64"],
    ["Linux", "DEB · x64"],
    ["Linux", "RPM · x64"],
  ]);
  assert.equal(installers([asset("Hurli_aarch64.dmg")], repositoryUrl)[0].label, "DMG · Apple Silicon");
  assert.equal(installers([asset("hurli.deb")], repositoryUrl)[0].label, "DEB");
});

test("rejects incomplete assets and links outside the app repository", () => {
  assert.deepEqual(installers([null, {}, asset("Hurli.dmg", { state: "new" }), asset("Hurli.dmg", { browser_download_url: "javascript:alert(1)" }), asset("Hurli.dmg", { browser_download_url: "https://github.com/other/app/releases/download/v1/Hurli.dmg" })], repositoryUrl), []);
  assert.deepEqual(installers(null, repositoryUrl), []);
});
