# Player Game Highlights: B0 audit, measured, and the first slice

Owner brief (2026-12-03): after a game each player gets one main story, up to two secondary ones, kept for the last five team games (DNP included), stored as `type + facts` and rendered in both languages. Information only.
Nothing here is built yet. Measured with `scripts/measure/highlight-s0.mjs`.

## What exists (reuse, do not rebuild)

| thing | where | what it is |
|---|---|---|
| per-game box line | `sim.js` `emptyStats()` | `min pts reb oreb dreb ast stl blk tov pf fgm fga tpm tpa ftm fta pm` for every player, on every sim (quiet or live) |
| a game classifier | `engine/formRating.js` `rateGame` + `gameNote` | deterministic, signed deltas against that player's expected line (his own raw per-36 or attribute-based, scaled by minutes and his coach duty). One label per game: 全能爆发, 得分大火, 组织统治, 篮板统治, 护框统治, 防守锁死, 攻强守弱, 攻弱守强, 高产低效, 进攻高效, 串联出色, 防守尽责, 进攻哑火, 传导不顺, 表现低迷, 平稳, 出场有限, 未出场 |
| a five-game ring buffer | `engine/form.js` `applyFormAfterGame` | `src.recentGames = hist.slice(-5)`, with stats, rating, `won`, `note`, deduplicated by `_formKey`. Read by the market (`summarizeRecentForm`, `formatGameLine`) |
| a structured clutch log | `sim.clutchLog` | outcomes of every consumed clutch decision (fires only when a decision was asked and taken) |
| match events | `engine/matchEvents.js` | takeover / weakness / foul-trouble cards, with a fired-ids list that travels with the save |

So **the classification and the five-game store already exist**. The brief's B1/B2 are mostly "give them a stable shape and a second reader", not "write a new system".

## Where the existing pieces do not fit the brief

1. **`recentGames` is the form system's input, not a log.** `applyFormAfterGame` changes `confidence`, `tacticalStatus` and `targetMinutes`, which feed back into play. It deliberately returns `null` for a DNP (`min = 0`: "no form change at all"), and the market's `summarizeRecentForm` averages the rows. Putting DNP rows or highlight text into it would change those averages and would tie an information feature to gameplay state. The brief says highlights must not grant anything.
2. **It is written from two places only**: the two `syncFormToTeams` calls in `app.js`, both in the `onEnd` of the main game flow (a live or quick game launched from there; `grep` finds no other caller in `js/`). Reborn's own and league games, the hosted league and `tournamentSim` never call it. Whether Gold Challenge games reach that `onEnd` was not traced.
3. **The label is a Chinese string** (`note`), "for save compatibility only"; an earlier product decision stopped the UI presenting it as a verdict. A highlight must be `type + facts` and be rendered, not stored.
4. **There are no per-quarter points and no per-possession log in a quiet sim** (the engine keeps no line score; `onEvent` is a no-op in Reborn and hosted games). "Scored 14 in the fourth", "three jumpers in a row", "the go-ahead three" cannot be derived from the box score. Signature-skill triggers are emitted as events, not counted.

## Measured: what the existing classifier says on real games (`highlight-s0.mjs`, 2016, 80 games, 1920 player-games)

| label | share of players who played |
|---|---|
| 平稳 (nothing to say) | **40.3%** |
| 出场有限 (few minutes) | 9.2% |
| 进攻哑火 / 表现低迷 / 传导不顺 / 高产低效 (a bad night) | 7.4 / 6.8 / 0.9 / 0.8% |
| 串联出色 / 进攻高效 / 防守尽责 (a good, quiet night) | 5.4 / 5.3 / 4.7% |
| 篮板统治 / 全能爆发 / 防守锁死 / 组织统治 / 得分大火 / 护框统治 | 4.8 / 3.9 / 2.6 / 1.9 / 1.9 / 1.8% |
| 攻弱守强 / 攻强守弱 | 1.6 / 0.7% |

