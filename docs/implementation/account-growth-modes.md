# Which modes use an account card's training, growth and stars

Audit 2026-12-15 (Code Puppy), against `origin/main` `3c393284`. Owner decision the same day: trained cards count in My Team and
hosted league; fair, standardised competition must not. **Result: every mode that exists today already behaves the way the
decision says. No gameplay code changed.** The two test files below now pin both sides.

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
| Ranked (排位赛) | yes, see the question below | `accountToTeam` (`js/app.js`) | none |
| Gold Challenge, Career GM, Reborn, coaching, `js/modes` | no | never read `cardMods` | `accountGrowthIsolation` |
| Online play (the only real player-vs-player) | no | the server never reads `cardMods` | `accountGrowthIsolation` |

There is no local "standardised duel" and no PvP mode that uses account cards, so the fairness half of the decision has
nothing to change today. When a standardised mode is built it should simply not call `resolvePlayers` with an account
(base cards), not add a second filter or an option. Adding that option now would be code for a mode that does not exist.

## One open question for the owner: ranked

The decision table lists "ranked competition: no, to keep it fair". The game's **Ranked** button (`data-mode="ranked"`,
`startRankedMatch` in `js/app.js`) is not player-vs-player. It is a single-player ladder: your best twelve cards against a CPU
team (`autoFillTeam`, stronger every three wins), paying gold and growth XP. Its own card text sells the growth loop ("本命涨经验").
Stripping growth there would also contradict "My Team regular season: yes", because both use the same roster.

So I left it as is, which matches reading "ranked" in the decision as a future player-vs-player ladder. If you meant the current
Ranked button, say so; that is a gameplay change (it would need `resolvePlayers(..., null)` for that path plus a re-measure),
not a refactor.

## Not decided here

- Legends Cup and other tournaments: "depends on the roster's source". Only two places build a team from the account
  (`accountToTeam`: Ranked and the season setup's account-roster button) and the other `resolvePlayers` callers are collection,
  recycle, gacha, training and showcase screens. No tournament reads the account roster, so there is nothing to split yet.
- The breakthrough-skill strip for hosted and duel stays as it was (it is a separate, earlier decision).
