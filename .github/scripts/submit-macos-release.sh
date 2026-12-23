#!/bin/bash
set -euo pipefail

if [[ $# -lt 2 || $# -gt 3 || ! "$1" =~ ^(mac-(sync-)?|sync-)v[0-9]+\.[0-9]+\.[0-9]+$ ]]; then
  echo "Usage: bash $0 mac-vX.Y.Z|mac-sync-vX.Y.Z|sync-vX.Y.Z /path/to/dmgs [macos-release-notes.md]" >&2
  exit 2
fi

repo=Bocchlchan/netease-player
source_tag="$1"
version="${source_tag##*v}"
root=$(git -C "$(dirname "$0")" rev-parse --show-toplevel)
if [[ "$source_tag" == sync-v* ]]; then
  [[ $# == 2 ]]
  git -C "$root" fetch origin main mac
else
  git -C "$root" fetch origin mac "refs/tags/$source_tag:refs/tags/$source_tag"
fi
commit=$(git -C "$root" rev-parse "refs/tags/$source_tag^{commit}")
git -C "$root" merge-base --is-ancestor "$commit" refs/remotes/origin/mac
arm="$2/cTunes_${version}_aarch64.dmg"
intel="$2/cTunes_${version}_x64.dmg"
[[ -s "$arm" && -s "$intel" ]]
if [[ $# == 3 ]]; then
  [[ -s "$3" ]]
fi

if [[ "$source_tag" == sync-v* ]]; then
  git -C "$root" merge-base --is-ancestor "$commit" refs/remotes/origin/main
  tag="v$version"
  if draft=$(gh release view "$tag" --repo "$repo" --json body,isDraft,targetCommitish,assets 2>/dev/null); then
    jq -e --arg tag "$source_tag" --arg commit "$commit" '
      .isDraft and .body == $tag and .targetCommitish == $commit
    ' <<< "$draft" > /dev/null
    for dmg in "$arm" "$intel"; do
      if ! jq -e --arg name "${dmg##*/}" '
        any(.assets[]; .name == $name and .state == "uploaded")
      ' <<< "$draft" > /dev/null; then
        gh release upload "$tag" "$dmg" --clobber --repo "$repo"
      fi
    done
  else
    gh release create "$tag" "$arm" "$intel" --repo "$repo" --draft --target "$commit" \
      --title "cTunes $tag" --notes "$source_tag"
  fi
  git -C "$root" push origin "refs/tags/$source_tag"
  exit
fi

transfer_tag="mac-transfer-$(uuidgen | tr '[:upper:]' '[:lower:]')"
transfer_id=$(gh api --method POST "repos/$repo/releases" \
  -f tag_name="$transfer_tag" -f target_commitish="$commit" \
  -f name="macOS transfer for $source_tag" -f body="$source_tag" -F draft=true --jq .id)
echo "Transfer draft: $transfer_id"

for dmg in "$arm" "$intel"; do
  gh api --method POST "https://uploads.github.com/repos/$repo/releases/$transfer_id/assets?name=${dmg##*/}" \
    -H 'Content-Type: application/x-apple-diskimage' --input "$dmg" --jq .name
done
if [[ $# == 3 ]]; then
  gh api --method POST "https://uploads.github.com/repos/$repo/releases/$transfer_id/assets?name=macos-release-notes.md" \
    -H 'Content-Type: text/markdown' --input "$3" --jq .name
fi

gh workflow run publish-macos.yml --repo "$repo" --ref mac -f source_tag="$source_tag" -f transfer_id="$transfer_id"
