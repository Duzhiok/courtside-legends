# Save data model — key inventory, ledgers, invariants (B245, 2026-12-19)

> Fallback-rotation data-model slice. Audited from code at HEAD `a0b2e2ae`, not from docs alone.
> Companions: `save-backup-design.md` (B197 backup/restore behaviour), `DB-PHASE0-AUDIT.md`
> (2026-11-20 backend audit — its "account store has no version" finding is now stale, see §3),
> `save-capacity-b237.md` (measured sizes), `ADR-004-migration-contract.md`.
> This doc is the **current registry**: every named store the game owns, who owns it, how it is
> versioned, and what may change safely. The machine-checked source of truth stays
> `js/data/backupManifest.js` + `tests/backupManifest.test.js`.

## 1. Headline counts (2026-12-19)

| | count |
|---|---|
| localStorage exact keys classified in the manifest | **49** (18 progress, 19 preference, 6 secret, 6 internal) |
| localStorage key families (prefix + id/mode) | **4** (2 progress, 1 preference, 1 internal) |
| non-localStorage named stores (IndexedDB / Cache / sessionStorage) | **6**, registered in `NOT_LOCAL_STORAGE` |
| names the source scan finds in `js/` | **59** = 49 exact + 4 families + 6 non-localStorage |
| unclassified / stale (dead) manifest entries after B245 | **0 / 0** (both directions are test-pinned) |

B245 found the registry was *almost* total: the scan only recognised constants named `*KEY*`/`*PREFIX*`
and literal keys starting `cls`/`courtside`/`cl-network`, so it missed 2 read-only legacy localStorage
keys and 5 of the 6 non-localStorage stores. §6 records the fix that shipped with this doc.

## 2. Key inventory

Kind = backup-manifest class: **progress** exported/replaced on import, **preference** device-local,
**secret** never leaves the device, **internal** cache/diagnostic/write-ahead (see save-backup-design §1).

### 2.1 Progress — what the player earned

| key pattern | owner module | versioning | migration / normalize entry | size risk |
|---|---|---|---|---|
| `cls_accounts_v1` | `js/data/account.js` (keys in `accountKeys.js`) | `version: ACCOUNT_STORE_VERSION = 1` stamped on every write | defensive normalize on read; corrupt bytes quarantined to `cls_accounts_v1_corrupt` before any rewrite | **high** — one store for every account's cards/gold/souls/skills/ledgers; 0.5 MB ceiling measured (B237) |
| `cls_active_account` | `accountKeys.js` | none (bare id string) | unknown id = signed out | tiny |
| `cls_save_owners_v1` | `js/data/saveOwnership.js` | none (map slot → `{owner, sig}`) | shape-checked per slot; foreign owner = read-only, never silently replaced | tiny |
| `cls_guest_axp` | `accountKeys.js` / `accountLevel.js` | inside `accountLevel` normalize | guest twin of the account-level record | tiny |
| `cls_root_v3` | `js/data/saveRoot.js` | `schemaVersion: ROOT_SAVE_VERSION = 4`, min readable 3 | `saveMigration.migrateRoot` (v3→v4) + `validateRoot`; write-ahead `_tmp`, migration `_backup`; newer-than-build refused, never downgraded | **high** — Reborn ~12k chars/season linear, Career ~318k @20 seasons, retained root = 2×, write peak 3× (B237) |
| `cls_savegame_v1` + `cls_savegame_v1:<mode>` | `js/data/savegame.js`, `saveSlots.js` | `v: SAVE_VERSION = 1` in payload; modes gold/cup/knockout/other | `migrateLegacySlot` (budget-checked, recovery copy first, read-back verified, old key removed last); wrong `v` = no save | **highest single key** — gold slot 2.39 MB at market (B237); all slots share the origin quota |
| `cls_season_v1` | `js/engine/season.js` | `v: SEASON_VERSION = 2`, v1 still readable | `prepareSeasonState` + name validation; other `v` = no save | medium |
| `cls_myteam_season_v1` | `js/myteam/seasonStore.js` | season object + `myTeam.schema === 1`, signed by `myTeam.seasonId` | `validMyTeamSeason` shape gate + `prepareSeasonState`; ownership-guarded writes | high — 1.59 MB @82 games (B237) |
| `cls_challenge_archive_v1` | `js/data/challengeArchive.js` | none (bare array) | `normalizeArchive` row-by-row; legacy rows without runId still read | capped list, small |
| `cls_challenge_honours_v1` | `challengeArchive.js` + `honours.js` | `v: HONOURS_VERSION = 1` | `normalizeHonours`; seeded once from archive, folded by runId (idempotent) | small (`counted` capped 300) |
| `cls_challenge_rewards_v1` | `js/data/challengeRewards.js` | none (shape `{settled, daily}`) | `normalizeLedger` (daily resets by day); `settled` pruned to latest 100 — see B244 finding ② | small, but pruning is lossy by design |
| `cls_guest_profile_v1` / `cls_guest_avatar_v1` / `cls_guest_portrait_v1` / `cls_guest_hometown_v1` | `profile.js`, `avatarLook.js`, `avatarPortrait.js`, `hometown/hometownState.js` | none | `sanitize*` on read | small (portrait is the largest guest blob) |
| `cls_duel_record_v1` / `cls_duel_avatar_v1` | `js/duel/duelStore.js`, `duelAvatar.js` | none | shape-checked parse | small |
| `courtside-online-record` | `js/online/record.js` | none | shape-checked parse; client copy only, server is authoritative | small |
| `cl-network-v1:<kind>:<accountId>` | `js/ui/networkViews.js` | `v1` in the prefix itself | parse-or-fallback per kind | small per account, grows with account count |