- About **40% of players get "nothing to say"**, and only about 15% have a real highlight. That is the honest shape of a basketball game, and it matches the brief's "not everyone needs a highlight". The UI must make "steady night" a fine thing to show, not an empty slot.
- **DNP did not occur in this sample (0%)**: in a quick sim every one of the 12 players of a CPU roster gets minutes. DNP is real for a user's deeper roster, injuries and Reborn (a rookie on the bench), so it needs its own test case and cannot be measured here.
- **Row size: 175 bytes** (stats, `type`, three facts, no prose). A 15-man team x5 = 12.8 KB; all 30 teams = **385 KB** of a roughly 5 MB localStorage budget. Affordable for the user's team; for every team of a league it is a visible fraction, so the first slice stores **the user's squad and watched players only** and shows nothing (or a live-only line) for others. This is a decision for the owner (below).

## Proposal

**One recorder, separate from form.** `engine/highlights.js` (pure): `highlightOf(player, stats, ctx) -> { type, facts, secondary[] }`, built **on the same `rateGame`** and sharing the classification: `gameNote` is split into `gameNoteType(r)` (returns a type id) and the existing Chinese label becomes a lookup from that type, so there is one classifier and the old `note` keeps its value (no duplicated thresholds; the old tests keep passing).
Types in the first slice are only those the box score can prove: scoring burst, shooting fire (3PM/3PA), glass (reb/oreb), orchestrator (ast/tov), disruptor (stl), rim protector (blk), efficient bench (few minutes, good rating), heavy minutes, a bad night, steady, limited minutes, DNP.
**Not in the first slice** because the engine does not record them yet: fourth-quarter bursts, go-ahead plays, signature-skill moments, Superstar Takeover moments, team-play moments. Each needs one small counter on the sim first (a per-quarter points array; a counter where a signature or a takeover fires); the highlight type is added the day its fact is recorded, never before.

**Store**: `p.highlights` (new field, last five **team** games, oldest dropped, deduplicated by `gameId`), a row `{ gameId, opp, w, played, min, pts, reb, ast, stl, blk, tov, type, facts, secondary }`. DNP rows are written here (`played: false`) and never touch `recentGames`. Strings are rendered through i18n from `type + facts`, so a language switch re-renders old rows.

**One settlement point.** After a game, from the shared place where a sim ends and its box is known, not from a page render and not per mode. Which place is the real work of B3: today the Career/season path settles form in `app.js`, Reborn settles through `reborn/season.js`, hosted and CPU league games settle nowhere that keeps a per-player record. A `gameId` deduplicates a reload and a double click (Reborn already has `gameEvidenceId`; the Career path has `_formKey`).

**Reuse in UI**: one component (a line plus the five-game strip), used by the post-game box expand, the player card, My Team, Academy and Reborn.

## Decisions the owner has to make

1. **Whose games are stored?** User's squad and watched/market players only (proposal, about 15 rows x 5), or every league player (385 KB for 30 teams, more with deeper rosters)?
2. **Reborn:** store highlights for the hero and his teammates, or the hero only (his `seasonLog` already holds per-game rows)? Proposal: the hero's team, same component.
3. **The label.** The form system has a rule that its label is not shown as a verdict. Highlights are facts ("18 rebounds, 7 offensive"), not a grade; proposal: show facts first, the type name second, never a grade.
4. **Engine counters** for the richer types (per-quarter points, signature/takeover counts) touch `sim.js`, a shared hot file. Do them as a second slice after the box-score types ship.

## First slice shipped (B183, 2026-12-04): the hero's last five games, derived

The owner had not answered the four questions; the slice took a conservative default for each (all reversible), and one of them is SMALLER than the proposal:
1. **Whose games?** The Reborn hero only. His teammates' lines are not kept after a game, and the hero's per-game rows already exist.
2. **Reborn?** Hero only (the proposal said "the hero's team"); the same component can serve a roster later.
3. **The label?** Facts first, the type's name second, never a grade (checked in the DOM: the name is the last element and has digits before it).
4. **Engine counters?** Not in this slice. No `sim.js` change, so no engine fingerprint to protect.

**It stores nothing.** `seasonLog` already holds one full row per game (DNP included: `min 0`), so `highlightOf(card, row)` is computed when the panel is read. No new save field (the 385 KB question disappears), a language switch re-renders every old row, and it is idempotent by construction (no `gameId` guard needed). Where the design said "one recorder, a new `p.highlights`", the derived version is leaner; a stored copy only becomes necessary for players whose rows are NOT kept (teammates, the league).

