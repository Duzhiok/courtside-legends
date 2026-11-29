# B160 - Playing time and rotation competition (Player Reborn)

Owner-approved 2026-11-28. Why: PA3 teammate play, signature awakening, rivalries, autonomy and clutch moments all need minutes on the floor, and a bench rookie gets very few (17% of games at 8+ minutes, measured in the skills M1a work). Goal: a real rotation-competition mechanism built step by step, not "raise every rookie's minutes" and not a second trust system.

Career path the owner wants to support: fringe player (tryouts, practice, garbage time) -> regular reserve (steady play, coach tasks) -> core rotation / sixth man (leads the second unit, takes a starting vacancy) -> starter (steady output, teammates' trust, tactical autonomy) -> team core (clutch takeover, shapes the team's tactics). That is the target path, not what is built today.

| Stage | What | Status |
|---|---|---|
| C1 | Roster vacancies (injury / trade gaps) | **shipped 2026-11-28** (this doc) |
| C2 | Garbage-time chances for fringe players | next |
| C3 | Same-position competition and a visible depth chart | planned |
| C4 | Preseason, tryouts, coach assessments | backlog |
| C5 | Ask for more minutes, a starting spot, or a trade | backlog |

## 1. C1: what shipped

### 1.1 The finding that shaped it
`roleForTrust(trust, { vacancy })` has always accepted a vacancy, and nothing ever passed it. The reason is upstream: **Reborn runs every game (his and the league's) with `injuries: false`, and nothing in it trades anyone.** There was no "teammate is hurt" signal to wire. Inventing injuries was ruled out.

### 1.2 The honest signal: history's games played
Every roster row carries `gp`, the games that player really played for that team that season. A rotation player with far fewer games than his team played really missed that time (an injury, or joining or leaving mid-season: the data has one row per player-season, so the two cannot be told apart, and this doc does not call it "injury"). WHO is out and for HOW LONG is the data; WHEN is not in it, so each absence is one **seeded contiguous window** over the season (an absence is a stretch, not a coin flip each night). Nothing is stored: the window is recomputed from the run's seed, so a reload agrees. `js/reborn/availability.js`.

### 1.3 The rule (next man up), all three needed
1. **The team is short-handed**: tonight's healthy rotation men (>= 10 mpg) are `SHORT_BY = 2` or more fewer than **this team's own usual** (the sum of every rotation man's games-played share, hero excluded).
2. **A real rotation player is out at a position the hero can cover**: >= 14 mpg, position on the PG-SG-SF-PF-C line within one step (a point guard does not replace a center).
3. **There are real minutes to take**: the absentee's real mpg is more than the hero's current role gives him.

It then lifts the hero **one tier** (the existing `roleForTrust` vacancy rule), for that game only. Trust, not the loan, is what keeps a role: what he does with the minutes moves trust by the existing performance rule, and the next game's role is `roleForTrust(trust)` with no loan. The game is judged against the lifted tier's expectation (`expectedGameScore`), not his old one. An opening that lifts nothing (he already starts) is not an opening: no flag, no line.

The same short-handed rule decides whether an absence changes a game **for both teams**: an absence that does not exhaust a bench changes nothing, so about 90% of games keep exactly the roster they always had (default path untouched). The absent really are not in the sim's roster (checked on the opponent's box score).

### 1.4 What the player sees
In the post-game report (`describeVacancy`): `Opening: <up to two names> (N games this season) [and K more] out, the team is short-handed, so the coach moved you up from X to Y for tonight. It is a loan, not a promotion: how you play with it decides whether it stays.` The game after the stretch: kept ("the coach now has you at Rotation, above where you started: that was earned, and the opening ending does not take it away") or back ("you are back at Garbage time; to keep a higher spot the next chance has to count for more"). The season log flags the games (`open: true`).

### 1.5 Measured (real data, real GameSim; `scripts/measure/vacancy-reach.mjs`)
- **The first, obvious rule was wrong**: "any covering teammate who really played more is out" opened a tier for a garbage-time rookie in **46% (C) to 84% (SF)** of games and 93.5% of games had someone out. That is "every rookie one tier up forever", exactly what the owner ruled out. It also removed ~1.5 players from every game of both teams (the whole default path moved).
- **Two more wrong turns, both measured**: a per-position depth count gave PG rookies 5x the openings of SG (the data labels almost nobody PG: PG 1,306 rows vs SG 8,281); an absolute "7 or fewer healthy men" was ~4% in some eras and a 48%-of-games outlier for one churned roster. The usual-relative rule above is era- and roster-robust.
- **Final, 150 real team-seasons**: 10.8% of games have a roster changed by a real absence; a garbage-time rookie gets an opening in 7-11% of games by position (PG 9.6, SG 10.7, SF 10.7, PF 10.0, C 6.7); per season median 4-6 games, p90 23-24, **33-57% of team-seasons offer none**. By era 4% (1950s-70s) to 13% (since 2000: load management is real).
- **12 real Reborn rookies x a full schedule (984 real games)**: **3.7%** of games had an opening (36), uneven by team: 4, 0, 0, 20, 0, 0, 0, 0, 8, 0, 0, 4 games. Every one lifted exactly one tier (36/36). With an opening, minutes: garbage 3.6 -> 19.2, end of bench 15.6 -> 26.1, rotation 23.0 -> 29.8, DNP 2.9 -> 5.3 (4 games). Trust per game: garbage -0.26 -> +0.31, end of bench -0.95 -> +1.73 (small samples).

### 1.6 Found on the way
- **Practice bonus bug the opening would have caused**: the weekly practice trust is +4 for a DNP ("practice is how you get back") and +2 otherwise, and it read the role he played tonight, so an opening cut a DNP's bonus in half. `updateTrust` now takes `standing` (the role the coach really has him at; defaults to `role`, so old calls are unchanged); the game is still judged against the lifted tier.
- **A report line was mislabelled every time an opening happened**: the trust line named the NEXT game's role ("End of bench expected 7") with the played tier's number (7 is rotation's; end of bench is 4). It now names the role he was judged as.
- **Custom short schedules**: windows were laid over the schedule's own length, so on a one-game schedule "missed 38% of the season" became "missed the one game" for certain (Shaq 1997 was always out: two enforcer-egg tests caught it). Windows are laid over at least `NOMINAL_SCHEDULE = 82`.
- **My own overpromise**: the "opening is over" line first said "that was earned, and it stays". His trust can still fall, so it now says "the opening ending does not take it away".
- A first draft listed four names in one line; it names two and counts the rest.
- A first browser run looked like English and Chinese diverged (a 23-game stretch vs a 10-game one); the rig's "thin world" was far more extreme than real data (everyone 75% absent), and the two runs started with different openings, so it was not chased further. Not proven either way.

### 1.7 Verification
- `tests/rebornVacancy.test.js`: 18 tests (position line, schedule follows the team, windows, a deep team is never changed, a short-handed team loses its missing men / never the hero / never below nine dressed, next-man-up rules, one tier, practice bonus by standing (unit and in a real game), the opening ends honestly, a strong stretch keeps the tier and a poor one gives it back, the report lines and screen, absent opponents really not in the box score, an opening that lifts nothing is not reported, replay determinism, short schedules). 15 + 3 mutations, all caught.
- Existing tests: no existing test was changed. The enforcer-egg tests (one-game schedules) guard the schedule fix.
- Real browser (`scripts/qa/reborn-vacancy.mjs`; desktop 1440 + mobile 390, zh + en, real clicks through a new historical run; the page is served a "thin world" roster so openings happen): the report names the opening with the real names and games played, the role moves one step, "a loan, not a promotion", the game after the stretch says kept / back, the flag is saved and survives a reload, English has no Chinese or full-width punctuation, no overflow, no page errors.
- Full suite before the last fix: 4566/4568 (the two enforcer-egg one-game tests, root-caused above and fixed); after it, every test that calls `playGame` / `playSeason` (32 files, 389 tests) passes.

### 1.8 Limits (honest)
- **C1 alone gives few openings** (3.7% of real games, 8 of 12 rookies saw none in a season). That is what real data without invented injuries supports. It is a rare event, not the engine of playing time; C2 and C3 have to carry the frequency. If a firmer feel is wanted, `SHORT_BY = 1.5` is roughly 15% of games (measured in the exploration), an owner call, not changed.
- `gp` mixes injuries with mid-season arrivals and departures: the report says "games this season", never "injured".
- The window's position in the season is simulated, only its length and who are real.
- A "returning" teammate does not displace the rookie by rule; only his trust-based role applies once the loan ends.
- The report still sits at the bottom of a long Reborn page (below the awakening and fragments blocks): on a phone it takes about three screens of scrolling to reach. Not changed here.
- No pre-game "tonight you may get minutes" preview: the opening is known only when the game is built.
- Parameters (`SHORT_BY`, `MIN_ABSENT_MPG`, `ROTATION_MPG`, `MIN_MISSED_GAMES`, `MIN_DRESSED`) are first values on measured data, not tuned against play.