Account-scoped ledgers mostly do **not** get their own keys: challenge archive/honours/rewards,
account level (`axp.once`/`gacha.souls`), cards, gold and souls live **inside** `cls_accounts_v1`
on the account object; the guest twins above exist only because a guest has no account object.
Any future per-account store should follow that rule (field on the account, guest twin key only if
guests need it) instead of minting `cls_<thing>_v1:<accountId>` families.

### 2.2 Preference / secret / internal (never exported)

- **Preference (19 exact + `cls_audio_v1:<profile>`):** language `courtside.lang`, arena/quality,
  avatar renderer, court effects, simple players, `cls.players3d`, coach mode, experiments
  `cls_exp_v1`, reborn participation/autodefense, My Team tier, duel filler, first-run guide/tip,
  takeover-hidden, last-backup timestamp, and (B245) the read-only legacy BGM keys
  `courtside-bgm-vol` / `courtside-bgm-on`, inherited into `cls_audio_v1:<profile>` on first read
  and never written again. All tiny, all sanitize-on-read, none versioned beyond the `_v1` name.
- **Secret (6):** every `cls_cloud_*` — session, config, flag, links, sync state, sync backup
  (`js/cloud/*`). Test-pinned: any future `cls_cloud_*` key must classify secret.
- **Internal (6 exact + `cls_feedback_draft_v1:<owner>`):** `cls_root_v3_tmp`,
  `cls_root_v3_backup`, `cls_savegame_v1_premigrate` (the three `RESTORE_CLEARS` — removed on
  restore so a stale write-ahead copy cannot resurrect old progress),
  `cls_accounts_v1_corrupt` (quarantine, never deleted by the discard path),
  `cls_freeze_diag_v1`, `courtside-roster-cache-key`, feedback drafts.

### 2.3 Non-localStorage stores (registered B245)

| name | kind | owner | rule |
|---|---|---|---|
| `courtside-legends` | IndexedDB (DB_VERSION 2) | `rosterCache.js` | processed roster cards, `ROSTER_SCHEMA = 74`; a cache — rebuild from `roster.json`, never sync, never back up |
| `courtside-roster-raw` | Cache Storage | `rosterCache.js`, cleared by `bootWatchdog.js` | raw roster.json; same rebuild rule |
| `cls-radio-v1` | IndexedDB v1 | `js/audio/playlistStore.js` | player's own imported tracks (≤30 files / 30 MB), profile-scoped, **device-only by design** — not in backup, and the UI must keep saying so |
| `cls_feedback_files` | IndexedDB | `feedbackAttachments.js` | feedback attachment blobs; device-local |
| `architect-just-unlocked`, `architect-dev-unlock` | sessionStorage | `app.js`/`careerEntry.js`, `careerAchievements.js` | session-scoped flags; gone with the tab; never a qualification record |

## 3. Versioning: who has a field, who relies on normalize

- **Explicit version field + migration path:** root (`schemaVersion` 4, min 3, `migrateRoot`),
  accounts (`version` 1 — added after DB-PHASE0-AUDIT flagged its absence), live slot (`v` 1),
  quick season (`v` 2, reads 1), My Team (`myTeam.schema` 1), honours (`v` 1), backup file
  (`BACKUP_VERSION` 1 + `appSchema {root, accounts}`), roster cache (`ROSTER_SCHEMA` 74).