**One classifier.** `formRating.js` `gameNote` is split into `gameType(r)` (a stable id) plus a lookup to the old Chinese label; `gameNote` returns exactly what it did. Checked by a fuzz of 60,000 random ratings against the old function (0 mismatches, all 18 labels reached) and a pinned hand-built rating per type.

**Honest about what it cannot say.** A log row from before the line was complete (no steals, blocks, turnovers, field goals) is shown as the line it has, unclassified ("older game: basic line only"), never with the missing fields read as zero; a DNP row from that era is still "did not play". Quiet types (steady, limited, DNP, a bad night) carry no second story; at most two secondary stories otherwise, never repeating the main one.

**Code**: `js/engine/highlights.js` (pure), `js/ui/reborn/highlightView.js` (bilingual render), one line in `rebornView.js`, and the panel reuses the rotation panel's `arena.css` rules (selector added, not copied). 10 tests; 9 mutants all caught (two survived the first pass: a DNP special-case that old rows need, and "quiet nights get a second story"; the tests were strengthened until both died). Browser (`scripts/qa/reborn-highlights.mjs`): zh/en x desktop/mobile, real games through the UI, order and numbers match the saved log, six games leave five lines, survives a reload, no Chinese in English, no overflow. A screenshot review found the expand chevron missing (my `display:flex` removed it) and a DNP line without the dash; both fixed.

**Not done**: teammates and the league (needs a stored copy and a settlement point per mode: Career `app.js`, hosted, tournament), the player card / My Team / Academy readers, and the richer types that need an engine counter first (fourth-quarter bursts, go-ahead plays, signature and takeover moments, 3PM/3PA - `seasonLog` does not keep threes).


## Second slice shipped (B183 / P1-2, 2026-12-15): My Team season, stored on the season copy

The owner approved the storage scope (PRODUCT-REVIEW-2026-12-04 P1-2): per player the last five team games, DNP included, **not in the player base library**. This slice is My Team only; gold / hosted / teammate-league / Academy remain later slices.

**Where it lives.** `player.highlights` on the My Team season/save copy of the card (`season.teams[userTeamId].players`, cloned from the collection at season build and saved whole in `cls_myteam_season_v1`) — never on the shared base-library objects, never on the collection card, and never in `recentGames` (the form system's input; nothing here feeds form, market, trust or growth). A row is exactly `highlightOf`'s output rebuilt from known fields: `{ gameId, opp, won, played, min, type, facts, secondary }`, type + facts, no prose. Measured 178 bytes/row with a Chinese opponent name; five rows for a 15-man roster ≈ 13.4 KB of the season save.

**One settlement point.** `applyGameResult` in `engine/season.js`, gated on `st.myTeam` and the game involving the user's team, writing only the user's roster. That is the point every My Team path already reaches — live (`recordUserLiveResult`), instant-sim / bulk sim (`simScheduledGame`), and playoffs (live and simmed, including bulk series) — so no per-mode wiring was needed and `app.js`'s form write points (`syncFormToTeams`, which also serves gold/quick/sandbox games on cloned teams) were deliberately not used. A plain season / Career object has no `myTeam` block and records nothing; CPU-vs-CPU games record nothing. Schedule and playoff game objects carry no stable id, so the season counts its own settled user games (`myTeam.highlightsSeq`, same save as the rows) and the gameId is `${seasonId}:${seq}`; the existing `played`/`_statsApplied` guard plus per-gameId dedupe in `appendHighlight` make re-settling a no-op. A player absent from the box, or with `min 0`, gets a DNP row.

**Old and foreign saves.** No `highlights` field reads as empty; corrupt or foreign rows (unknown type, prose facts, negative minutes, a DNP row with minutes, duplicate gameIds) are dropped by `cleanHighlights`, never thrown on, and extra fields are stripped.

**Reader.** The player detail page's My Card tab (BIO-3) shows "最近五场（我的赛季） / Last five games (My Team season)", reusing the Reborn panel's `highlightLineHtml` (facts first, type name second, never a grade; steady and DNP rows as they are). `app.js` hands the view the season copy's rows for that card id, only when the season belongs to the active account; no rows yet is an honest empty state. No browser QA on the VM that shipped this (no Chromium) — Mac QA owed, as with slice 1's follow-ups.

**Not done**: gold challenge, hosted league, Reborn teammates / teammate-league, the Academy reader, a My Team roster-card reader, and the richer types that still need an engine counter (fourth-quarter bursts, go-ahead plays, signature/takeover moments).

## Third slice shipped (B183, 2026-12-15): gold challenge, stored on the run copy

Same storage scope and row shape as slice 2, now for the bracket career （金币晋级赛 and the tiers/custom draft that share its save and team copy).

