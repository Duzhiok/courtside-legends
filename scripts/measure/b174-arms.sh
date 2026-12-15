#!/usr/bin/env bash
# B174: run one arm of b174-lineup-games.mjs in a scratch worktree whose ONLY difference from HEAD is js/engine/chemistry.js.
# usage: scripts/measure/b174-arms.sh <armName> <path-to-chemistry.js-for-that-arm|-> [lineups] [games] [seasons]
#   "-" = HEAD's own chemistry.js (the baseline arm). Never commits anything. Output: $B174_OUT (default /tmp/b174-v1v4).
set -euo pipefail
name="$1"; chem="$2"; n="${3:-300}"; g="${4:-6}"; s="${5:-2}"
root="$(git rev-parse --show-toplevel)"
wt="/tmp/b174-wt-$name"
rm -rf "$wt"; git -C "$root" worktree add -q --detach "$wt" HEAD
trap 'git -C "$root" worktree remove --force "$wt" >/dev/null 2>&1 || true' EXIT
cp "$root/scripts/measure/b174-lineup-games.mjs" "$wt/scripts/measure/"
if [ "$chem" != "-" ]; then cp "$chem" "$wt/js/engine/chemistry.js"; fi
git -C "$wt" diff --stat -- js | tail -2
(cd "$wt" && node scripts/measure/b174-lineup-games.mjs arm "$name" "$n" "$g" "$s")
