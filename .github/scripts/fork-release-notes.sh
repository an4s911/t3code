#!/usr/bin/env bash
# Release notes for a Barmaja build, in upstream's format (scripts/generate-release-notes.ts):
# header, Barmaja highlights, upstream's summary for each nightly it moves past,
# then both full lists folded in one <details> (the app shows only what is above it).
# A commit becomes a highlight through a trailer: `Release-note: Short name | One sentence.`
# A feat commit without one is listed by its subject.
# Usage: fork-release-notes.sh <version> <commit>
# Needs upstream nightly tags and this repo's release tags fetched.
set -euo pipefail

version="$1"
head="$2"
base="v${version%.anas.*}"
repo="${GITHUB_REPOSITORY:-an4s911/t3code}"

prev="$(git tag -l 'v*.anas.*' | grep -vxF "v$version" | sort -V | tail -1 || true)"
prev_base="${prev%.anas.*}"

# subject<US>author<US>short sha<US>release note, oldest first.
commits() {
  git log --reverse --no-merges \
    --format='%s%x1f%an%x1f%h%x1f%(trailers:key=Release-note,valueonly,separator=%x20)' "$1"
}

current="$(commits "$base..$head")"
previous_subjects=""
if [[ -n "$prev" ]]; then
  previous_subjects="$(commits "$prev_base..$prev" | cut -d$'\x1f' -f1)"
fi

highlights=()
changelog=()
authors=()
changes=0
fixes=0
perfs=0
while IFS=$'\x1f' read -r subject author sha note; do
  [[ -z "$subject" ]] && continue
  grep -qxF "$subject" <<<"$previous_subjects" && continue
  changelog+=("* ${subject% \[skip ci\]} by $author in [\`$sha\`](https://github.com/$repo/commit/$sha)")
  type="$(sed -nE 's/^([a-z]+)(\([^)]*\))?!?: .*/\1/p' <<<"$subject")"
  [[ "$type" == feat || "$type" == fix || "$type" == perf ]] || continue
  changes=$((changes + 1))
  grep -qxF "$author" <<<"$(printf '%s\n' "${authors[@]:-}")" || authors+=("$author")
  if [[ -n "$note" ]]; then
    label="${note%%|*}"
    detail="${note#*|}"
    label="$(sed -E 's/^ +| +$//g; s/\.$//' <<<"$label")"
    detail="$(sed -E 's/^ +| +$//g' <<<"$detail")"
    highlights+=("- **$label.** $detail")
  elif [[ "$type" == feat ]]; then
    label="$(sed -E 's/^[a-z]+(\([^)]*\))?!?: //; s/^./\U&/; s/\.$//' <<<"$subject")"
    highlights+=("- **$label.**")
  elif [[ "$type" == fix ]]; then
    fixes=$((fixes + 1))
  else
    perfs=$((perfs + 1))
  fi
done <<<"$current"

plural() { if [[ "$1" == 1 ]]; then echo "$1 $2"; else echo "$1 $2s"; fi; }

upstream_link() { echo "[$1](https://github.com/pingdotgg/t3code/releases/tag/$1)"; }
upstream="$(upstream_link "$base")"

# Upstream nightlies this release moves past, newest first: (prev_base, base].
upstream_tags=()
if [[ -n "$prev" && "$base" != "$prev_base" ]]; then
  while read -r tag; do
    [[ -n "$tag" ]] && upstream_tags+=("$tag")
  done < <(git tag -l 'v*-nightly.*' | grep -v '\.anas\.' | sort -rV |
    awk -v base="$base" -v prev="$prev_base" '$0 == base { on = 1 } $0 == prev { exit } on')
elif [[ -z "$prev" ]]; then
  upstream_tags=("$base")
fi

# Upstream's summary is everything above its "Full changelog" fold. Its full list is
# linked, not copied: it @mentions contributors, which would notify them from this fork.
upstream_summaries=""
for tag in "${upstream_tags[@]}"; do
  body="$(gh release view "$tag" -R pingdotgg/t3code --json body -q .body 2>/dev/null || true)"
  if [[ -n "$body" ]]; then
    upstream_summaries+="$(awk '/<details>/ { exit } { print }' <<<"$body" | sed -E 's/@([A-Za-z0-9-]+)/\1/g')"$'\n\n'
  else
    upstream_summaries+="**$tag** · see $(upstream_link "$tag")"$'\n\n'
  fi
done

echo "**v$version** · $(plural "$changes" change) from $(plural "${#authors[@]}" contributor) · based on upstream $upstream"
echo
echo "## Barmaja changes"
echo

remaining=$((fixes + perfs))
kind=""
if ((remaining > 0)); then
  if ((perfs == 0)); then
    kind="$( ((fixes == 1)) && echo "bug fix" || echo "bug fixes")"
  elif ((fixes == 0)); then
    kind="$( ((perfs == 1)) && echo "performance improvement" || echo "performance improvements")"
  else
    kind="bug fixes and performance improvements"
  fi
fi

if ((${#highlights[@]} > 0)); then
  printf '%s\n' "${highlights[@]:0:7}"
  if ((remaining > 0)); then printf '\n**Plus %s more %s.**\n' "$remaining" "$kind"; fi
elif ((remaining > 0)); then
  echo "**$remaining $kind.**"
else
  echo "No Barmaja changes in this release."
fi
echo

if [[ -n "$upstream_summaries" ]]; then
  echo "## Upstream changes"
  echo
  printf '%s' "$upstream_summaries"
fi

echo "<details>"
echo "<summary>Full changelog</summary>"
echo
echo "### Barmaja"
echo
if ((${#changelog[@]} > 0)); then
  printf '%s\n' "${changelog[@]}"
else
  echo "No fork commits since the previous release."
fi
echo
for tag in "${upstream_tags[@]}"; do
  echo "Upstream changes: $(upstream_link "$tag")"
done
echo
echo "</details>"
echo
echo "Barmaja is an unofficial fork based on the T3 Code source code. It is not affiliated with, endorsed by, or maintained by T3 Tools, Inc. See [what's different from upstream](https://github.com/$repo/blob/anas/.github/FORK_CHANGES.md)."