**Where it lives.** `player.highlights` on the run/save copy of the card (`career.team.players`, cloned from the base library at team build / market buy and saved whole inside `serializeCareer`'s team side table) — never on the shared base-library objects, never on the collection card, never in `recentGames`. Measured 169 bytes/row with a Chinese opponent name and a run-scoped gameId; five rows for a full 12-man roster ≈ 9.9 KB of the gold slot (≈ 6.6 KB for the starting eight), plus the run's `highlightsSeq` and re-settle fingerprint.

**One settlement point.** `handleCareerResult` in `app.js` is the point every user gold game reaches — live, quick-sim inside the live game (`runFast` fires the same `onEnd`), a resumed game, and each finals-series game (the series match stays open between games, and each game settles separately). It calls `noteCareerHighlights` (`engine/careerBracket.js`, next to `noteCareerAllTeamGame`), gated on `kind === "career"` and the user's side being in the game: CPU-vs-CPU bracket games (`runCpuMatchInto`), the opponent's roster, duel and ranked record nothing. There is no instant-sim/bulk path for the user's gold games to cover. Bracket matches carry no stable game id, so the run counts its own settled user games (`career.highlightsSeq`, same save as the rows) and the gameId is `${runId}:${seq}` — a new tier is a new runId, so rows carried over on the cloned roster never collide with the new run's. Re-settling the same game (a double result screen) is a no-op via the settled game's fingerprint kept on the run (`career.highlightsLastKey`: opponent, score, the user side's box line), on top of `appendHighlight`'s per-gameId dedupe. A player absent from the box, or with `min 0`, gets a DNP row.

**Old and foreign saves.** No `highlights` field reads as empty and recording starts from the next settled game; corrupt or foreign rows are dropped by `cleanHighlights` on read and on the next settle, never thrown on; serialize/revive round-trips rows + seq + fingerprint and re-saving does not inflate.

**Reader.** The player detail page's My Card tab now shows one labelled section per mode that has rows — "最近五场（我的赛季）" and "最近五场（金币晋级赛）/ Last five games (Gold Ladder)" — same shared `highlightLineHtml` (facts first, type name second, never a grade; steady and DNP rows as they are), honest empty state when neither has rows. `app.js` hands the view each mode's copy rows for that card id, scoped to the owning account: the My Team season by its `ownerAccountId` (slice 2), the gold run by the session save's visibility (another account's or the guest's run is never read; the live run, else the saved run). No browser QA on the VM that shipped this (no Chromium) — Mac QA owed.

**Not done**: hosted league, Reborn teammates / teammate-league, the Academy reader, roster-card readers, and the richer types that still need an engine counter (fourth-quarter bursts, go-ahead plays, signature/takeover moments).

## Fifth slice shipped (B183 / P1-2, 2026-12-15): hosted league, stored in the league's own account state

Same storage scope and row shape as slices 2–3, now for the hosted league. (Slice 4, shipped the same day, recorded Career GM seasons through the same recorder; its reader page is still a later slice, so the detail page shows no Career GM section yet.)

**Where it lives.** The hosted squad is built from collection cards, so there is no mode copy of the card to write on — and rows are never written onto a collection card or a base-library object. They live in the league's own account state, keyed by card id: `account.hosted.highlights = { [cardId]: rows }`, beside `workload`, which is keyed the same way for the same reason. Measured on a real settled day: 140–199 bytes/row (avg 168), five rows for a 10-man squad ≈ 8.4 KB. Keys are not pruned when a card leaves the squad (no silent delete; a returning card's history is still there, and only squad members ever gain rows). Turning the plan off or changing it keeps the rows, exactly as it keeps the log and workload — they are the squad's history, not the plan's, and day:index gameIds only move forward, so kept rows never collide with new ones.