- **Defensive normalize only (no version field):** challenge archive, challenge-rewards ledger,
  ownership map, guest profile/avatar/hometown, duel/online records, network stores, all
  preferences. This is safe while changes stay additive (new optional fields, row-wise cleaning);
  the first *breaking* shape change to any of these must add a version field in the same commit,
  because today a future reader cannot distinguish "old shape" from "damaged".
- **Refuse-newer rule:** root and backup import refuse data newer than the build instead of
  guessing. Stores without a version field cannot refuse — another reason the version field comes
  first when a shape break is planned.

## 4. Invariants (do not break)

1. **No silent overwrite.** Ownership guard (`saveOwnership`) on device slots; backup restore is
   validate → snapshot → write → read-back → rollback; cloud writes are compare-and-swap on
   revision (DB-PHASE0). A foreign/corrupt/newer blob is "no save" or quarantine, never a rewrite.
2. **Old saves stay readable.** Min-readable versions (root 3, season 1) and legacy rows
   (archive without runId, pre-runId challenge tickets — B244) keep loading; migrations write the
   new copy, verify read-back, and only then remove the old.
3. **Every named store is registered.** New key ⇒ manifest classification in the same commit;
   new IndexedDB/Cache/session store ⇒ `NOT_LOCAL_STORAGE` entry. The scan test fails otherwise,
   in both directions (unclassified and dead entries).
4. **Secrets never travel.** `cls_cloud_*` is secret by prefix rule, and backup import rejects
   any non-progress key even with a recomputed checksum.
5. **One quota.** All localStorage keys share the origin quota (conservative budget 5 MiB,
   `SLOT_BUDGET`); the gold slot + My Team season + root copies are the pressure points (B237).
   New progress data should be small, capped, or inside an existing store — not a new big key.
6. **Stable IDs before any backend boundary.** Account ids, `runId`, `myTeam.seasonId`, player
   `bref` ids and settlement keys are the join keys a future server would need; local ids are
   never rewritten by linking (DB-PHASE0 identity rule). Client-computed gold/rewards stay
   *synced, not trusted* until a server can replay them.

## 5. Prioritized safe follow-ups (no owner decision needed)

1. **Version-field presence test** for the versioned stores in §3 (root/accounts/slot/season/
   My Team/honours write paths stamp their field) — pins §3 against regressions.
2. **Additive-shape guard for normalize-only ledgers:** fixture tests feeding today's stored
   shapes (archive, rewards ledger, ownership) through their normalizers, so a future refactor
   cannot silently drop legacy fields.
3. **Legacy BGM key cleanup** once `cls_audio_v1:<profile>` exists for the profile: remove
   `courtside-bgm-*` after inheritance (today they linger forever, read on every fresh profile).
   Small, but it is a delete of player data — do it only with a test pinning inheritance first.
4. **Radio/feedback IndexedDB in the backup panel copy:** state explicitly that imported radio
   tracks and feedback attachments are device-only and not in the backup file (honesty, not code).
5. **Per-key size telemetry in the backup summary** (chars per progress key) so quota pressure
   (invariant 5) is visible before a write fails.

## 6. What B245 shipped

- Classified `courtside-bgm-vol` / `courtside-bgm-on` as preference (behaviour unchanged:
  not exported, left alone on import — now explicit instead of accidental).
- Registered all 6 non-localStorage stores in `NOT_LOCAL_STORAGE` (was 1 of 6).
- Widened `tests/backupManifest.test.js` scan: `LEGACY_*` / `DB_NAME` / `CACHE_NAME` / `DB`
  constant shapes, and literal `getItem/setItem/removeItem` keys of any prefix; added a test
  that the non-localStorage registry is live (every entry still in source) and disjoint from
  classified keys. The completeness guard itself already existed (B197) — this closes its
  blind spots. No new storage key, no save-format change, no behaviour change.

## 7. Owner-decision items (separated, untouched by B245)

- B244 findings ① settlement key includes outcome (replay-after-final double-pay if a replay path
  is ever added), ② `settled` pruning to 100 leaves gold/souls without a second once-guard,
  ③ guest-settled runs never credit a later login.
