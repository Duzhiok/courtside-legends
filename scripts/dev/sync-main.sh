#!/usr/bin/env bash
# Bring THIS worktree up to date with origin/main, and STOP at the first thing that goes wrong. Replaces the fragile
# `cd x && git fetch && git rebase origin/main | tail -1 && <next command>` chains: a pipe into `tail` hides a failed rebase's exit code,
# and a failed `cd` lets the next command run in the wrong directory.
# Refuses to run in a worktree with uncommitted changes (a rebase would stash or fail around someone's unsaved work).
# Usage (from inside the worktree): scripts/dev/sync-main.sh   - prints the new HEAD, or the reason it stopped (non-zero exit).
set -euo pipefail
root="$(git rev-parse --show-toplevel)"
cd "$root"
if [ -n "$(git status --porcelain)" ]; then
  echo "STOP: $root has uncommitted changes. Commit or stash them yourself first; this script never touches them." >&2
  exit 2
fi
git fetch origin
if ! git rebase origin/main; then
  echo "STOP: the rebase hit a conflict in $root. Nothing was pushed. Resolve it or run: git rebase --abort" >&2
  exit 3
fi
echo "ok: $(git log --oneline -1)"
git status -sb | head -1