**One settlement point.** `settleSteps` in `data/hostedLeague.js`. `createHostedPlayGame` now also returns `box`: one line per squad member (`{ id, card, stats }`, the fields `highlightOf`/`rateGame` read; `stats: null` when he is not in the sim's box), the opponent never included. Settlement copies the card before handing it to the same pure `recordTeamHighlights` slices 2–4 use — one classifier, one row shape — and keeps only the copy's rows, under the card's id. A squad member absent from the box, or with `min 0`, gets a DNP row. The gameId is `hosted:day:index`, the same (day, index) the game seed is hashed from: re-settling the same days replays the same box and `appendHighlight` dedupes by gameId, so no row duplicates. At 20 games a day the last five are usually same-day; that is fine and honest. Rows accumulate in a local map and are written only with the rest of the settlement, so the account-switch abort covers them too — nothing is written. An older `playGame` without `box` records nothing and settles exactly as before (gold, XP and the day log identical, pinned by test). Gold/XP/taper/weekly-cap/workload rules, `sim.js`, `recentGames`/form and every economy number are untouched.

**Old and foreign saves.** No `highlights` field reads as empty (`hostedState` defaults it, so `setHostedPlan`/`clearHostedPlan` carry it through instead of dropping it); corrupt or foreign rows are dropped by `cleanHighlights` on read and on the next settle, never thrown on, and a card left with no clean rows loses its key.

**Reader.** The player detail page's My Card tab gains a third labelled section — "最近五场（托管联赛）/ Last five games (Hosted League)" — shown only when it has rows, same shared `highlightLineHtml` (facts first, type name second, never a grade; steady and DNP rows as they are), honest empty state when no mode has rows. Hosted rows store the opponent key (`CHI|1996`); it is labelled per language at render ("1996 公牛" / "1996 Bulls") through `opponentLabel`, extracted from `hostedView.js` into `ui/opponentLabel.js` so both readers share it. `app.js` hands the view the active account's own `hosted.highlights[cardId]` — scoped to that account by construction. No browser QA on the VM that shipped this (no Chromium) — Mac QA owed.

**Tests.** `tests/hostedHighlights.test.js`, 7 tests: rows written incl. DNP/absent with collection/base cards untouched, next day appends and keeps five, re-settling the same day is a no-op, a box-less `playGame` settles identically, old/corrupt state and plan on/off, the account-switch abort writes nothing, the reader in both languages, and a real settled day end to end. Mutations: removing the cap fails 4, skipping DNP/absent men fails 1; removing the gameId dedupe is not observable through hosted settlement alone (a whole day is 20 games against a cap of five, so a replay rebuilds the same last five) and is pinned where it is observable, in `highlights.test.js` (2 failures there and in the gold tests).

**Not done**: the Academy reader, roster-card readers, the Career GM reader page (slice 4 recorded the data), and the richer types that still need an engine counter (fourth-quarter bursts, go-ahead plays, signature/takeover moments). (Reborn teammates shipped as slice 6, below.)

## Sixth slice shipped (B183 / P1-2, 2026-12-15): Reborn teammates, stored keyed by person in the run's own state

Same storage scope and row shape as slices 2–5, now for the hero's Reborn teammates — the last mode whose players had no last-five record.

**Audit first.** Reborn games settle at exactly one point: `playGame` in `reborn/season.js`, where the hero's `seasonLog` row is appended. Live games, instant/bulk (`playSeason` loops `playGame`) and playoffs (`playPlayoffGame` passes a `gameOverride` into the same `playGame`, with a pseudo-season whose index continues the year's game count) all reach it, so no per-path wiring was needed. Teammates do **not** persist as cards in reborn state — `teamOf` rebuilds them from roster rows every game (`rosterCards`) — so there is no mode copy to write on, and rows are never written onto a collection card or a base-library object.

