#!/bin/bash
set -euo pipefail

if [[ "$(uname -sm)" != 'Darwin arm64' || $# != 2 || ! "$1" =~ ^(mac-(sync-)?|sync-)v[0-9]+\.[0-9]+\.[0-9]+$ ]]; then
  echo "Usage on Apple Silicon: bash $0 mac-vX.Y.Z|mac-sync-vX.Y.Z|sync-vX.Y.Z /path/to/output" >&2
  exit 2
fi

root=$(git -C "$(dirname "$0")" rev-parse --show-toplevel)
export GITHUB_REF_NAME="$1"
ref="refs/tags/$GITHUB_REF_NAME"
git -C "$root" merge-base --is-ancestor "$ref" refs/remotes/origin/mac
if [[ "$GITHUB_REF_NAME" == sync-v* ]]; then
  git -C "$root" merge-base --is-ancestor "$ref" refs/remotes/origin/main
fi
version="${GITHUB_REF_NAME##*v}"
mkdir -p "$2"
output=$(cd "$2" && pwd)
if [[ -e "$output/cTunes_${version}_aarch64.dmg" || -e "$output/cTunes_${version}_x64.dmg" ]]; then
  echo "Use an output directory without existing DMGs for this version." >&2
  exit 2
fi

scratch=$(mktemp -d)
mountpoint="$scratch/mounted"
trap 'if mount | grep -Fq " on $mountpoint ("; then hdiutil detach "$mountpoint" -quiet; fi; rm -rf "$scratch"' EXIT
mkdir "$scratch/source" "$mountpoint"
git -C "$root" archive "$ref" | tar -xf - -C "$scratch/source"
cd "$scratch/source"

export CARGO_TARGET_DIR="$root/src-tauri/target"
export CARGO_BUILD_JOBS=1 GOMAXPROCS=2 RAYON_NUM_THREADS=1 CARGO_PROFILE_TEST_DEBUG=0
export APPLE_SIGNING_IDENTITY="${APPLE_SIGNING_IDENTITY:--}"

node "$root/.github/scripts/set-macos-version.mjs"
nice -n 15 npm ci
nice -n 15 npm run lint
nice -n 15 npm test -- --test-concurrency=2
nice -n 15 /usr/bin/time -l npm run test:rust

for target in aarch64-apple-darwin x86_64-apple-darwin; do
  case "$target" in
    aarch64-*) suffix=aarch64; arch=arm64 ;;
    x86_64-*) suffix=x64; arch=x86_64 ;;
  esac
  name="cTunes_${version}_${suffix}.dmg"
  dmg="$CARGO_TARGET_DIR/$target/release/bundle/dmg/$name"
  rm -f "$dmg"
  nice -n 15 /usr/bin/time -l npm exec -- tauri build --target "$target" --bundles app,dmg
  hdiutil verify "$dmg"
  hdiutil attach "$dmg" -readonly -nobrowse -mountpoint "$mountpoint" -quiet
  app="$mountpoint/cTunes.app"
  codesign --verify --deep --strict "$app"
  executable=$(/usr/libexec/PlistBuddy -c 'Print CFBundleExecutable' "$app/Contents/Info.plist")
  [[ "$(/usr/libexec/PlistBuddy -c 'Print CFBundleShortVersionString' "$app/Contents/Info.plist")" == "$version" ]]
  [[ "$(lipo -archs "$app/Contents/MacOS/$executable")" == "$arch" ]]
  hdiutil detach "$mountpoint" -quiet
  cp "$dmg" "$scratch/$name"
done

mv "$scratch/cTunes_${version}_aarch64.dmg" "$scratch/cTunes_${version}_x64.dmg" "$output/"
