# Repository safety checks

The tracked hooks and the **Repo safety** step in the existing **Tests** workflow
run the same Node checker. Use Node 22 (the CI version) and Git. The safety checker
needs no `npm install`, but the **pre-push hook also runs `npm run lint`** (same
`--max-warnings 2` cap as CI), so run `npm install` once. A lint failure, or a
missing eslint, blocks the push. The full test suite is deliberately not run on
push; CI remains the independent check.

## Activate locally

In an independent clone, inspect the existing hook setting first. If you already
have custom hooks, integrate these checks rather than overwriting them.

```sh
git config --show-origin --get core.hooksPath
git config --local core.hooksPath .githooks
node scripts/dev/repo-safety.mjs staged
```

**In a linked worktree, `--local` changes shared repository configuration.** To
try the hooks without altering any config, pass the option on each Git command
(e.g. `git -c core.hooksPath=.githooks commit` or
`git -c core.hooksPath=.githooks push`). To check just the index without either
activating hooks or creating a commit, run the Node command above. Keep the
tracked hook files executable.

## What gets blocked

- **Commit:** an unmerged index, or a staged snapshot that violates any of the
  rules below. The checker reads Git's index, not unstaged or untracked files.
  For a resolved merge, it checks against `HEAD` and `MERGE_HEAD`.
- **Push:** an unmerged index, a bad outgoing commit (even if a later commit
  fixes it), or loss relative to the destination's previous tip, including on a
  force update. New refs check commits not reachable from the remote's default
  `HEAD`; a remote without a `HEAD` has no published baseline. A ref deletion
  sends no new commit and is outside the content checks.
- **CI:** the push range and the GitHub PR test merge plus its incoming commits.
  New non-default refs use the default branch as the published baseline. CI has
  no local unmerged index; GitHub cannot produce a PR test merge until merge
  conflicts are resolved. Configure branch protection to require the **test** job
  if CI must prevent merging; a push workflow can report a bad direct push but
  cannot retroactively reject it.

Snapshot rules:

1. No conflict-marker lines in tracked text files, including diff3 markers.
2. No new duplicate `B<number>` IDs in the first Markdown table column of
   `docs/BACKLOG.md`, and no lost IDs. An inherited duplicate count can stay the
   same or decrease, but not grow. This covers the existing B125/B170 duplicates
   without editing the board. Merge commits must keep IDs from both parents.
3. No deleted or rewritten nonblank lines in `docs/AGENT_CHAT.md`. Additions and
   reordering are allowed, but each parent's count of each exact line must be
   preserved. Renaming or deleting either protected file is also rejected.
   Intentional archival or rewrites require an explicit owner-reviewed policy
   change; the checker does not infer that an archive makes a deletion safe.

Resolve the reported paths, restore missing IDs or chat lines from the parent(s),
then re-stage and rerun the check. If an outgoing commit is bad, fix the commit
itself rather than adding a later repair. If a base object is missing, fetch the
relevant history and retry. Missing objects, shallow history in range checks,
and unexpected Git failures fail the check rather than silently skipping it.

Run the isolated Git fixtures with `node --test tests/repoSafety.test.js` (also
included in `npm test`). They use temporary repositories and local bare remotes;
they do not change the working repository's Git configuration or refs.
