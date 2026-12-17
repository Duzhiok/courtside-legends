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

## Ranked: decided (owner, 2026-12-15, later the same day)

The owner's table says "ranked competition: no" and "standardised duel: no", and that where the game does not tell
friendly duels from ranked ones I audit the existing entries and invent no mode. The audit above is that: the only
player-vs-player ladder (online, `mode: "ranked"`) never reads `cardMods`, and there is no standardised duel to strip.
**Decision made without explicit guidance:** I read "ranked" as that PvP ladder. The local **Ranked** button is a
single-player ladder against the CPU that shares My Team's roster and sells "本命涨经验", so it keeps trained cards
(fairness has no opponent to be unfair to, and stripping it would contradict "My Team regular season: yes").
It is one line to change if the owner meant the button: `resolvePlayers(..., null)` in `accountToTeam` for that path.

The behaviour-level pin (`accountGrowthReachesSim.test.js`) goes one step past the resolver: it builds a real `GameSim`
and reads the rating the engine holds for the trained player (My Team, hosted league), with a mutation that makes hosted
ignore the account turning it red. Online is pinned structurally only (`accountGrowthIsolation`): a wire-level test needs
a live WebSocket server and the protocol carries no card data, so I did not build one.

## Not decided here

- Legends Cup and other tournaments: "depends on the roster's source". Only two places build a team from the account
  (`accountToTeam`: Ranked and the season setup's account-roster button) and the other `resolvePlayers` callers are collection,
  recycle, gacha, training and showcase screens. No tournament reads the account roster, so there is nothing to split yet.
- The breakthrough-skill strip for hosted and duel stays as it was (it is a separate, earlier decision).
