# B160 - Playing time and rotation competition (Player Reborn)

Owner-approved 2026-11-28. Why: PA3 teammate play, signature awakening, rivalries, autonomy and clutch moments all need minutes on the floor, and a bench rookie gets very few (17% of games at 8+ minutes, measured in the skills M1a work). Goal: a real rotation-competition mechanism built step by step, not "raise every rookie's minutes" and not a second trust system.

Career path the owner wants to support: fringe player (tryouts, practice, garbage time) -> regular reserve (steady play, coach tasks) -> core rotation / sixth man (leads the second unit, takes a starting vacancy) -> starter (steady output, teammates' trust, tactical autonomy) -> team core (clutch takeover, shapes the team's tactics). That is the target path, not what is built today.

| Stage | What | Status |
|---|---|---|
| C1 | Roster vacancies (injury / trade gaps) | **shipped 2026-11-28** (this doc) |
| C2 | Garbage-time chances for fringe players | **shipped 2026-11-29** (section 2) |
| C3 | Same-position competition and a visible depth chart | **C3a shipped 2026-11-29** (section 3: the picture and the coach's reading; competition does NOT decide a role, see 3.4) |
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

## 2. C2: garbage time

### 2.1 The finding that shaped it
The engine has a garbage time (`isGarbageTime`: 4th quarter or overtime, up 20+, the LEADING team's starters sit), but it returns false for a quiet sim ("live games only, so season-sim outputs don't move"), and **every Reborn game is quiet**. So in Reborn "garbage time" was only the NAME of the tier under trust 30 (a 4-minute target spread over the game), never a game state: the 4 minutes had nothing to do with the score, and the engine could not tell a decided stretch from any other. "Reuse the existing garbage-time rule" therefore needed a switch, not just wiring.

### 2.2 What shipped
- **A default-off switch** (`sim.garbageTimeQuiet`): one caller opts a quiet sim in. `playGame` turns it on for Reborn's own games (`garbageTime: false` is the old behaviour). Every other quiet sim (the league's games) keeps its old rotation and its outputs.
- **Decided time, per possession, for the hero** (`js/reborn/decided.js`): the 4th quarter or later with a margin of 20+ either way (20 is the engine's own number). Symmetric on purpose: "the game is over" does not depend on the side you are on. A possession counts when it STARTED decided; only the hero's own change in it is added. Game Score is linear in the counting stats, so the line splits exactly (no minutes-share approximation needed).
- **Trust** (`updateTrust`): only the performance part is a per-game accumulation, so only it is split. The decided part counts for 0.5 (good and bad alike): its surplus over the share of the role's expectation it was owed (by minutes) is cut by half. NOT "the whole game times 0.5": 15 ordinary minutes + 5 decided ones moves trust by the 5 decided minutes' worth, and a decided stretch at exactly the expected pace changes nothing. A game with no decided time is judged exactly as before (property-checked). Practice trust, and the clutch/agency parts (clutch is close-and-late by definition), are not game-time accumulations and are untouched.
- **Key-game awakening evidence** leaves decided time out: the evidence carries a `key` line (the whole line minus the decided counts, including the per-zone self-created makes) and the six key-game checks read it. Ordinary evidence (what qualifies a game) keeps the whole line. Older stored games have no `key` and read as before.
- **Unchanged and still valid in full, as asked**: stats, growth XP, skill proficiency, ordinary awakening evidence, teammate interactions, rivalry meetings.
- **The player is told** in a card, "Last game's chance", drawn in the play group (the vacancy line of C1 moved into the same card): the game was decided, how long he played in it, that it is a chance to earn a place, what counts (stats and growth in full, trust half, key-game evidence none), and how to really earn one. The trust line names what was halved ("12 decided-time minutes count half").

### 2.3 Measured (same 12 real rookies x 984 real games, `scripts/measure/garbage-time.mjs`; both arms have the trust weighting, so this isolates the switch)
| | off (as Reborn has always run) | on |
|---|---|---|
| games with 8+ minutes | 36.2% | 42.9% |
| games with under 1 minute | 32.6% | 26.8% |
| average minutes | 10.28 | 10.51 |
| share of his minutes that came in decided time | 5.4% | 11.7% |
| win rate / mean final margin | 64.3% / 16.79 | 64.3% / 16.79 |
- No manufactured blowouts: win rate and margin do not move; 26 of 984 results flip (the starters sat and a lead shrank, as in a live game).
- By the standing he starts at: DNP 0.22 -> 1.24 minutes, garbage 3.43 -> 4.61, bench 15.46 -> 14.82, rotation 24.64 -> 23.42, starter flat. The cost is real: starters sit in a blowout. Different games feed each row (trust paths diverge), so these are directions, not exact figures.
- Trust: of 233 games with decided time on the floor, the weighting changed the trust point in 47%; per game 4.09 -> 3.37 on good ones, -3.05 -> -2.49 on bad ones.
- **The asymmetry**: decided-time minutes are 6.35 per game in his wins and 2.19 in his losses, because the engine benches only the leading team's starters. The "we are down 24 and the coach gives me a chance" case gets about a third as much. The variant "the trailing team's starters sit too" (measured with a patch, NOT built): 8+ minute games 42.9% -> 45.2%, minutes in losses 2.19 -> 3.67, but 43 flipped results instead of 26 and a lower final trust (28.4 vs 30.6). Not worth it on this evidence; an owner call.

### 2.4 Found on the way
- Where the opportunity text sat: `#reborn-body` is a CSS grid whose `order` puts identity, season, training, play first and the long awakening and fragment panels before the report, so the report was about four screens down on a phone (3271-3644px against an 844px viewport). The chance card is now in the play group (about 670-700px, inside the first screen) and no longer in the report body.
- A real tiny-fraction bug: a decided sliver that rounded to 0 minutes was still reported as "decided time". Fixed (a stretch must round to more than 0).
- `tests/rebornTitleExchange.test.js` re-picked two seeds per its own documented convention (tx-71 -> tx-61, tx-253 -> tx-122, dated in the file): a blowout title game no longer has the same men on the floor at the end. The assertions did not change.

### 2.5 Verification
- `tests/rebornDecided.test.js`: 11 tests (the decided definition and its boundaries, the tracker on a fake sim, an ordinary game judged exactly as before, all-decided halves good and bad, the 15+5 case is NOT a halved game, unplayed/clamp/other parts untouched, the trust line, key evidence leaves decided time out, the engine opt-in, the card, and a real season: the part never exceeds the whole, the switch really changes the sim and is on by default). 24 mutants, all caught (one equivalent mutant removed by deleting the redundant condition). The chance-card tests in `rebornVacancy.test.js` moved with the line.
- Real browser (`scripts/qa/reborn-garbage.mjs`, natural play, no rigged roster; desktop 1440 + mobile 390, zh + en): the card appears in a real game, in the right words, above the play button and the report, English has no Chinese, it fits the screen, no page errors. C1's script was moved onto the shared `scripts/qa/lib/reborn.mjs` and still passes.
- Full suite 4593/4596; the 3 were the title-exchange seeds above, re-picked; those files 15/15; related 35 files 421/421.

### 2.6 Limits (honest)
- **A decision asked in decided time still pays trust and autonomy in full.** Only the performance part is split. How often that happens was not measured.
- **The trust line calls every graded decision "your read in the clutch"**, including PA3 teammate and defensive decisions that are not clutch moments (pre-existing wording; a +54 game showing "clutch +2" makes it visible). Not changed here.
- **Career fragments**: a "standout game" fragment is awarded on the whole line, decided time included, against an expectation that is low for the garbage tier. Not weighted; not in the approved list, an owner call.
- The engine benches only the leading side (2.3). There is no in-game prompt: Reborn games have no live view, so the card is the earliest the player can be told.
- The whole post-game report (trust change, XP, fragments) still sits at the bottom of the page; only the chance card moved. Moving the report would push the awakening panel down: a layout choice, not made.

## 3. C3a: the rotation picture

### 3.1 The finding that shaped it
A Reborn hero's role is `roleForTrust(trust)` and nothing else; trust comes from his own play. Nothing reads his teammates: a hero at the starter tier simply takes the fifth slot of the best five (`five[4] = playerCard.id`), whoever that was and at whatever position. So "same-position competition" did not exist as a mechanic, and a panel that looked like competition would have been a lie. C3a is therefore a READ-ONLY view: it decides nothing and says so.

### 3.2 What shipped
- **`js/reborn/competition.js`** (pure): `rivalsFor` (teammates at his position or a neighbour on the PG-SG-SF-PF-C line, 10+ real minutes a game, not himself, same position first and then by minutes, at most three), `recentOf` (his own log for THIS season: the last five games, with fields an old log never kept left unknown rather than read as 0), `competitionView`, `competitionSummary`, `competitionNotes`.
- **Three additive fields on every `seasonLog` entry**: `gs` (the line the coach judged), `trust` (the trust it left), `tgt` (the minutes he was aiming for). An older log has none of them and the view says nothing about what it cannot know.
- **A panel** (`js/ui/reborn/competitionView.js`) in the play group, closed to one line ("Rotation: End of bench · target about 10 min · last 3 avg 5.3 min"), 44px toggle; open: him and his real rivals (position, OVR, real minutes a game), then the coach's reading. Every line is backed by a number: the most-used man at his position and the OVR gap (the same OVR the header shows), his last five games' minutes against the target, his average line against what his tier expects and the trust change over those games, a warning when he is within 6 trust of the floor of his tier AND trust has been falling. Nothing about his role, trust or next step is repeated (the page header right above already says them).
- The last line is always the same, and it is the honest one: the coach sets minutes by trust, not by comparing him with each rival; trust can lift him a step and drop him; no spot is permanent.

### 3.3 Measured (60 real heroes x 30 games, `scripts/measure/rotation-picture.mjs`, league off)
- 95% of heroes have at least one rival (77% at their own position); 2.5 shown on average; the most-used rival plays a median 38 minutes a game.
- The hero is at least as good (OVR) as that rival in only **12%** of cases; the median gap is -19. Every hero starts at trust 25 (garbage).
- After 30 games: DNP 18, garbage 22, bench 8, rotation 11, starter 1.
- Does the strength of the men in front of him show up in what he is given? corr(his own OVR, trust after 30 games) = **0.87**; corr(OVR gap to the top rival, trust) = 0.58, which is weaker than his own OVR alone; corr(the rival's minutes, his minutes) = **0.13**. Trust tracks HIS ability almost completely (through performance); how much the man in front of him plays barely registers.

### 3.4 What this says about "competition decides the role" (not built, an owner call)
- It would be a gate that 88% of heroes fail on day one (they are behind the top rival), and what it would add beyond trust is small: his own ability already explains 0.87 of where his trust ends up. Built as a hard gate it would hold back nearly every rookie; built as a soft penalty it double counts ability.
- If wanted anyway, the least harmful form is positional: the minutes a hero is given come out of his position rivals' minutes (a tier up for him, a few minutes down for the man in front), which changes the sim for the teammates and needs its own measurement. Not measured here.

### 3.5 Verification
- `tests/rebornCompetition.test.js`: 7 tests (rivals: position fit, bar, himself, order, cap; recent form: this season only, off-by-one, unknown stays unknown; the view reads from trust.js and warns only near the floor AND falling; the notes, English without Chinese, no repeated header; reading writes nothing and a superstar rival does not change his role; the panel escapes names and is closed; a real season's log carries exactly the line, trust and target the report showed). 26 mutants, all caught. Four were missed on the first sweep, all test gaps, closed: a bar test that the list's cap hid, a year filter that no case needed, a form line from an unknown, and an escape test whose roster was empty (it passed by default).
- A real defect found by an assertion: the Chinese read "目标约10 分钟" (no space before the number, one after). Fixed in both places.
- Real browser (`scripts/qa/reborn-rotation.mjs`; desktop 1440 + mobile 390, zh + en): the panel is above the play button, closed, opens to him and real teammates, rows have position, OVR and minutes, no repeated header lines, a 44px toggle, English is English, no `null`/`NaN`, fits the screen, and after three games the line quotes his recent minutes.
- Full suite 4615/4615.

### 3.6 Limits (honest)
- It shows who is in front of him; it does not change anything. See 3.4.
- Rivals come from the real season's roster (`mpg`), not from who is available tonight, so a man who is out (C1) is still listed.
- Recent form needs three games (and, for the line and the trust change, a log that kept them): a hero loaded from an older save sees minutes only until new games arrive.
- The small text of the rival rows is greyer than the names; its contrast was not measured.

## 4. C2 close-out, C3b: positional minutes, C4a: the way back (2026-11-29)

### 4.1 C2 close-out
Both benches clear in a decided game (not only the leader's): garbage time opens in the 4th quarter or overtime at a margin of 20 and closes at 14 or under (the starters can come back by the normal rotation), and can open again. A decision asked in decided time pays trust and autonomy at 0.5 (`weighDecided`). Ordinary live games keep the old behaviour. The fragment rules were audited: there is no separate big-game fragment path, so nothing was changed.

### 4.2 C3b: his minutes are real minutes
- **Finding.** Raising a guard's target from 4 to 30 took his minutes from 4 to 18, but the minutes came from the BIGS (92.6 -> 82.5) while his position rivals' minutes did not move (124 -> 125): the opposite of positional competition.
- **Rule** (`js/reborn/minutes.js`; no OVR gate, trust still sets the role): what his role asks for beyond what the roster data gives him (`defaultTargetOf`, capped by his stamina the way the engine caps it) is taken from the targets of the men at his position or one step away who are dressed tonight (same position weight 1, neighbour 0.5, weighted by their own targets, a floor of 6, whole minutes that sum to the amount; what nobody can give is reported as `shortfall`). The engine's own rotation then plays the targets out.
- **Only upward.** The first version also handed minutes to rivals when his target was below the roster's. It cut the share of games with a coach's call from 36% (16 of 44 seeds) to 11% (5 of 44) because it squeezed every low-tier hero further. Removed; now 15 of 44.
- **Who starts.** A hero at the starter tier takes the place of the starter who plays his position (`seatStarter`). The old rule replaced the fifth best of the five, so a C coming in left two Cs and no guard (real CHH 1997, BOS 1986).
- **Panel.** Men out tonight are marked, and one line says where his minutes come from. `absentTonight` is the one call for who is out, shared by the game and the panel. `playGame(..., { positional: false })` is the old behaviour (for measurement).
- **Measured** (real engine, 40 seeded games, three arms: base / target raised / target raised with the budget). With the budget the bigs get their minutes back and his position's men pay. About a third of the budgeted minutes show up as his rivals' real minutes; the rest is the engine's rotation (fatigue, lineup positions), which is not overridden.

### 4.3 C4a: earn your way back
- **When.** Three games in a row under `MIN_JUDGED_MINUTES` (3: what the coach cannot judge). The card sits above the game entry and quotes his real trust, streak and tier.
- **Tryout** (`js/reborn/tryout.js` + `tryoutRules.js`), once a week: one real `driveGame`, the squad against itself minus him, he starts (about 28 minutes). Goals by type (scorer, playmaker, defender, big; a defender is not asked to score), two of three to pass. Pass: trust +5 and the next 2 games he is dressed for are played one tier up, **judged at his real tier** (judged at the lifted tier, the first version lost the +5 in two games). Fail: nothing taken. No trust floor, no promised minutes.
- **Isolation by construction.** `playTryout` returns a copy with only the trust and `player.tryout` changed: no season log, standings, honours, skill evidence, fragments or relationships.
- **Measured** (40 heroes x 30 games, the same seeds four ways, `scripts/measure/tryout.mjs`; weekly training is passed as `trainingDone`, as the view does). Tryout pass rate 43% (defenders are 20% of heroes, 50% pass).

  | | DNP | bench | mean trust | stuck at DNP/garbage |
  |---|---|---|---|---|
  | nothing | 16 | 1 | 25.8 | 31 |
  | tryout only | 10 | 2 | 28.0 | 30 |
  | weekly training only | 7 | 1 | 32.1 | 30 |
  | training + tryout | 7 | 5 | 33.1 | 26 |

  Training is the main lever (+6 trust in 30 games); the tryout adds about +1 trust and moves four heroes out of the bottom two tiers. Modest, and it only helps a hero who also trains. An earlier version of this measurement left training out and wrongly read the result as a trust bleed.
- **Verification.** 6 tests (`tests/rebornTryout.test.js`) and 5 targeted mutations caught; C3b tests in `rebornMinutes` (8) and `rebornCompetition` (8); full suite 4646/4646; real browser (`scripts/qa/reborn-recovery.mjs`, `reborn-rotation.mjs`) desktop 1440 / mobile 390 x zh/en, including a passed and a failed tryout and a reload.

### 4.4 Limits (honest)
- **Low tiers are slow, not a trap.** A hero who plays 3-11 minutes loses about 1 trust a game (61% of those games are negative; 12+ minute games gain +0.78), and 0-2 minute games cost nothing. Weekly training (+2, +4 at DNP) more than covers it: with training the mean hero gains about 6 trust in 30 games, but 30 of 40 are still in the garbage or DNP tier after 7 weeks. Without training he drifts down (16 of 40 at DNP). Whether 7 weeks is too slow is a product call; nothing was changed.
- The tryout numbers (+5, 2 games, 28 minutes, 2 of 3) are a first cut, not swept. The tryout is only for the DNP streak, not for heroes who get a few garbage minutes.
- The browser run wrote a cold bench into the save when none came up in 12 games (the click, the game, the result and the reload are real).
- Four pinned-seed fixtures moved because real games changed and were re-picked with comments (title-dnp seeds are rare: none in 1-240, tx-320 and tx-484 beyond).
- C5 (asking for minutes, a start, a trade) is not started.

### 4.5 UI position (2026-11-29)
Measured on a phone (390px, after two games): the page is 4228px, the awakening panel is 1178px and the fragment panel 1059px, and the report of the game just played sat at y=3726, five screens down (desktop 2348). The report now joins the play group of the arena layout, right under the game buttons (phone 1417, desktop 995), above the awakening panel; those panels stay visible below. CSS only, arena theme only (`scripts/qa/reborn-rotation.mjs` checks it). Two report lines fixed on the way: the score now reads his team first (an away win printed as "70-91 W"), and the English "Your line:" no longer carries a full-width colon.
Seen but not changed: the closed rotation line has no visible sign that it opens, and the training card does not say what training is worth (about +2 trust a week, the main lever in 4.3).

## 5. C5a: talk to the coach, ask for more minutes (2026-11-30)
**What a player can do.** A "Talk to the coach" card follows the report (same play group, so it comes before the awakening panel). *Hear what the coach thinks* is free: it says what the answer would be if he asked now. *Ask for more minutes* is the real request; it costs a cooldown of six games whatever the answer, and shows a disabled button plus the number of games left. Nothing here hands out trust, a role or a promise.

**The coach answers from facts, with no dice** (`assessAsk`, all numbers are the ones he quotes back):
| Facts | Answer |
| --- | --- |
| 3+ judged games (3+ min) in the last 5, mean Game Score at least his tier's expectation + 1 (it was +2, see §9) | **grant**: the next 2 games one tier up. The C4a mechanism: judged at his real tier, so a chance, not a promotion; it never stacks with a tryout's or a vacancy's |
| 3+ judged games, mean within expectation +-2 | **tryout** this week, without the DNP streak (`ask.tryoutWeek`; still once a week) |
| fewer than 3 judged games but trained 2+ of the last 4 weeks | **tryout** ("trains but has nothing to judge") |
| 3+ judged games, mean more than 2 under his tier | **refuse** (`poor`; `rival` when the man ahead at his position is also 10+ OVR above him, said by name) |
| nothing to judge, not trained, DNP tier | **refuse** `low-trust`; otherwise `no-evidence`. Both say what to do |
| cooldown / a chance running / this week's tryout taken | **wait**: nothing spent. A starter gets **top** (that is C5b) |
A stronger man ahead on paper never closes the tryout: the first browser run gave a hero 26 OVR behind Anthony Mason a refusal for a mixed run, and nearly every bench hero has such a man. The product table says the rival's *performance*; the rule uses his OVR only as an explanation on top of a clearly poor run.

**State.** `reborn.player.ask = { atLog, year, week, verdict, reason, boostLeft, tryoutWeek, facts }`; the cooldown counts games in `seasonLog` (it carries over a new season, and a reload cannot reset it). The log gained additive fields: `stl blk tov fgm fga` and `trained` (set on the game that closes a trained week); an old log has none of them and the coach reads that as nothing to judge, not as zero.

**Small UI that went with it.** The rotation line has a visible chevron (turns when open); the training card says what a finished week pays (`trainingTrust`, one source for the rule, the next-tier line and the card: +2, +4 when not playing), the condition (the week's 4 games) and the weekly limit. `arena.css?v=14`: the earlier position change had not bumped the cache version.

**Measured placement.** Putting the coach card before the game buttons pushed the report from 1417 to 1725px on a phone, past the two-screen check; so it follows the report (phone: report 1471, coach card 1791, awakening 2097; desktop 1024 / 1220 / 1373). The first version of this fix left it in the default order group, which put it *below* the 1178px awakening panel; the screenshot showed it, the position check did not (it now asserts report < card < awakening).

**Verified.** 8 focused tests (`tests/rebornAsk.test.js`), 5 mutants caught; browser (`scripts/qa/reborn-ask.mjs`, desktop 1440 and phone 390, zh and en): default refusal, talk is free, answer survives re-render and reload, cooldown, granted chance counted down by a real game, arranged tryout taken for real. Paths 2 and 3 write a few games into the save as a stand-in for playing them. Related Reborn tests 409/409.

**Not done / limits.** Parameters (6-game cooldown, 2 games, +-2 band, 2 trained weeks, 10 OVR) are a first version, not swept. The disabled ask button reads as dimmed gold, easy to take for "selected". C5b (start review) and C5c (trade audit) are next.

## 6. C5b: compete for a start (2026-11-30)
**What a player can do.** A third button, *Compete for a start*, on the coach card. A hero **in the rotation tier** (one below a start) who has been seen and is not playing under his tier opens a **review**: the coach watches the next 5 games on four goals, and 3 must be met. Lower tiers are told to win a rotation place first (one tier at a time, "a favour, not a review"); a starter is told he already starts. The refusal costs nothing.

**The four goals** (`review.js`, read from the season log from the ask on, per 28 minutes: the tryout's own yardstick, so a rotation player's 18 minutes are not held against him):
| Goal | Rule |
| --- | --- |
| Performance | overall line (Game Score) per 28 minutes at least a starter's expectation, 10 |
| His type's standard | the tryout's own goals for his type, 2 of 3 on the per-28 line (a defender is not asked to score; a big is judged on the glass and the rim) |
| Ball security | turnovers per 28 minutes at most 2.5 (3 for a playmaker) |
| Trust | at the end no lower than when it began |
Fewer than 3 judged games (3+ minutes) is **inconclusive**: no reward, no penalty.

**Result.** *Pass*: the next 3 games as a starter, through the C5a lift (`ask.boostLeft`, `ask.trial`), still judged at his **real** tier: no trust, no rating, no promise. The first browser run showed the downside: the first trial game (33 minutes, game line -0.6) cost -4 trust and put him back at 50. *Miss*: nothing changes. After either, 10 games before another review (counted in games, so a new season or a reload does not reset it). While a review runs, a minutes ask waits (no lift stacked under a review's evidence) and a review cannot start while a chance is running.

**State and UI.** `reborn.player.review = { status, type, startLog, trust0, year, endedAtLog, result }` is the only store; progress and result are computed from `seasonLog`, so a reload mid-review resumes it. The coach card shows the running review (game k of 5, the four rows with the numbers the rule compares, a ✓ meaning "met right now", not final), then the last result while the cooldown lasts; the game that closes it also says so in "Last game's chance". The log gained `pf`.

**Bugs the tests and the browser found on the way.** (1) `rowText` built the text of all four goals at once, so a goal without the fields of another threw: the card would not draw. (2) `rebornOpportunityHtml` read `report.review` while a new run has no report: every new run's home failed to draw. Both are covered now (the second by a unit test, the first by the card test).

**Verified.** `tests/rebornReview.test.js` (7 tests: eligibility, per-28 evidence, goals by type, opening, closing and the three results, real games for a full review and the trial's real-tier judgement, the card in both languages); 6 mutants caught (a lift under a review, a failed review granting the trial, evidence not per 28, a bench hero reviewed, all four goals needed, too-few-games counted as a failure). Browser (`scripts/qa/reborn-review.mjs`, desktop 1440 and phone 390, zh and en): a low-tier refusal that changes nothing; a rotation hero's review opened, five real games with a reload at game 2, the result in both cards, the trial started and counted down by a real game. The rotation hero's recent games are written into the save (a stand-in for playing them); the review itself is played for real.

**Not done / limits.** The thresholds (5 games, 3 of 4, 10 per 28, 2.5 turnovers, 3 trial games, 10-game cooldown) are a first version, not swept; one real run is not a measure of how often a hero passes. The rotation line still shows the standing role's target (18) while a trial plays him as a starter (30). A vacancy lifting the hero during a review inflates the evidence slightly (not excluded). C5c (a trade request) is only to be audited: Reborn has no trade market, and none is built here.

## 7. C5c audit: a trade request (read only, 2026-11-30; built in §12)
No feature code was written. What the code and the data say:

**Facts.**
1. **Being cut moves nobody.** `settleContract` sets `freeAgency = { status: "tryout" }` and `rolloverSeason` resets trust to camp (25), but neither ever changes `reborn.player.teamId`. "Go to tryouts and keep playing" is a label: the hero keeps his team. So the only existing "leave" path has no destination.
2. **`teamId` is one field read in one way.** The schedule (`buildSeason`), the league table, the playoffs, the rosters, the rotation panel, the jersey and the honours all read `reborn.player.teamId`, and `league.js` is generic over it. Changing it **between seasons** (at the rollover, where the schedule is rebuilt anyway) is structurally clean. **Mid-season is not**: `season.games` and the standings are baked with the team, so a mid-season move would mean rebuilding both.
3. **Putting him on another roster already works.** `applyIdentityToRoster` replaces his card by bref on his team and appends it otherwise.
4. **A move resets the thing a role is made of.** The role is trust, and trust is one coach's. A cut hero restarts at 25 (camp: two tiers down from a rotation hero at 50). A trade that is meant to *help* him cannot do the same. What a team changes for him is the competition at his position (C3b takes extra minutes from the men who play it), the team's strength, and who is hurt (C1) — not a role.
5. **Candidates can be read from data with code that exists.** `rosterRows` + `rivalsFor` give, for any team in `leagueLayout(year).teamIds`, who plays his position or the next one, for how many minutes, and how much stronger they are than him. Nothing needs inventing.
6. **A trade event schema exists.** `promiseEvidence.js` already reads `{ event: "trade", to, year }` timeline events (for "trade me" promises), so a move can be recorded in the form promises already settle against.

**A pre-existing issue found by the audit.** In 120 runs, the year after his draw the hero's own historical row is: on his team 29 times (24%), **on another team 27 times (22.5%)**, absent 64 times (53%). In the 22.5% he exists twice, once as the hero and once as his real self on that team (`applyIdentityToRoster` only cleans his own team's roster). It is independent of trades. **Fixed afterwards**: `withoutPlayer` (`rosters.js`) drops his bref from every roster but his own in `playGame`, and `tests/rebornOneHero.test.js` plays Malik Rose's 1998 CHH-SAS game for real (drawn on CHH, really on SAS that year) and checks one bench only; taking the filter out fails it on exactly that. Not looked at, not changed: the other clubs' simulated games in the league table, which are built from their real rosters and may still carry his historical row.

**Smallest honest design (not built).**
- Offseason only, at the contract step: a cut hero (today a no-op) or a hero who asks for a move is shown **three** teams, chosen from data by his position (the most open minutes at his position and the next, not the strongest roster), and picks one. `teamId` changes at the rollover; a `trade` timeline event is written; teammates' relationships persist (they are keyed by person).
- A trade request is a request: the coach/GM may refuse on facts (a rotation-or-better hero on a team that plays him is told so); a cut hero cannot refuse.
- Nothing is guaranteed: a new team gives a new coach, so the role is earned again.
- About 250 lines (`teamchange.js` candidates + apply, one step in the contract screen) and tests, no new store beyond `player.teamId` and one timeline event.

**Decisions needed from you before it is built** (these are product, not engineering):
1. **How much trust carries to a new team?** All of it makes a trade a free promotion; none (camp, 25) makes it a two-tier demotion for a rotation hero and nobody would ask. A middle rule (for example keep a fraction, never below camp) is a design choice.
2. **May a hero who is already a rotation player or better ask?** A limit (a request only when he is bench or below, or when his position is blocked by a clearly stronger man) keeps it from being the default "reroll".
3. **Should being cut now really move him?** It is the cheapest way to give the dead `freeAgency` label a meaning, but it changes what a cut feels like.

## 8. A rookie season, three kinds of player (2026-11-30, `scripts/measure/rookie-season.mjs`)
16 heroes x 82 games per policy on the real engine and the real C2-C5 rules. *passive*: plays what he is given. *trains*: a training focus every week. *diligent*: trains, hears the coach before asking (asks only for a yes or a tryout), takes the tryout when one is open, asks for a start when the coach would open a review. **Not modelled**: the in-game decisions (Full control), skills, fragments, rivalries, teammates. They add to what a hero gets; none of them is needed to read the role ladder.

| | passive | trains | diligent |
| --- | --- | --- | --- |
| trust at game 10 / 20 / 40 / 82 | 28.6 / 30.2 / 25.1 / **24.7** | 31.8 / 36.0 / 31.3 / **33.5** | 32.3 / 36.8 / 32.1 / **36.1** |
| role at game 82 (dnp / garbage / bench / rotation / starter) | 8 / 4 / 1 / 3 / 0 | 0 / 11 / 2 / 2 / 1 | 1 / 10 / 2 / 1 / 2 |
| games played as dnp / garbage / bench / rotation / starter | 25 / 50 / 8 / 15 / 2 % | 4 / 63 / 13 / 14 / 6 % | 2 / 53 / 18 / 15 / 11 % |
| games with 8+ minutes (of 82) | 38.5 | 39.3 | 43.3 |

**What the numbers say.**
- Taking part pays: 24.7 -> 36.1 trust over a season, 8+ minute games 38.5 -> 43.3, starter games 2% -> 11%, and a hero nobody plays (DNP) mostly disappears (25% of games -> 2%). Most of it is the weekly training (+8.8); the whole C4/C5 package on top is +2.6 trust and +4 played games.
- It is still a hard road: even the diligent rookie ends the year at garbage tier in 10 of 16 runs. The sample is 9 bigs, 3 scorers, 2 playmakers, 2 defenders (the 16 seeds drew it so), so this is not a rate for the game; it is one more sign that the ladder is steep from camp, which you said not to loosen globally.
- Start reviews: 19 opened in 5 of the 16 heroes, 11 passed, 7 failed, one still running at the end.
- Asks: 166 answered with a tryout, **8 with a grant**. A hero is rarely clearly better than his tier (3 judged games, Game Score 2 over the tier's expectation), so "a good run earns a chance" is the answer players will almost never see. Not changed; a tuning question (lower the margin, or count games, not only the mean).
- Tryouts: 204 taken (12 a hero, almost one a week), 100 passed. The tryout is now the garbage-tier hero's weekly routine.

**A flaw this found, and the fix.** The first run had the diligent hero at **41.7** trust, and the same 197 tryouts / 98 passes meant about +30 trust a season from tryouts alone, as much as the training: C5a let any hero who *asked* take the tryout, and C4a's +5 on a pass was written for a DNP streak. So an ask every 6 games was a farm, against "no free trust" and "a cooldown against repeat farming". Now `tryoutTrust` pays the +5 only to a hero on a real cold bench (3+ games under 3 minutes); one arranged by the coach for a hero who is playing pays **no trust**, only the two-game lift. After the fix: 36.1 (see the table), tryouts 204 / 100 passed, and the UI says it ("no trust reward this time: you are playing"). `tests/rebornAsk.test.js` #9 plays the tryouts for real (a playing hero never gains trust, a cold bench still +5) and a mutant that pays everyone again fails it.

**What did not connect, from the browser runs.** The rotation line showed the standing role's target while a starter trial played him as a starter, and the disabled ask buttons read as dimmed gold, easy to take for "selected" (both fixed in §9). Nothing in the home says that training is worth more than all the asks put together.

**Not measured, so no claim:** how it feels with the in-game decisions on, whether the skills and fragments change the ladder, or how often a human asks. One seed set, one era (1997), no parameter sweep.

## 9. Follow-ups from the rookie season (2026-11-30)
**"A good run earns a chance" was almost never the answer.** 5 grants in 304 weekly checks (1.6%), 8 in a diligent season across 16 heroes. Diagnosis on the real engine (no guessing): the mean Game Score sits **at or under the tier's expectation at every tier** (median garbage -1.1, bench -0.4, rotation -0.5, starter 0.0) and its 90th percentile is only +0.4 to +1.8, so "+2 over the expectation for the last 5 games" was a top-5% result, not "a good run". Over 32 rookies, the share of weekly checks that reach each margin: +2 3.8% (13 of 32 heroes ever), +1.5 5.6% (14), **+1 8.6% (18 of 32, about 1.6 weeks a season)**, +0.5 12.2% (24).

**Change:** `GRANT_MARGIN = 1` (up) and `POOR_MARGIN = 2` (down) are now two numbers (one `EXCELLENT_MARGIN` had to serve both, and lowering it alone would have called half the garbage-tier heroes "poor" and refused them). Result on the same 16 seeds, diligent: grants 8 -> 17 (about one per hero a season), tryouts 204 -> 195, trust at game 82 36.1 -> 35.0, 8+ minute games 43.3 -> 43.3: no inflation. First version, not a sweep; the 16-hero sample is 9 bigs.

**The rotation line tells the truth during a chance.** While a chance is on him (an ask, a passed tryout, a starter trial), it reads "Rotation: Rotation -> Starter (a chance, 2 games left) · target about 30 min": the tier he plays these games and that tier's minutes (it showed the standing tier's 18 while he played 33). `chanceLeftOf` / `askBoostLeft` moved to the leaf `tryoutRules.js` so `competition.js` can read them without a cycle; `ask.js` still exports `askBoostLeft`.

**Disabled buttons** are an empty dashed outline (they were dimmed gold and read as "selected"); the reason stays in the line under them. `arena.css?v=15`. The last start review labels the trust row "at the close" (the header may already show a lower number after the trial's first game).

**Verified.** Tests: `tests/rebornAsk.test.js` #1 (the new margins at their edges, 4.9 / 5, 2.1 / 1.9) and #10 (the line, both sources, never stacked, a starter announces nothing; a mutant that ignores the chance fails it). Browser (`reborn-review.mjs` en and zh, `reborn-ask.mjs`, `reborn-rotation.mjs`): the line reads "Rotation -> Starter (a chance, 3 games left) · target about 30 min" after a real pass; the disabled buttons compute `border-style: dashed`.

## 10. The in-game decisions are the biggest lever (2026-11-30, `rookie-season.mjs ... diligent <answer> <mode>`)
Everything in §8 and §9 is a hero who answers **no** question in the game. Same 8 diligent heroes (training, asks, tryouts, reviews), 82 games, but now answering what the game asks: *follow* = the coach's call when there is one, else keep reading; *best* = the option with the highest value the game itself computes (a perfect reader; the player does not see those numbers); *worst* = the lowest (deliberate sabotage, the floor).

| how he takes part | questions a game | trust at game 20 / 40 / 82 | role at 82 (dnp / garbage / bench / rotation / starter) | games as a starter | minutes a game |
| --- | --- | --- | --- | --- | --- |
| answers nothing | 0 | 26 / 23 / **25** | 1 / 6 / 1 / 0 / 0 | 0% | 6.1 |
| key (the default), follows the coach | 4.4 | 37 / 46 / **59** | 0 / 1 / 3 / 1 / 3 | 17% | 12.0 |
| high, follows the coach | 12.7 | 45 / 59 / **76** | 0 / 1 / 1 / 1 / 5 | 29% | 15.6 |
| full, follows the coach | 35.3 | 55 / 74 / **92** | 0 / 0 / 1 / 0 / 7 | 48% | 19.0 |
| key, best | 6.1 | 80 / 96 / **100** | all 8 starters | 73% | 24.8 |
| full, worst | 7.3 | 6 / 3 / **3** | 8 DNP | 0% | 4.2 |

**Reading it.**
- The ladder of §8 is the ladder of a hero who sits out the decisions (the *Automatic* mode in practice). One who answers climbs 2 to 4 times as far: following the coach in the default mode ends the year at 59 (a bench-to-rotation hero with a few starters), in full control at 92.
- Failure is real: always taking the worst option leaves a hero on trust 3, DNP in 69% of games, and the weekly training, asks and tryouts do not pull him out (all 8 DNP at game 82). A hero who reads the game well is a starter by game 20 to 25 in any mode and sits at the cap of 100 by game 40 (see the open question).
- The C4/C5 levers (tryouts, asks, reviews) matter for the hero who answers little: a full-control hero who follows the coach took 22 tryouts a season, the one who answers nothing 118.
- Nothing was changed on this: it is a reading of the game as it stands.

**Open questions for the owner (not changed):**
1. Is it meant that a hero who follows the coach in Full control is a starter around game 40 (trust 74), while the default mode takes the whole year to reach 59? The default mode asks 4 questions a game; the pace of the career depends on a mode setting more than on anything else measured here.
2. Trust reaches the cap of 100 around game 40 for a good reader, so the rest of that season adds nothing to the ladder. Is that wanted (the top is "done") or should the cap bite later?
3. The Automatic mode leaves a hero stuck (trust 25, garbage tier). Meant as a hands-off option, or should auto play still earn some of what a decision would?

**Limits:** 8 heroes (6 bigs), one era (1997), the answer styles are bounds (follow is a compliant player, best a perfect reader, worst sabotage), not a real player's mix. Skills and fragments are still not modelled.

## 11. C5d: how often you are asked decides how you play, not how fast you climb (owner's ruling, 2026-11-30)
**Audit first.** A per-game cap already existed (`MAX_TRUST_PER_GAME = 4`, several decisions together at most x1.5 = +-6), so the question was whether it was high enough. Measured over 40 games, 8 heroes, following the coach: decision trust per game **1.28 / 2.07 / 3.63** at key / high / full for **3.3 / 6.4 / 22** graded questions a game, and **50%** of full-control games sat on the +-6 cap (key 9%). 257 of the 296 graded decisions in full control were "keep reading" (`free_*`), 39 were a followed call: volume did buy trust. Automatic mode was **not graded at all**: `shouldOfferDecision` answers false for auto, so the autopilot's real play never reached the evaluation.

**Change 1, diminishing returns for everyday decisions (no mode multiplier, no rewrite of the PA1 quadrants).** In `combineGrades`, the decisions of one game that are not a clutch moment or a coach disagreement (tier L1/L2) add up through `cap * tanh(sum / cap)` (`ORDINARY_TRUST_SOFT_CAP = 3`, autonomy 4); L3 decisions are added in full; the old +-6 per game cap stays on top. One decision is never touched. Decision trust per game, same heroes: key 1.28 -> **1.04**, high 2.07 -> **1.52**, full 3.63 -> **1.98**; key reading the best option 5.13 -> 3.19. So volume pays less (full/key 2.8x -> 1.9x) and quality still beats it (a good reader in the default mode earns more per game than a full-control hero who only follows the coach).

**Change 2, the Automatic mode is graded.** The hero answers the questions Key possessions would have asked (same pacing, a separate gate; the player's hook is never called) with `autoAnswer`: the option that *looks* best to him, the true values blurred by his basketball IQ (`observe`, the same seeded reading a player is shown), then graded by `gradeTakeover` like a click. No fixed trust, not always the best one (a sharp reader finds it almost every time, a cloudy one often does not; tested), no touch on the game's dice. The coach's line says "Automatic: your player made the calls". Tried and rejected: answering "keep reading" (what the autopilot plays) every time: trust 26.6, the hero stays stuck, i.e. no change from before.

**Season result (8 diligent heroes, 82 games, trust at game 82, before -> after):** Automatic 25 -> **60**; key, follows the coach 59 -> **39**; high 76 -> **50**; full 92 -> **60**; key, reads the best option 100 -> **67**; full, always the worst 3 -> **8** (failure is still real: 7 of 8 DNP). The cap of 100 is no longer reached within a season (the owner's ruling: keep 100, no new levels, so nothing to do). The pace now sits between a rotation and a starter hero at the end of a rookie year for a good reader, and bench-to-rotation for a hero who only follows the coach.

**Reading it honestly.** The Automatic hero (60) ends level with a full-control player who only follows the coach and above the default-mode one: the AI reads the floor decently, a button-clicker who follows the coach does not read anything. A player who reads well is ahead of the Automatic hero (67 in the default mode vs 60, 8+ minute games 62 vs 53), but not by much: the AI's blur is small. If the owner wants Automatic clearly below an engaged reader, the single knob is the blur used by `autoAnswer`.

**Verified.** `tests/rebornFairness.test.js` (6): diminishing returns and ceiling, L3 not squeezed, the hero's read by IQ (sharp vs cloudy, seeded, never an option off the table), a real game in Automatic (the hook never called, graded, grades differ, replays the same), the classic path unchanged, the coach's line. Three mutants killed (no squeeze, auto never graded, auto a perfect reader). Browser `reborn-auto.mjs` (en, zh, desktop, mobile): zero dialogs, the line is there. Reborn related 432/432.

## 12. C5c: seek a trade (owner approved, 2026-11-30)
**Ruling taken as given:** every hero may ask, at any stage, for one of three things (more minutes, a better fit, a contender); asking is not a promise and a new team promises no start; offseason first, no market, no salary matching, no picks, no three-way deals; the schedule, team, rosters, contract, playoffs and career record stay consistent.

**What was built** (`js/reborn/teamchange.js`, `js/ui/reborn/tradeView.js`, a step in `rolloverSeason`):
- **When:** the offseason card under the contract (after the playoffs, before "Start next season"); **one request per offseason** (otherwise a "no" is just asked again until it is a "yes").
- **Three teams from the next season's real rosters**, by what he asked: *more minutes* = the team where the man in front of him at his position line (the most-used, same position first, as the rotation panel reads it) is weakest, minutes already taken as the tie-break; *a better fit* = he is better at his kind (scorer / playmaker / defender / big, the tryout's reading) than their best at the position by the most; *a contender* = the strongest eight (average OVR). The card shows the fact behind each team and a chance label. (A first version ranked "minutes" by the minutes already taken at the position line and offered two teams with an OVR-72 starter at 35 minutes as "the most open": a crowd is not a wall. Seen in a screenshot, fixed, and the line now names the man.)
- **The answer is a chance, not a rule:** `p = clamp(0.5 + (his OVR - the weakest rotation man of that team) / 40, 0.15, 0.9)`, +0.25 for a hero who was cut (he costs nothing to sign); rolled once with a seeded stream (`seed|year|trade|team`), so it replays the same and the dice of the game are untouched. A "no" costs nothing.
- **The move happens when the next season starts** (`player.transfer` read by `rolloverSeason`): the season just played, its table and playoffs are left as they were. New team, **half of his standing above camp carries** (`TRADE_TRUST_KEEP = 0.5`: 50 -> 38, 80 -> 53, 100 -> 63; a hero below camp starts at camp, as a cut one always did), `contractStatus` camp, and the old coach's chances (`ask`, `tryout`, `review`) do not follow him. The accepted request is a `trade` timeline event (the shape the "trade me" promises already read), a refusal a separate `trade_request` event so it never settles one.
- **Being cut is not changed** (the old path: stays, camp at 25). The card is how a cut hero can now find somewhere to go, with the free-agent bonus; whether being cut should *force* a move is still the owner's open question.

**Two assumptions of mine, for the owner to confirm or change (both are one constant):**
1. **Trust carry = half of the standing above camp.** The owner did not set it. All would make a trade a free promotion, none a demotion nobody would ask for; the half is a middle, not a measurement.
2. **One request per offseason.**

**Verified.** `tests/rebornTrade.test.js` (9) and `tests/rebornTradeView.test.js` (5): the carry, three teams per ask and the rule behind each (against an independent computation over all teams), the chance and its bounds, one request, a request outside the three refused, replay, both answers over 40 heroes, nothing moves until the new season (and nothing is lost on asking), the rollover (team, trust, contract, no old chances, the event), a refusal and a cut hero as before, the next season's schedule is the new team's, escaping, both languages. Mutants killed: keeps all trust, moves at once, no one-request guard, a refusal recorded as a trade, always yes, offers his own team, no free-agent bonus. Browser (`reborn-trade.mjs`, en 97 / zh 92 checks, desktop and mobile, five flows: yes, no, a better fit, mobile, a cut hero): the card, the three teams, the dashed disabled ask, 44px buttons, 4.5:1 text, no overflow, the answer saved and still there after a reload, and the next season really starting on the new team with the right trust.

**Not built (and not to be, per the ruling):** a market, salary matching, picks, three-way deals, an in-season move. The in-season move would change the pre-built schedule, the table and the playoffs of a season already under way.

