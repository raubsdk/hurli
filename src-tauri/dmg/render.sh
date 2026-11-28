#!/usr/bin/env bash
# Render background.html to a 1x+2x TIFF so Finder shows it sharp on Retina.
set -euo pipefail
cd "$(dirname "$0")"
chrome="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
tmp=$(mktemp -d)
for s in 1 2; do
  "$chrome" --headless --disable-gpu --hide-scrollbars --window-size=768,512 \
    --force-device-scale-factor=$s --screenshot="$tmp/bg$s.png" "file://$PWD/background.html" 2>/dev/null
done
tiffutil -cathidpicheck "$tmp/bg1.png" "$tmp/bg2.png" -out background.tiff
rm -rf "$tmp"
