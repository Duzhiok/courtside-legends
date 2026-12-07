# B230 — "one mode, one save": data-safety audit (read-only, 2026-12-07, Code Puppy)

Owner decision: every game mode keeps ONE save (in progress or finished); finished runs keep only the latest result; account collection, gold, achievements,
retired legends and honours are not part of a save and must survive an overwrite. This audit is what the code actually does today. Nothing was changed.

## Where progress really lives (backupManifest.js is the authority; a test fails when a key is missing from it)

| key | holds | notes |
|---|---|---|
| `cls_accounts_v1` | accounts, collection, gold, training, hosted league, legends, **`account.challengeArchive`** | permanent assets live here, in the SAME store as one of the "histories" |
| `cls_root_v3` (+ `_tmp`, `_backup`) | the long-career root: Reborn, Career, story, coach | write-ahead copies exist |
| `cls_savegame_v1` | **ONE global mid-session slot** | live game, draft, setup, gold-challenge market/bracket, legend, **tournament (Legends Cup and the multiplayer knockout, `state.tournament`)** |
| `cls_myteam_season_v1`, `cls_season_v1` | My Team season / season | already one key each |
| `cls_challenge_archive_v1` | guest copy of the archive | |
| `cls_save_owners_v1` | who owns each slot (account isolation) | |

## Findings that change the scope

1. **There is no per-mode slot for the `cls_savegame_v1` family.** Gold challenge, Legends Cup, the multiplayer knockout, a draft, a setup and a quick game all share one
   slot, so today starting any of them overwrites the others. "One save per mode" is already true for My Team and the root modes; for this family it needs the slot
   SPLIT per mode. That touches savegame.js, saveOwnership.js, the manifest, cloud sync, backup/restore and the resume path (saveResume.js, app.js autosave).
2. **"Historical playoff challenge" is not a separate save.** It is a later tier of the gold career (`pendingChallenge` champ7 / playoff15, `beginCareerChallengeTier`),
   inside the same run. So the list of seven modes is really: gold ladder (incl. its historical tiers), My Team season, Reborn, GM career, Legends Cup, multiplayer
   knockout (+ draft/duel if they are to have their own). Needs the owner's confirmation of the final mode list.
3. **There is no honours ledger.** `account` has no champion count / best round / best record. The only trace of past titles is the archive (max `MAX_ARCHIVE = 20`,
   newest first, kinds `career` and `duel`). **Trimming it to one entry per mode today would erase the honours the owner wants kept.**
4. **Something already depends on the archive:** `js/reborn/reputationPoints.js` (experimental `?exp=rp`) counts `kind:"career"` + `outcome:"champion"` entries to show
   gold-challenge titles. Shrinking the archive silently lowers that number. Also read by: myWorldScreen.js (My Games / History), backupPanel.js, backup.js.
5. The archive lives on the ACCOUNT. A "latest result per mode" rule therefore must be applied to the history list only, never to the account store.

## Safe order (each slice shippable alone, nothing deleted before its replacement exists)

- **A1 honours ledger (additive):** `account.honours` computed once from the existing archive (champion count, best round reached, best record per mode), updated at
  archive time; reputationPoints reads the ledger, not the list length. No deletion. Tests: idempotent rebuild, old accounts, guest.
- **A2 migration with a backup:** keep the newest valid record per mode, write the removed ones into a recoverable backup first (reuse B197 backup), never silent.
- **A3 split the global slot per mode** behind a compatibility read of the old key (old save still resumes), with the owner/isolation checks.
- **A4 continue / restart-with-confirm / view-result / start-new** per mode; cancel leaves the bytes unchanged; failed creation keeps the old save.
- **A5 "My game progress" page** by mode, not by history.
- Then cap the archive at the latest result per mode.

Must-verify list from the brief (each becomes a test): failed new game keeps the old save; cancelling an overwrite leaves byte-identical storage; a late async
response from an old game cannot overwrite the new save; reload never restores an overwritten run; pagehide/beforeunload never re-writes a finished run;
account switch isolates saves; modes do not overwrite each other; old saves still load.