**Where it lives.** Keyed by person in the run's own state, mirroring hosted slice 5: `reborn.teammateHighlights = { [bref|id]: { name, nameEn, pos, rows } }` (name/pos ride along because the reader has no roster card to look them up on). Measured on a real 11-man roster after five games: 9.4 KB total, ≈857 bytes/man. Keys are not pruned when a teammate leaves (no silent delete; a returning teammate's history is still there) — a long career therefore accumulates departed men at that per-man size, and the reader only shows the latest game's roster. The hero is **not** recorded here: slice 1 derives his last five from `seasonLog`, unchanged, so he is never double-recorded.

**One settlement point.** In `playGame`, right after the `seasonLog` append, `recordTeammateHighlights` (`reborn/teammateHighlights.js`) copies each teammate card, seeds the copy with his stored rows, runs the same pure `recordTeamHighlights` slices 2–5 use — one classifier, one row shape — and keeps only the copy's rows. It records the **full roster**, not just tonight's dressed men: a teammate out tonight (absent from the sim box) or with `min 0` gets a DNP row. The gameId is the existing `gameEvidenceId(seed, year, game)` the hero's log row already carries — deterministic, unique across regular season and playoffs (the playoff pseudo-season index continues the count), and `appendHighlight` dedupes by it, so re-settling the same game is a no-op. Trust, growth, form/`recentGames`, the market and every economy number are untouched; `sim.js` is untouched.

**Old and foreign saves.** No `teammateHighlights` field reads as empty and recording starts from the next settled game; corrupt entries/rows are dropped by `cleanTeammateHighlights`/`cleanHighlights` on read and on the next settle, never thrown on.

**Reader.** There is no general teammate display surface in Reborn (the locker-room panel is `?exp=glue` only), so the smallest honest one sits next to the hero's panel on the Reborn home: "队友最近五场 / Teammates' last five games", one expandable entry per man from the latest settled game (absent men included), same shared `highlightLineHtml` (facts first, type name second, never a grade; steady and DNP rows as they are), honest empty state on an old save that has played games but recorded no teammates yet, nothing at all on a fresh run. No browser QA on the VM that shipped this (no Chromium) — Mac QA owed.

**Tests.** `tests/rebornTeammateHighlights.test.js`, 5 tests: write incl. DNP/absent with hero/roster/base cards untouched, cap 5 over 7 games + idempotent re-settle, old-save/corrupt safety + departed men kept, a real `playGame` settling the full roster (second game appends, replay from the same input identical), the reader in both languages with empty states. Mutations: removing the cap (both truncations — `appendHighlight` and the `cleanHighlights` read cap; either alone is masked by the other) fails 1, skipping DNP/absent men fails 3, removing the gameId dedupe fails 1.

**Not done**: the Academy reader, roster-card readers, the Career GM reader page (slice 4 recorded the data), and the richer types that still need an engine counter (fourth-quarter bursts, go-ahead plays, signature/takeover moments).

## Seventh slice shipped (B183 / P1-2, 2026-12-15): My Team roster-card reader

Read-only; no new storage, no writes. Slice 2 stored the rows on the season-copy cards and read them in the player detail page; this slice reads them on the roster itself.

**Audit first.** Neither lineup file carries the season-copy cards: `myTeamLineupView.js`/`myTeamLineupScreen.js` render `ownedCards(account)` — collection cards, which by design never carry `highlights` — and the clubhouse's court/wall likewise render collection cards. The surface that already receives the live season is the clubhouse season center (`getSeason: () => readMyTeamSeason()` in `app.js`, passed through `clubhouseSummary`), so the reader sits there, next to the season report, in both the live and finished branches.

**Reader.** `rosterHighlightsOf(account, season)` in `myTeamClubhouseView.js` reads `season.teams[userTeamId].players[].highlights` through `cleanHighlights` (cap five, stored order, corrupt rows dropped, never thrown on) and returns null — showing nothing — unless `season.myTeam.ownerAccountId === account.id`, so another account's or a guest's season is never shown. The panel is one closed `<details>` ("阵容最近五场 / Roster's last five games") with one expandable entry per roster player, rows rendered by the same shared `highlightLineHtml` as player detail and the Reborn teammate panel (facts first, type name second, never a grade; DNP rows shown), and an honest per-player empty state before the first recorded game. No `app.js` change was needed; `sim.js`, `recentGames`/form, market, growth and economy untouched. No browser QA on the VM that shipped this (no Chromium) — Mac QA owed.

