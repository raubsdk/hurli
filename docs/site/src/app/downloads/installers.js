const kinds = [
  ["dmg", "macOS", "DMG"],
  ["exe", "Windows", "EXE"],
  ["msi", "Windows", "MSI"],
  ["appimage", "Linux", "AppImage"],
  ["deb", "Linux", "DEB"],
  ["rpm", "Linux", "RPM"],
];

function arch(name, platform) {
  if (/universal/.test(name)) return "Universal";
  if (/aarch64|arm64/.test(name)) return platform === "macOS" ? "Apple Silicon" : "ARM64";
  if (/x64|x86_64|amd64/.test(name)) return platform === "macOS" ? "Intel" : "x64";
  if (/i686|x86/.test(name)) return "x86";
  return null;
}

export function installers(assets, repositoryUrl) {
  if (!Array.isArray(assets)) return [];
  const downloadPrefix = `${repositoryUrl}/releases/download/`;
  return assets.flatMap((asset) => {
    if (!asset || asset.state !== "uploaded" || typeof asset.name !== "string" ||
        typeof asset.browser_download_url !== "string" || !asset.browser_download_url.startsWith(downloadPrefix)) return [];
    const name = asset.name.toLowerCase();
    const order = kinds.findIndex(([extension]) => name.endsWith(`.${extension}`));
    if (order < 0) return [];
    const [, platform, kind] = kinds[order];
    const label = [kind, arch(name, platform)].filter(Boolean).join(" · ");
    return [{ name: asset.name, url: asset.browser_download_url, platform, label, order }];
  }).sort((a, b) => a.order - b.order);
}