- Whether imported radio tracks should ever join the backup/cloud (device-only today; §2.3).
- Cloud identity/conflict policy and any server-authoritative economy (DB-PHASE0 direction;
  product decision, not a schema detail).
- Standing economy/design decisions (B115/B174/B205/B219/B238/B239 multiplier & soul cap,
  B240 balance) — data-model work must not smuggle these in.

## 8. Versioning & migration audit (B252, 2026-12-19)

Second data-model slice: for every persisted store, where the version is written, how load
handles missing / older / newer, whether migration is explicit or implicit field-defaulting,
and what corrupt/partial JSON does. Audited from code at `7a4b2c47`.

| store | version written | missing / older | newer than build | corrupt / partial | migration kind |
|---|---|---|---|---|---|
| root `cls_root_v3` (+`_tmp`/`_backup`) | `schemaVersion: 4` on every write (`saveRoot.js:649,971`) | min readable 3; v3 migrated, `_backup` kept until read-back verifies | **refused** — validate/migrate throw "newer game version"; ownership guard also arms (D-P1-1) | unreadable bytes kept, entry downgraded to unassociated, overwrite blocked | **explicit** `saveMigration.migrateRoot` v3→v4 (stamp+clone today) |
| accounts `cls_accounts_v1` | `version: 1` stamped in `saveStore` (absent = 0, pre-field stores) | absent/0/1 read as-is; per-account fields defaulted by each subsystem's normalize | read-only: `loadStore` flags `newer`, `trySaveAccount` refuses | **quarantined** to `cls_accounts_v1_corrupt`, writes refused until explicit discard (backup kept) | implicit (additive fields); no envelope migrator yet |
| live/parked slots `cls_savegame_v1[:mode]` | `v: 1` in payload | `v !== 1` = no save | same "no save", but bytes protected: boot stamp downgrades owner entry to unassociated so writers refuse (D-P1-1) — primary and parked slots alike (B253) | parse fail = no save, same ownership protection; parked unreadable stays put (`saveSlots.js`) | implicit additive fields (`matchEvents`, `flowId` added without bumping `v`); legacy slot move is explicit + verified (`migrateLegacySlot`) |
| quick season `cls_season_v1` | `v: 2` | v1 still readable via `prepareSeasonState` (fills league/market) | `v ∉ {1,2}` = no save; ownership guard as above | parse/name-validation fail = no save, bytes guarded | implicit prepare/normalize |
| My Team `cls_myteam_season_v1` | `myTeam.schema: 1` + `seasonId` signature | schema ≠ 1 = no save | same; ownership guard by seasonId | shape/name gate fail = no save, bytes guarded | implicit (`prepareSeasonState` shared with quick season) |
| honours (guest key / `account.honours`) | `v: 1` | missing/invalid reseeded from archive (idempotent by runId) | **not refused** — `v > 1` normalizes to null, reseeds from the capped archive, next record/delete overwrites the newer ledger (finding ①) | same reseed path; titles beyond the archive cap are lost | implicit reseed |
| challenge archive (guest key / `account.challengeArchive`) | **none** (bare array) | legacy rows without runId read; row-wise normalize drops junk rows | indistinguishable from corrupt (finding ②) | guest: parse fail = `[]`, next record overwrites the bytes | implicit row normalize |
| challenge-rewards ledger (guest key / `account.challengeRewards`) | **none** (`{settled, daily}`) | missing fields default; daily resets by day | indistinguishable from corrupt (finding ②) | guest: parse fail = empty ledger → settled keys forgotten (guest gold/souls are not banked and XP is key-idempotent, so replay exposure is small; the account ledger sits inside the quarantined store) | implicit normalize + prune to 100 |
| ownership `cls_save_owners_v1` | none (map slot → `{owner, sig}`) | missing entry re-stamped unassociated at boot for the 4 primary slots and the parked `session:<mode>` slots (B253) | n/a | parse fail = `{}` → boot re-stamps primary and parked slots (B253) | implicit |
| guest axp / profile / avatar / hometown, duel record, online record, network stores | none (network: `v1` in key prefix) | sanitize/default on read | unknown fields dropped on next write (spread kept in duel record only) | parse fail = defaults; next write overwrites the bytes — no quarantine (finding ④) | implicit sanitize |
| backup file | `formatVersion: 1` + `appSchema {root, accounts}` + checksum | older root warns, migrates on import | format/root/accounts newer all refused at inspect | checksum/shape fail = refused, nothing written; restore is snapshot → write → read-back → rollback | explicit inspect + root migrator |
| roster cache (IndexedDB + Cache) | `ROSTER_SCHEMA = 74`, DB v2, schema in cache key | mismatch = rebuild from `roster.json` | mismatch = rebuild (it is a cache, never progress) | rebuild | explicit schema bump per derivation change |
| radio / feedback IndexedDB, preferences, secrets, session flags | DB v1 / none | defaults | n/a (device-local, additive) | defaults; radio tracks are user files — DB loss is data loss, stated device-only in §2.3 | implicit |

