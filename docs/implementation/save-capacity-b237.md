# B237 part 2 — real save sizes per mode (read-only, 2026-12-11, Code Puppy)

Nothing in the game's save code was changed. Sizes are `key.length + value.length` in UTF-16 chars (what the quota counts), taken from the
game's own flows in a real Chromium (`scripts/qa/save-size-modes.mjs`, `scripts/measure/save-size-budget.mjs`, `scripts/measure/reborn-save-size.mjs`).
Real Chromium quota: 10 MiB per origin (part 1, `storage-quota-recovery.mjs`). Safari / Firefox / iOS were NOT measured; the repo's conservative
budget stays **5 MiB = 5,242,880 chars**.

## Per mode

| mode (key) | start | later | growth |
|---|---|---|---|
| **Gold challenge** (`cls_savegame_v1`) | **2,386,866** (32 teams, market, stage 1) | not measured past the market (see "not measured") | the teams are stored once, so it should stay near this |
| Legends Cup 4 / 8 / 16 teams (`cls_savegame_v1`) | 1,224 / 2,112 / 3,938 | 65,854 / 66,508 / 68,127 after game 1 | ~+64 KB for the first game (live-game state), then flat-ish |
| **My Team season, full length** (`cls_myteam_season_v1`) | **803,294** | 1,236,530 @20 games, 1,494,516 @40, 1,535,450 @60, 1,579,382 @80, **1,592,469 @82** | +0.8 MB over the season, mostly in the first 40 games, then ~1 KB/game |
| Reborn (inside `cls_root_v3`) | 19,927 after season 1 | 68,617 @5, 130,592 @10, **248,540 @20 seasons** | ~12,000 per season, linear |
| Career GM (inside `cls_root_v3`) | 179,638 @5 seasons | **318,418 @20 seasons** (+ a live game: 96,672 autosave) | |
| Multiplayer knockout | not measured (shares the Legends Cup path: `state.tournament`) | | |
| Account store (`cls_accounts_v1`) | 292–8,530 (normal) | 502,417 for an account that owns the whole 23,448-card database (ceiling, not realistic) | |
| root backups | `cls_root_v3_backup` and `_tmp` are full copies of the root: a retained root is 2x, a write/migration peak is 3x | | |

## What is inside the 2.39 MB gold-challenge slot (the one outlier)

`career` = 2,383,586 of the 2,383,936 chars. Its parts:

| field | chars | note |
|---|---|---|
| `field` | **613,693** | all 32 teams in full, **not stubbed by `serializeCareer`** |
| `__teamsById` | **614,000** | the same 32 teams again (the dedupe table that is meant to hold each team once) |
| `pods` | 511,391 | team refs are stubbed, but each opener keeps `startersA` / `startersB` (~6.5 KB of full player cards each) |
| `roundMatches` | 508,953 | 37 matches, each carrying `startersA` + `startersB` (~13 KB) |
| `allTeamBoard` | 112,648 | 328 player cards |
| `shop` + `used` + rest | ~23,000 | |

So **`field` is a pure byte-for-byte duplicate of `__teamsById`** (-614 KB, -26%, no information lost: stub it like `alive`), and `startersA/B` on every match is
a second copy of five player cards per match (~1 MB across `pods` + `roundMatches`). The R27 dedupe fixed the 7.9 MB case but left these two.

## Everything at once (today, one origin)

gold slot 2.39M + My Team season 1.59M + late root 0.32M x2 (root + backup) + small account ~0.01M = **~4.64M = 88% of the 5 MiB budget**.
A migration or a first-time write of the root adds a third copy (+0.32M): **~4.96M = 95%**. Chromium (10 MiB) is comfortable; a 5 MiB browser is close.
Legends Cup / knockout share the gold slot today, so they cannot add to this; **after A3 (one slot per mode) they can** (~+0.07M each, negligible).

## What this means for B230 A2-A5

1. **A2 (migration with a recovery backup) must not copy the gold slot as it is today**: 2.39M x 2 + the rest is over 5 MiB on a 5 MiB browser.
   Slim the gold payload first (stub `field`: -614 KB; drop or id-ref `startersA/B`: up to ~-1 MB more), then back up. The existing refuse-threshold
   rule (`save-size-budget.mjs`: migrate only if 3x root + other keys fits) should apply to the slot being migrated too.
2. **A3 (slot per mode) costs almost nothing extra**: the small modes are 1-70 KB; the gold slot is the only big one.
3. **My Team season at 1.6 MB is the second large key and was not on anyone's list**: it is a key of its own already, so A3 does not touch it, but it counts in the total.
4. Reborn / Career GM are small and linear: no action, no history trimming needed for them.
5. The "shrink the history list last" step is still right: the archive list is 5 KB for 20 entries, it never was the capacity problem.

## Not measured (honest list)

- Gold challenge after round 1+ (bracket running, `bracketLog` growing) and at the later tiers (`playoff15`, `champ7`). My expectation is flat (teams are stored once),
  but `bracketLog` / `roundMatches` / `startersA/B` grow per match, so this needs a real run. Driving the market -> bracket in the browser stalled in my script; a
  fixture built from `bootCareerBracket` is the better route.
- The multiplayer knockout (a different entry from the Legends Cup picker), Academy, Safari / iOS / Firefox quotas, a real long-played account with modded cards
  (the 502 KB account number is a database-sized stand-in, so it is a ceiling and not what a player has).
- Write-time peaks while the slot is being replaced (`setItem` over an existing value) in a 5 MiB browser.

## Slice 1 done: `field` stubbed (2026-12-11)

`serializeCareer` now stubs `career.field` and `collectCareerTeams` visits it (an eliminated team that is only in `field` is still saved). `reviveCareer` restores the shared objects (`field[i] === alive[i]`) and passes old full-copy saves through untouched. Real browser, same flow as above: gold market slot **2,386,866 -> 1,777,964 chars (-25.5%)**, reload + Continue restores the same market (8 rows before and after, size identical after resume, 32/32 field entries stubbed, no page errors). Tests: 3 new in `tests/savegame.test.js` (10/10), 3 mutations caught (no field visit, field not stubbed, field not unstubbed). **Not done**: `startersA/B` on every match (~1 MB), left for slice 2 because the result / replay screens may read it.
