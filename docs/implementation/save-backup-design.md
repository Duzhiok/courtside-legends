# B197 — full backup and restore (phase 1, P0-1)

> Owner ruling 2026-12-04: save safety comes first; a player who cleared the browser cache must not lose dozens of hours. Full backup, not just
> the current career; validate before overwrite; back up what is overwritten; do not wait for Supabase.

## 1. What a backup holds

One JSON file with the **raw bytes** of every *progress* key. The authoritative list is `js/data/backupManifest.js`; every storage key the
game uses is classified there as one of:

| kind | meaning | exported | on import |
|---|---|---|---|
| progress | what the player earned: accounts (cards, gold, training, hosted league, Academy, legends), root save (Reborn, Career, story, coach), My Team season, challenge archive, guest data, network data, the game in progress, save ownership | yes | replaced |
| preference | language, arena look, tips, participation mode, experiments, audio | no | left alone |
| secret | every `cls_cloud_*` key (sign-in session, config, links, sync state) | **never** | never touched |
| internal | caches, diagnostics, write-ahead copies | no | `cls_root_v3_tmp` and `cls_root_v3_backup` are **removed** |

Why the two internal keys are removed: a leftover write-ahead or migration copy of the old root could be "recovered" by the next boot and
resurrect the old career over the restored one (saveRoot clears the same two keys when a career is deleted).

**Nothing can fall out of the backup silently.** `tests/backupManifest.test.js` scans `js/` for storage keys (constants named `*KEY*`/`*PREFIX*`,
and literal `getItem/setItem/removeItem` arguments) and fails on any key the manifest does not classify, on any `cls_cloud_*` that is not a
secret, and on dead manifest entries. (That scan's first version missed `PLAYERS3D_STORAGE_KEY` because its pattern had no digits in names; the
dead-entry check caught the hole.)

## 2. Validate before a byte is written (`inspectBackup`)

Refused (`errors`): not JSON; wrong `format`; `formatVersion` newer than this build; empty; checksum mismatch (damaged / edited / truncated);
**any key that is not a progress key** (so a file can never write a cloud token, a preference or an unknown key, even if its checksum was
recomputed); non-string entries; account store invalid, duplicate ids, or newer than this build; root save rejected by the game's own
`validateRoot(migrateRoot(...))` (or newer); ownership map invalid.

Warned, not blocking (`warnings`): the career's owner / the active account / some saves' owners are not in the backup (a deleted account
legitimately leaves an unassociated save); older save format (the game upgrades it on load).

The checksum is cyrb53 over the sorted entries: it catches damage, it is not a security hash (kept synchronous so it also works on plain http,
where `crypto.subtle` is unavailable).

## 3. Restore is all-or-nothing (`restoreBackup`)

Snapshot the current progress keys (+ the two internal keys) -> remove keys the backup lacks -> write -> **read every key back** -> on any failure
(quota, a storage that silently drops a write) roll everything back and report the stage. Only after success is `isRestoring()` armed.
The bytes written are the saved bytes; an older-format root is migrated by the game later, never rewritten here.

## 4. The player's path (My World -> "Saves & data")

- A **"Back up your progress" entry at the top** of My World (the panel itself sits 2.7-3.6 screens down; measured) scrolls to it.
- **Export** = one file, `courtside-legends-backup-<timestamp>.json`.
- **Import** is three visible steps: choose a file (nothing is written; the panel shows what is inside, when it was exported, and **what on this
  device would be gone**) -> **Step 1: save my current data first** (downloads it as `...-before-import-...`; a browser can block downloads,
  so the player sees it happen and there is no overwrite button until then; an empty device skips this) -> **Step 2: confirm**, then the page reloads.
- Every word that comes from a file goes through `html```; a hostile account name cannot become markup (tested).

## 5. Verification

- `tests/backup.test.js` (11): collection, round trip, every refusal, ownership warnings, rollback on quota, read-back mismatch, guard timing,
  raw-byte restore, summary, losses, checksum. 9 mutations (allow-list, checksum, stale-key removal, stale tmp/backup removal, read-back, rollback,
  guard timing, root validation, ownership warning) each turn a test red.
- `tests/backupManifest.test.js` (5); `tests/backupPanel.test.js` (7: escaping, step order, losses, English has no CJK / full-width marks, every
  validator code has a message in both languages).
- Browser: `scripts/qa/backup-restore.mjs` (EN/ZH x phone/desktop) — real export download, a Reborn career 3 games ahead, import of the older
  backup, reload: back to the backup's 1 game, preferences kept, no stale tmp, the career plays on; a damaged file, a non-backup and a forged
  file naming a cloud token are refused and change nothing; entry near the top; 44px buttons; no overflow; **WCAG AA on every visible word**.
  `scripts/qa/backup-restore-career.mjs`: import over a real Career held in memory.
- Screenshot review found, and the contrast check now guards: the sub-heading was 1.10:1 (arena.css paints `h4` light; the panel is a light
  card); "1 games"; the panel was too deep in the page.

## 6. Known gap (honest)

`app.js`'s `beforeunload` hook saves the in-memory state (`autosaveCareer()` / `saveProgress()`), which after a restore would overwrite it. A
`if (isRestoring()) return;` gate was added. **It is not reproducible in a browser, in any flow I could construct.** Removing it leaves all three
QA scripts green:

| flow in memory when importing | why the unload hook stays silent |
|---|---|
| Reborn career | Reborn saves when a game ends, not on unload (`backup-restore.mjs`) |
| league Career | saved when it changes; `unloadAction` only returns `career` for `state.career.kind === "career"` (`backup-restore-career.mjs`) |
| paused live game, left with "save and go home" | the flow is retired (B162), so `unloadAction` returns null (`backup-restore-live.mjs`) |

What is left: a **Gold Challenge held in memory** (`state.career.kind === "career"`) while the player is on the home page. I did not build that
flow. The gate stays because it costs one line and its absence would be silent data loss in that one case, but it is reasoning, not evidence.
(It also returns before `e.preventDefault()`, which would suppress a "Leave site?" box if a running match were in memory. Also unproven:
`backup-restore-live.mjs` counts 0 prompts, but it counts 0 with the gate removed too.)

Other limits: localStorage only (IndexedDB holds the roster cache and feedback attachments: re-creatable / not progress); a backup is not
encrypted; cross-device restore of another player's backup is allowed by design (it is the player's file).
