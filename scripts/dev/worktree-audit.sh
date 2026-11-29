#!/usr/bin/env bash
# READ-ONLY audit of every git worktree of this repo: which exist, which branch, and how many tracked files are deleted / modified and
# how many uncommitted files are untracked. A worktree marked DIRTY holds somebody's unsaved work: never clean, reset or remove it.
# It runs no command that changes anything (only `git status` and `git rev-list`). Usage: scripts/dev/worktree-audit.sh
set -u
here="$(git rev-parse --show-toplevel)" || { echo "not inside a git repo"; exit 1; }
git -C "$here" fetch -q origin 2>/dev/null || echo "(fetch failed: ahead/behind below may be stale)"
printf '%-26s %-30s %7s %8s %9s %s\n' WORKTREE BRANCH DELETED MODIFIED UNTRACKED STATE
git -C "$here" worktree list --porcelain | awk '/^worktree /{print $2}' | while read -r wt; do
  if [ ! -d "$wt" ]; then printf '%-26s %-30s %s\n' "$(basename "$wt")" "-" "MISSING (registered but the directory is gone)"; continue; fi
  branch="$(git -C "$wt" branch --show-current 2>/dev/null)"; branch="${branch:-detached}"
  status="$(git -C "$wt" status --porcelain 2>/dev/null)"
  deleted="$(printf '%s\n' "$status" | grep -cE '^( D|D )')"
  modified="$(printf '%s\n' "$status" | grep -cE '^( M|M |MM|A |AM)')"
  untracked="$(printf '%s\n' "$status" | grep -c '^??')"
  unpushed="$(git -C "$wt" rev-list --count origin/main..HEAD 2>/dev/null || echo '?')"
  state="clean"
  [ "$deleted" -gt 0 ] && state="DELETED-TRACKED-FILES (restore with: git -C $wt checkout -- .)"
  [ "$modified" -gt 0 ] || [ "$untracked" -gt 0 ] && [ "$deleted" -eq 0 ] && state="DIRTY: unsaved work, do not clean"
  printf '%-26s %-30s %7s %8s %9s %s (%s commits not on origin/main)\n' "$(basename "$wt")" "$branch" "$deleted" "$modified" "$untracked" "$state" "$unpushed"
done
