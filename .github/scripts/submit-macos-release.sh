#!/bin/bash
set -euo pipefail

if [[ $# != 2 || ! "$1" =~ ^(mac-(sync-)?|sync-)v[0-9]+\.[0-9]+\.[0-9]+$ ]]; then
  echo "Usage: bash $0 mac-vX.Y.Z|mac-sync-vX.Y.Z|sync-vX.Y.Z /path/to/dmgs" >&2
  exit 2
fi

repo=Bocchlchan/netease-player
source_tag="$1"
version="${source_tag##*v}"
root=$(git -C "$(dirname "$0")" rev-parse --show-toplevel)
if [[ "$source_tag" == sync-v* ]]; then
  git -C "$root" fetch origin main mac
else
  git -C "$root" fetch origin mac "refs/tags/$source_tag:refs/tags/$source_tag"
fi
commit=$(git -C "$root" rev-parse "refs/tags/$source_tag^{commit}")
mac_commit="$commit"
arm="$2/cTunes_${version}_aarch64.dmg"
intel="$2/cTunes_${version}_x64.dmg"
[[ -s "$arm" && -s "$intel" ]]

if [[ "$source_tag" == sync-v* ]]; then
  git -C "$root" merge-base --is-ancestor "$commit" refs/remotes/origin/mac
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

git -C "$root" merge-base --is-ancestor "$mac_commit" refs/remotes/origin/mac

transfer_ref="release-assets-v${version}-$(uuidgen | tr '[:upper:]' '[:lower:]' | tr -d '-')"
transfer_root=$(mktemp -d)
worktree="$transfer_root/source"
cleanup() {
  git -C "$root" worktree remove --force "$worktree" >/dev/null 2>&1 || true
  rmdir "$transfer_root" 2>/dev/null || true
}
trap cleanup EXIT

git -C "$root" worktree add --detach "$worktree" "$commit"
git -C "$worktree" switch -c "$transfer_ref"
mkdir "$worktree/release"
cp "$arm" "$intel" "$worktree/release/"
git -C "$worktree" add -f -- "release/${arm##*/}" "release/${intel##*/}"
git -C "$worktree" -c user.name='cTunes release transfer' \
  -c user.email='release@local.invalid' commit -m 'build: stage macOS release installers'
git -C "$worktree" -c http.version=HTTP/1.1 push origin "$transfer_ref"

if ! gh workflow run release.yml --repo "$repo" --ref mac \
  -f source_tag="$source_tag" -f asset_ref="$transfer_ref"; then
  gh api --method DELETE "repos/$repo/git/refs/heads/$transfer_ref" || true
  exit 1
fi
