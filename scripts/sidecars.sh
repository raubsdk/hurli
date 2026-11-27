#!/usr/bin/env bash
# Stage the pinned Hurl engines and tree-sitter-hurl grammar, verifying upstream SHA-256 digests.
# Usage: scripts/sidecars.sh [target ...]   (default: this machine's Rust host target)
# Targets: aarch64-apple-darwin x86_64-apple-darwin universal-apple-darwin
#          x86_64-unknown-linux-gnu aarch64-unknown-linux-gnu x86_64-pc-windows-msvc
set -euo pipefail

HURL=8.1.0
GRAMMAR=v1.8.0
ROOT=$(cd "$(dirname "$0")/.." && pwd)
BIN=$ROOT/src-tauri/binaries
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT

# Digests from the GitHub release asset metadata. Update them together with the versions above.
digest() {
  case $1 in
    aarch64-apple-darwin) echo f5c6bf73172779e9d22b87249727d1c0ac232137f07df0c7d73b3ec4bcaa9f3b ;;
    x86_64-apple-darwin) echo 54b1101ab2a8912b9ec5730981ed59900dc4d9de3cdd8bdd2d457df5258b961e ;;
    aarch64-unknown-linux-gnu) echo 33c39409d4a24febb91d3766d3a5cb4074b7b86ad89d612f26fa35ab5e8cec79 ;;
    x86_64-unknown-linux-gnu) echo b497e7ab328100c507f1f3323ebe7cc5990d831ae4f9473b74d40b02971da4ca ;;
    x86_64-pc-windows-msvc) echo dd4eb70d966f37f872d5df9be3926ea18d97e9a93f216cd0875bf0db447d7798 ;;
    tree-sitter-hurl.wasm) echo 5c92d8449e95f024470de90ff116174dc977661d55ee584e10fb6a00960c8048 ;;
    *) echo "Unsupported target: $1" >&2; return 1 ;;
  esac
}

fetch() { # url digest-key dest
  local want got
  want=$(digest "$2")
  curl -fsSL --retry 3 -o "$3" "$1"
  got=$( (sha256sum "$3" 2>/dev/null || shasum -a 256 "$3") | cut -d' ' -f1)
  [ "$got" = "$want" ] || { echo "SHA-256 mismatch for $1" >&2; exit 1; }
}

stage() { # target
  local t=$1 dir=$TMP/$1
  mkdir -p "$dir" "$BIN"
  if [[ $t == *windows* ]]; then
    fetch "https://github.com/Orange-OpenSource/hurl/releases/download/$HURL/hurl-$HURL-$t.zip" "$t" "$dir/hurl.zip"
    unzip -qo "$dir/hurl.zip" -d "$dir"
    for b in hurl hurlfmt; do cp "$dir/$b.exe" "$BIN/$b-$t.exe"; done
    # hurl.exe loads these from its own folder; tauri.windows.conf.json installs them beside it.
    mkdir -p "$BIN/windows"
    cp "$dir"/*.dll "$BIN/windows/"
  else
    fetch "https://github.com/Orange-OpenSource/hurl/releases/download/$HURL/hurl-$HURL-$t.tar.gz" "$t" "$dir/hurl.tar.gz"
    tar -xzf "$dir/hurl.tar.gz" -C "$dir"
    for b in hurl hurlfmt; do cp "$dir/hurl-$HURL-$t/bin/$b" "$BIN/$b-$t" && chmod +x "$BIN/$b-$t"; done
  fi
  echo "Staged hurl $HURL for $t"
}

if (($#)); then targets=("$@"); else targets=("$(rustc -vV | sed -n 's/^host: //p')"); fi

for t in "${targets[@]}"; do
  if [[ $t == universal-apple-darwin ]]; then
    stage aarch64-apple-darwin
    stage x86_64-apple-darwin
    for b in hurl hurlfmt; do
      lipo -create -output "$BIN/$b-$t" "$BIN/$b-aarch64-apple-darwin" "$BIN/$b-x86_64-apple-darwin"
    done
    echo "Staged hurl $HURL for $t"
  else
    stage "$t"
  fi
done

fetch "https://github.com/pfeiferj/tree-sitter-hurl/releases/download/$GRAMMAR/tree-sitter-hurl.wasm" \
  tree-sitter-hurl.wasm "$TMP/tree-sitter-hurl.wasm"
mv "$TMP/tree-sitter-hurl.wasm" "$ROOT/src/app/Editor/vendor/tree-sitter-hurl.wasm"
echo "Staged tree-sitter-hurl $GRAMMAR"