### Rules for future shape changes (derived from the audit)

1. **Refuse-newer is per-writer, not per-reader.** Every code path that writes a versioned
   store must check the version it read — including secondary writers (delete, online-page
   helpers) that bypass the main save function. B252 fixed the two account-store bypasses.
2. **Internal load flags never persist.** `corrupt`/`newer`-style signals are stripped at the
   write boundary (`saveStore`), so an envelope on disk only ever carries real fields.
3. **A version constant lives with the keys** (`accountKeys.js`), so light modules that
   cannot import the heavy owner module can still refuse newer data instead of guessing.
4. **Additive = no bump; breaking = bump + migrator + refuse-newer in the same commit.**
   Additive optional fields (the `matchEvents`/`flowId` precedent) keep old readers working.
   The first breaking change to a normalize-only store must add its version field then —
   today it cannot tell "old shape" from "damaged" (§3).
5. **Unreadable ≠ absent.** For progress stores, corrupt/newer bytes stay put and block
   overwrite (quarantine or ownership guard) until the player explicitly discards/restores.
   Default-and-overwrite is only acceptable for preferences and rebuildable caches.
6. **Embedded ledgers inherit the envelope's protection only if the envelope version moves
   with them.** Bumping a sub-ledger's `v` without bumping the account envelope leaves older
   builds free to reseed/overwrite it (finding ①).

### B252 findings recorded, not fixed here

- ① **Honours newer-version reseed-overwrite** (above). Fix shape: refuse persist when the
  stored ledger's `v` is newer (guest + account paths), mirroring accounts — but then
  record/delete silently no-op, which needs an honest UI state; or rule that honours bumps
  must bump the account envelope too. Owner/design call.
- ② **Archive + rewards ledger have no version field.** Stamping the ledger object
  (`{v:1, settled, daily}`) is additive-safe; the archive is a bare array — wrapping it
  breaks older builds (they read `[]` and overwrite), so it needs an envelope migration
  design, not a stamp. Owner/design call on timing.
