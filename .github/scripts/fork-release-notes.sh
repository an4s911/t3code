#!/usr/bin/env bash
# Release notes for a Barmaja build: fork changes since the previous release,
# then upstream's notes when the upstream base moved.
# Usage: fork-release-notes.sh <version> <commit>
# Needs upstream nightly tags and this repo's release tags fetched, and GH_TOKEN for gh.
set -euo pipefail

version="$1"
head="$2"
base="v${version%.anas.*}"

prev="$(git tag -l 'v*.anas.*' | grep -vx "v$version" | sort -V | tail -1 || true)"
prev_base="${prev%.anas.*}"

# Only user-facing commits (feat, fix, perf), without their type prefix.
subjects() {
  git log --no-merges --format='%s' "$1" |
    grep -E '^(feat|fix|perf)(\([^)]*\))?!?: ' |
    sed -E 's/^[a-z]+(\([^)]*\))?!?: //; s/ \[skip ci\]$//; s/^./\U&/' || true
}

current="$(subjects "$base..$head")"
previous=""
if [[ -n "$prev" ]]; then
  previous="$(subjects "$prev_base..$prev")"
fi
new_changes="$(comm -23 <(printf '%s\n' "$current" | sort -u) <(printf '%s\n' "$previous" | sort -u) | sed '/^$/d')"

echo "**Barmaja $version** · based on upstream \`$base\`"
echo
echo "### Barmaja changes"
echo
if [[ -n "$new_changes" ]]; then
  # Keep the commit order of the branch.
  while IFS= read -r subject; do
    grep -qxF "$subject" <<<"$new_changes" && echo "- $subject"
  done <<<"$(subjects "$base..$head" | tac)"
else
  echo "- No fork changes since the previous release."
fi

if [[ -z "$prev" || "$base" != "$prev_base" ]]; then
  echo
  echo "### Upstream changes in \`$base\`"
  echo
  if upstream="$(gh release view "$base" -R pingdotgg/t3code --json body -q .body 2>/dev/null)" && [[ -n "$upstream" ]]; then
    printf '%s\n' "$upstream"
  else
    echo "See https://github.com/pingdotgg/t3code/releases/tag/$base"
  fi
fi

echo
echo "---"
echo "Barmaja is an unofficial fork based on the T3 Code source code. It is not affiliated with, endorsed by, or maintained by T3 Tools, Inc. Built from \`$head\`. See [what's different from upstream](https://github.com/an4s911/t3code/blob/anas/.github/FORK_CHANGES.md)."
