# Which modes use an account card's training, growth and stars

**FINAL OWNER DECISION (2026-12-15, do not ask again).** The test is the **competitive rules and where the roster comes from, NOT
whether the opponent is a human or the CPU.** Collection-based play uses the cards as the player trained them; standardised
competition uses base ratings.

| Mode | Account training / growth / stars |
|---|---|
| My Team regular season | **applies** |
| My Team playoffs | **applies** |
| Hosted league | **applies** |
| Friendly free duel (own collection) | **applies** |
| Ranked (the local ladder AND the online ladder) | **does not apply** (base ratings) |
| Standardised competitive duel | **does not apply** (base ratings) |
| Gold Challenge | does not apply |
| Career GM | does not apply |
| Reborn | does not apply |
| Historical challenge | does not apply |
| Legends Cup | decided by the roster's source and the event's rules (see "Not decided here") |

UI copy: **Standard play**: base ratings, training growth does not count. **Free duel**: your collection as you trained it.
**Hosted league**: your trained collection roster.

History: the first audit (against `origin/main` `3c393284`) found every mode that existed already matched this, except the
local Ranked button, which I had read as "only real PvP is ranked" and left on trained cards. The owner rejected that reading
(it is not accurate: the rules decide, not the opponent), so Ranked is now standardised (`rankedTeam`, below).

## The one entry point

Every mode that wants an account's cards calls `resolvePlayers(ids, account, pool, options)` (`js/data/account.js`), which runs
`applyCardMods` (stars, growth, training, hidden roll, skills). Nobody filters attributes on their own. The only option is
`includeBreakthrough`: competitive callers pass `false`, which strips the soul-breakthrough skill and nothing else.
A mode that must not use growth simply does not read `account.cardMods` at all.

## The matrix

| Mode | Uses account growth? | How (file) | Pinned by |
|---|---|---|---|
| My Team lineup, season, playoffs | yes | `resolvePlayers(ids, account)` in `js/myteam/lineup.js` | `accountGrowthEnabledModes` |
| Hosted league | yes (breakthrough stripped) | `hostedSquad` in `js/data/hostedPlay.js` | `accountGrowthEnabledModes` |
| Single-player duel vs gallery legends | yes (breakthrough stripped) | `ownedDuelists` in `js/duel/duelStore.js`; the legend side is `resolvePlayers([id])` with no account, i.e. base cards | `accountGrowthEnabledModes` |
| Season setup, "account roster" button | yes | `accountToTeam` (`js/app.js`) | none (same resolver as My Team) |
| Ranked (排位赛, local ladder vs CPU) | **no**: base ratings (changed 2026-12-15) | `rankedTeam` → `accountToTeam(..., { standard: true })` → `resolvePlayers(ids, null)` | `rankedStandardRoster` (3 behaviour tests + the button is pinned to `rankedTeam`) |
| Gold Challenge, Career GM, Reborn, coaching, `js/modes` | no | never read `cardMods` | `accountGrowthIsolation` |
| Online play (ranked queue and friendly rooms, real player-vs-player) | no | rosters come from the server's own economy ledger and base card pool; client fields are ignored | `accountGrowthIsolation` (source) + `onlineGrowthIsolation` (real WebSocket, see below) |

There is no local "standardised duel" and no PvP mode that uses account cards, so the fairness half of the decision has
nothing to change today. When a standardised mode is built it should simply not call `resolvePlayers` with an account
(base cards), not add a second filter or an option. Adding that option now would be code for a mode that does not exist.

## Ranked: decided (owner, 2026-12-15, final)

The local Ranked button is standardised competition. `accountToTeam(account, name, { standard: true })` still picks the roster from
the account (best twelve, one per person, the account's coach and tactic) but resolves every card against **no account**, so it
plays at base rating: no training, growth, stars, hidden roll or learned skills. `rankedTeam(account)` is the single named entry
the Ranked button uses; the My Team season "account roster" button keeps the default (trained) path. No new entry point or mode
was added. There is still no separate local "standardised duel": the existing single-player duel is the free duel and keeps
trained cards; a future standardised duel must call `resolvePlayers` without an account, not add a second filter.

## Behaviour pins

- `accountGrowthReachesSim.test.js`: a real `GameSim` holds the trained rating (My Team, hosted league).
- `rankedStandardRoster.test.js`: Ranked's team carries base ratings for every card while the default team carries the training,
  the roster/coach still come from the account, and the Ranked button is wired to `rankedTeam` (2 mutations caught).
- `onlineGrowthIsolation.test.js`: **real WebSocket server, two logged-in clients**; the ranked queue and a friendly room both carry
  forged `cardMods` / `players` / `cards` / `ratings` / `playerIds`, and the ratings the engine holds (`joined`) equal the server's
  base cards field for field and the server-side roster ids. Mutations caught: server boosting cards (3 red), `create` trusting
  client `cards` (1 red). The over-the-wire check covers the engine's roster ratings (`scoring/defense/pass/rebound/steal/block/speed/strength`
  as exposed by the snapshot), not every internal field.

## Not decided here

- Legends Cup and other tournaments: "depends on the roster's source". Only two places build a team from the account
  (`accountToTeam`: Ranked and the season setup's account-roster button) and the other `resolvePlayers` callers are collection,
  recycle, gacha, training and showcase screens. No tournament reads the account roster, so there is nothing to split yet.
- The breakthrough-skill strip for hosted and duel stays as it was (it is a separate, earlier decision).