- ③ **Parked slots escape the D-P1-1 boot stamp — FIXED in B253.** `stampLegacySaves` now
  covers the parked `session:<mode>` slots with the same rules as the primaries: bytes with no
  entry are stamped unassociated, unreadable (newer/corrupt) bytes downgrade a recorded owner
  to unassociated, and a stale entry with no bytes is cleaned up. `writeSave` therefore refuses
  a same-mode run over an unassociated/unreadable parked save instead of silently deleting it;
  the escape is explicit — the same-mode replace gate now asks about unreadable parked saves
  too, and a confirmed replace discards the parked slot via `discardParkedSave(mode,
  { release: true })` (another player's parked save is never confirmable or discardable).
  Readable parked saves keep their recorded owner, and an unstamped old parked save still
  loads via explicit choose/Continue — no format change, no new storage key.
- ④ **Small guest stores default-and-overwrite on corrupt** (axp/profile/duel/online/
  network). Bounded loss, no quarantine; acceptable unless owner wants uniform quarantine.

### What B252 shipped

- `deleteAccount` refuses a newer-version account store (was: rewrote the envelope at v1,
  silently downgrading it and persisting the in-memory `newer` flag — probe-verified).
- `accountLevelOnline.awardFriendMatchXp` refuses a newer store (was: rewrote it, dropping
  unknown `axp` fields); no guest fallback, returns null.
- `saveStore` strips internal `corrupt`/`newer` flags at the write boundary.
- `createAccount` only sets the active pointer when the write persisted (no phantom sign-in
  over a corrupt/newer store).
- `ACCOUNT_STORE_VERSION` moved to `accountKeys.js`, re-exported from `account.js`.
- Regression tests in `tests/accountStoreCorrupt.test.js` (3 fail pre-fix). No new storage
  key, no format change, old saves untouched.

## 9. Import/restore consistency & atomicity audit (B256, 2026-12-19)

Third data-model slice: the import/restore path only — partial failure, write ordering,
cross-store consistency of a half-restored state, duplicate/unknown keys, and whether
validation happens before any write. Audited from `js/data/backup.js` + `js/ui/backupPanel.js`
at `27088a61`, with quota-fake probes against the real module.

### What already held (evidence)

- **Validate-then-write at the UI boundary.** The only restore caller inspects first
  (`backupPanel.onFile` → `inspectBackup`, confirm → `restoreBackup(verdict.envelope)`).
  Inspect writes nothing (test-pinned) and refuses: non-JSON, wrong format, newer
  `formatVersion`, empty entries, bad checksum, any non-progress key (secret/preference/
  unknown, even with a recomputed checksum), non-string entries, invalid/newer/duplicate-id
  account store, invalid/newer root (via the game's own `migrateRoot`+`validateRoot`),
  non-object ownership map.
- **Cross-store pointers warn, never strand.** Active pointer / root owner / ownership
  entries naming a missing account are warnings, not blocks (a deleted account legitimately
  leaves an unassociated save); after restore an unknown active id reads as signed out, and
  orphaned slots fall under the D-P1-1 ownership guard rather than being silently replaced.
- **Secrets/preferences are never overwritten** by a file that passed inspect (allow-list),
  and `RESTORE_CLEARS` write-ahead copies are snapshotted, removed, and restored on rollback
  so a stale `_tmp` cannot resurrect old progress.
- **Snapshot → clear → write → read-back → rollback**, with `isRestoring()` arming only on
  full success so the page cannot save stale in-memory state over a fresh restore.
- **Duplicate keys in the file text** collapse last-wins in `JSON.parse` before the checksum
  is computed over the parsed entries — a duplicated key cannot smuggle a second value past
  the checksum; the surviving value is the one summarized and restored.

### What B256 fixed: write ordering could quota-fail both directions

Writes ran in file order. Growing one key before shrinking another peaks above **both**
the before and after totals, so (probe-verified) a backup whose before/after both fit the
quota was refused mid-write — and the rollback, re-adding a cleared 4000-char key while a
grown key still held 4500 incoming chars, quota-failed itself and stranded a half-restored
mix (archive gone, season from the backup, My Team from before; `rolledBack: false`).
Fix: both directions write **shrink-first** (ordered by size delta vs the snapshot/current
bytes), so the running total never exceeds max(before, incoming) and ordering alone cannot
quota-fail either direction when both totals fit. Rollback also attempts every key instead
of aborting at the first failure. The read-back verify now also checks removed keys are
actually gone (a silently-dropped removal previously mixed a stale key into the restored
state and reported success). Three regression tests, all failing pre-fix.

### Findings recorded, not fixed here

- ① **Inspect validates only root/accounts/ownership.** Corrupt or newer-version bytes in
  the other progress stores (season `v:99`, live slot `v:2`, My Team, honours `v:9`,
  challenge archive — all probe-verified `ok: true`) pass inspect and overwrite the current
  good bytes; the ownership guard then treats them as unreadable/unassociated, but the
  pre-import data is already replaced. Fix shape: per-store validators in inspect (parse +
  version gates mirroring each reader), deciding block-vs-warn per store — a backup from a
  newer build whose root/accounts schemas did not move is exactly the case this catches.
  Owner/design call on block-vs-warn.
- ② **`restoreBackup` trusts its envelope.** Called directly it writes secret/unknown keys
  (probe-verified); safety rests entirely on the sole caller inspecting first. Cheap
  defense-in-depth: re-check the progress allow-list + string entries inside restore and
  refuse before writing. Engineering follow-up, no owner decision needed.
- ③ **No crash journal.** Clear-then-write is atomic only against thrown errors, not
  power loss / tab kill mid-restore: a crash after clear loses cleared keys with the
  incoming not yet written (the save-first download is the mitigation). A journal would
  need a new internal key classified in the manifest + boot recovery — design call.
- ④ **`lossesOf` under-reports.** It names accounts/Reborn/Career/live-game only; a device
  holding only a My Team season / guest data / challenge archive that the file lacks is
  told "importing will not remove any progress" while those keys are removed (the
  save-first step is still offered). Fix shape: compare summary groups and name the rest.
- ⑤ **Cross-tab race.** `isRestoring()` guards only this page; another tab's autosave
  during/after restore can resurrect pre-restore keys. Needs a storage-event / lock design
  if multi-tab play is supported — owner call.