**Tests.** `tests/myTeamRosterHighlights.test.js`, 4 tests: expandable entries with rows incl. DNP in zh/en (row HTML pinned verbatim to `highlightLineHtml`'s own output, so forking the renderer fails), honest empty state + no-season no-panel, foreign/guest season shows nothing + corrupt rows/entries read empty + cap/order as stored, and rendering never mutates the season copy. Mutations: removing the reader fails 2, breaking the empty state fails 1, forking the row renderer fails 1, dropping the ownership gate fails 1.

**Not done**: the Academy reader, the Career GM reader page (slice 4 recorded the data), and the richer types that still need an engine counter (fourth-quarter bursts, go-ahead plays, signature/takeover moments).

## Eighth slice shipped (B183 / P1-2, 2026-12-15): gold roster-card reader

Read-only; no new storage, no writes. Slice 3 stored the rows on the run/save-copy cards and read them in the player detail page; this slice reads them on the gold roster itself.

**Audit first.** The market roster (`renderMarketRoster` / `marketOwnedCard` in `app.js` / `marketCards.js`) is the one gold surface that already receives the save-copy cards (`renderMarketRoster([c.team], …)` for a career run; duel passes its two sides instead). The scout board carries only slim starter names, and collection/base-library cards never carry rows. The owned cards themselves are drag/drop + sell-button + position-editor heavy, so the panel is **not** inside a card: it sits after the position rows in the same roster box, outside every draggable element, so expanding it cannot start a drag, hit a sell button, or disturb a position editor (the phone roster toggle hides/shows it with the roster).

**Reader.** `js/ui/goldRosterHighlightsView.js` (pure view module): `goldRosterHighlightsOf(career, { visible })` reads `career.team.players[].highlights` through `cleanHighlights` (cap five, stored order, corrupt rows dropped, never thrown on) and returns null unless `kind === "career"` and the caller passes the session save's visibility — `app.js` passes `visible: !sessionHidden()`, exactly slice 3's player-detail gating, so another account's or the guest's run is never read and duel/ranked never show gold rows. The panel is one closed `<details>` ("阵容最近五场（金币晋级赛） / Roster's last five games (Gold Ladder)") with one expandable entry per roster player, rows rendered by the same shared `highlightLineHtml` as player detail and slices 6–7 (facts first, type name second, never a grade; DNP rows shown), and an honest per-player empty state before the first recorded game. `app.js` wiring is minimal: `renderMarketRoster` gained an optional trailing `extraHtml` appended after the position rows, passed only at the two career call sites (duel passes nothing). `sim.js`, `recentGames`/form, market economy, growth untouched. No browser QA on the VM that shipped this (no Chromium) — Mac QA owed.

**Tests.** `tests/goldRosterHighlights.test.js`, 4 tests: expandable entries with rows incl. DNP in zh/en (row HTML pinned verbatim to `highlightLineHtml`'s own output, so forking the renderer fails), honest empty state + no-roster no-panel, foreign/guest (not visible) and duel/ranked hidden + corrupt rows/entries read empty + cap/order as stored, and rendering never mutates the save-copy cards. Mutations: removing the reader fails 2, breaking the empty state fails 1, forking the row renderer fails 1, dropping the ownership/kind gate fails 1.

**Not done**: the Academy reader, the Career GM reader page (slice 4 recorded the data; its placement is the owner's call), and the richer types that still need an engine counter (fourth-quarter bursts, go-ahead plays, signature/takeover moments).

## Ninth slice shipped (B183, 2026-12-15): the fourth-quarter burst, first engine counter

The first richer type: "scored 12 in the fourth" is now provable, because the engine records it. Pure recording — no RNG consumed, no decision reads it, and the golden hashes are byte-identical (verified: `simRng` 20 seeded games, the coach-personality checksums and `gameTally` all pass unmodified; nothing was re-recorded).

**Where the counter lives, and why not in `stats`.** `p.qpts = [Q1, Q2, Q3, Q4, OT]` on the sim player, incremented at the engine's only two scoring points (a made field goal, a made free throw; every OT period folds into the last slot). It is deliberately **not** a field of `emptyStats`: the box-line golden checksums hash every `stats` value, so any new stats field — even a scalar zero — moves them, and a recording counter must not. For the same reason it rides only the **final** snapshot (`snapshot(true)`: the `runFast` return and the `onEnd` payload, the two snapshots settlement reads); mid-game snapshots — every event and tick, whose JSON the golden hash covers — are byte-for-byte what they were. First attempt put it in every snapshot and the odd-seed golden hashes moved; that design was rejected, not re-recorded.

**Persistence audit.** Everywhere a box line is kept, the fields are explicit, so the split rides along nowhere by accident: `recentGames`/`lastGame` (form's game row), the season `resultsLog` compact box (explicit fields, stats spread — the split sits beside stats, not in it), player-season accumulation, and `_lastSnap` (stripped on save). Two places keep it on purpose: the hero's `seasonLog` row gains `qpts` (~18 bytes/row) so slice 1's derived highlight can prove the burst, and the live-game save (`exportState` clones both teams whole, ~18 bytes/man, transient). Stored highlight rows are unchanged in shape: a burst main row measures 158 bytes, a burst-secondary row 194 (its figure is a fourth fact; the cleaning cap rose 3 → 4 for it).

**Unknown is not zero.** `quarterSplitOf` trusts a split only when it is five non-negative integers summing exactly to the points. No counter (old save, a mode whose box lacks it), a corrupt shape, or a short split (a game resumed from a save written before the counter existed — the counter starts empty at the resume, so pre-save points are missing and the sum falls short) all read as unknown: the highlight is exactly what the box line alone gives, never a fabricated "no burst". An old log row without the full line stays unclassified even if a split rides along.

**Classification.** Threshold **10+ points in Q4 alone** (OT is its own figure, never folded in), measured with `scripts/measure/highlight-q4.mjs` (80 seeded 2016 games, 1920 player-games, splits summing to points in every case): Q4 ≥ 10 is 1.61% of men who played (~0.4 a game both teams), the same rarity class as `scoring_hot` (1.9%, slice 0); ≥ 12 would be 0.68%. On a quiet night (steady/poor/cold/sloppy/limited — a cameo that explodes in the fourth is a burst, not "limited minutes") the burst takes the headline as type `q4_burst`, facts `[q4pts, (otpts), pts]`; next to a real main story it is the first secondary (`q4burst`, cap still two) with its figure appended to the facts, so the second story carries its number. Rendering is the shared `highlightLineHtml`, facts first, both languages ("12 末节分 · 24 分 — 末节爆发" / "12 Q4 pts · 24 pts — Fourth-quarter burst").

**Settlement.** Slices 2–6 pick it up through the shared recorder: `recordTeamHighlights` passes the roster entry's split beside its stats. Season/My Team/Career GM and gold read the final snapshot's roster; Reborn teammates read the live sim roster; the hero derives from `seasonLog`; hosted's box (`hostedPlay.boxOf`) now carries the split beside the line and `hostedLeague` forwards it. A roster entry without a split records exactly as before.

**Tests.** `tests/highlights.test.js` +6 (15–20): a real seeded game's splits sum to every man's points and to the team score, only the final snapshot carries them, never inside `stats`; a resumed pre-counter save neither crashes nor fabricates; threshold boundary (10 yes, 9 no), OT separation, cameo override, secondary placement and cap; unknown/corrupt/short splits byte-identical to the no-split highlight; stored-row round-trip and recorder pickup with/without the split; bilingual facts-first render. `rebornTeammateHighlights` test 4 now also pins the hero log row's split summing to his points. Mutations: removing the field-goal increment fails 1, removing the free-throw increment fails 1, threshold 9 fails 1 / 11 fails 3, removing the sum guard fails 2. No browser QA on the VM (no Chromium) — Mac QA owed, as with slices 2–8.

**Not done**: the Academy reader, the Career GM reader page (slice 4 recorded the data; its placement is the owner's call), and the richer types that still need their own counter (go-ahead plays, signature/takeover moments).
