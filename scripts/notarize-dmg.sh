#!/usr/bin/env bash
# Notarize and staple every built DMG that isn't stapled yet. Tauri notarizes only the .app inside.
# Needs APPLE_API_KEY_PATH, APPLE_API_KEY and APPLE_API_ISSUER (task loads them from .env).
set -euo pipefail
cd "$(dirname "$0")/../src-tauri/target"
shopt -s nullglob

for dmg in release/bundle/dmg/*.dmg */release/bundle/dmg/*.dmg; do
  xcrun stapler validate -q "$dmg" 2>/dev/null && continue
  echo "Notarizing $dmg"
  xcrun notarytool submit "$dmg" --wait \
    --key "$APPLE_API_KEY_PATH" --key-id "$APPLE_API_KEY" --issuer "$APPLE_API_ISSUER"
  # Fails unless Apple accepted the submission.
  xcrun stapler staple "$dmg"
done
