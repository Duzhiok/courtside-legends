# B401 follow-up: GM8 team reputation, first slice (2026-01-01)

## What it is

A club's reputation is a label EARNED from a long run of what it really did. It is never picked, never a number to click up, silent until there is enough behaviour to say anything,
and it shows its evidence. It is a pure read (js/career/teamReputation.js); the locker-room panel carries it (`lockerBoard(career).reputation`, rendered by `reputationHtml` under the
promise record, "What the league says of your club").

| id | earned when | evidence shown |
|---|---|---|
| keepsWord | >= 4 promises settled and >= 75% kept (a broken promise real minutes have since made up for (`forgiven`) no longer counts against you) | kept / broken / made up for |
| breaksWord | same bar, <= 40% kept | same |
| champion | >= 3 recorded seasons in the last 5, a title among them AND >= 60% postseasons | seasons, postseasons, titles |
| contender | >= 80% postseasons in the window | seasons, postseasons |
| outside | <= 20% postseasons in the window | seasons, postseasons |

All thresholds are one frozen `RULE`; they are FIRST VALUES, not calibrated. Results come first in the list, the word after, whether the results are good or bad.

## What it reads, and what it deliberately does not

Read: the locker-room book (`management.lockerRoom` kept/broken/forgiven) and `management.seasonHistory[].finish` (champion / finals / playoffs / lottery).
NOT read: how much the club trades, how often it changes coaches, whether it plays the young or the old. `annualSummary` keeps the league-wide transaction log
(`compactTransactions` drops which club made a deal), so those could not be told apart from other clubs' deals; a reputation built on them would be invented. They join when they are
recorded for the user's club (a small change to `annualSummary`, and a save-shape decision).

## What it does NOT do (yet)

It moves no rating, contract, price or result. The design says reputation should shape recruiting, renewals and what players want; the honest first step is to make it readable and trustworthy,
then wire one effect at a time with a measurement (as the contract wiring did). Today the promise record already affects price per man (B401 contract wiring); this adds the club-level read of the same book.

## Tests and QA

tests/teamReputation.test.js (7): thin evidence is silent, the bars are exact, forgiven cannot exceed broken, a fluke title is not a tradition, only the latest window is read in year order,
junk entries are ignored, order is stable, the board carries it from the saved book, HTML in both languages with evidence and nothing when nothing is earned, an unknown id is never rendered. 8 mutations caught.
scripts/qa/gm8-reputation.mjs: the real module and the page's real CSS on desktop and a 320px phone, zh + en: names are whole (computed `white-space: nowrap`, one line box each), nothing overflows;
deleting `.team-reputation .nowrap` (region-scoped, not global) makes it fail.
Not run: the panel with a reputation inside a live managed career (the block only appears after >= 3 recorded seasons or >= 4 settled promises, which the existing locker-room browser script does not reach).

## First effect: "keeps its word" reaches renewal (2026-01-01)

Only one reputation, only one place. `contractStance({ clubWord })` (js/career/contracts.js): when the club has EARNED `keepsWord`, a man with NO history of his own with you
(kept = broken = 0) asks `CONTRACT_TUNING.reputedDiscount` (x0.97, tag `reputed`, said in both languages on the card and in "last offseason").

* His own record always wins: trusting (x0.95), wary (x1.10) and "a mixed record (kept and broken)" are never stacked with it. The club's name is worth less than a man's own trust on purpose.
* A price nudge only: the name never changes who stays (a man who will walk is not tagged, and is priced as before). CPU clubs have no book, so no name.
* The same `answers()` feeds the panel and the offseason, so what the card says is what happens. Free market: unchanged (a stranger already reads the club's lifetime totals there).

### Measured (scripts/measure/reputed-discount.mjs, 3 seeds per era, every club a turn as "mine", empty book vs a book with 5 kept)

| era | club-seasons | named on | renewal asks | biggest single club |
|---|---|---|---|---|
| 1996 | 87 | 100% of stayers | 3.00% lower (9 of 307 per club) | -3.90% |
| 2004 | 87 | 100% | 3.00% lower (10 of 322) | -3.57% |
| 2014 | 90 | 98.5% | 3.00% lower (9 of 287) | -4.00% |

Who stays, man by man: 0 disagreements between the two boards. contracts-leavers-by-era.mjs prints the same output as before (and was refactored onto the shared scripts/measure/lib/playedSeason.mjs: diff identical).
This is the WORST CASE for "who has no history" (no promises made at all); a man you promised is priced by his own record, so a real club sees less. It is small by design: about 3% of renewals, a few per club.

### Not done
* x0.97 is a first value, same class of guess as x1.10 / x0.95; the effect on a multi-season payroll, or on how often men are kept, is not measured.
* `breaksWord` has no effect yet (deliberately: one effect at a time).
* No browser check of the new phrase on the card (the text is unit-tested in both languages; the layout is the existing card's line).

## Real-browser check and wording pass (2026-01-01)

scripts/qa/gm8-live.mjs: a REAL managed career with the contract rule, 24 real games played, zh + en, desktop 1440 and phone 390. Control first (nothing earned: no block, no phrase), then ONE stated injection
(5 kept / 1 broken and three past seasons finals, playoffs, champion: what months of play would write; the injected summaries are validated by the real save validator), then a reload:
the panel shows exactly `champion` + `keepsWord` with their evidence; EXACTLY the cards `contractBoard()` tags `reputed` carry the discount phrase (1 of 1 in that run, so it is not a vacuous match), a man who will not stay is never tagged;
names whole (computed nowrap, one line box), no overflow, AA contrast, survives another reload.
Seen with eyes on the phone screenshot (cropped from the 390x7728 page): the block sits under the promise record, both labels and their evidence read, the card reads "+12% (money-minded) (included: your club's name ..., about 3% off)" and the
estimated new deal (¤96 from ¤86) matches 1.15 x 0.97.

Found by looking, fixed:
* The nudge sentences read as "12% more, and THEN 3% off". The 12% is already net of the discount. All three (wary, trusting, the club's name) now say "included" / "已含".
* The reputation evidence said "已兑现 5 次、违约 1 次" under the record line that says "守约 5 · 违约 1": same numbers, two vocabularies. It now uses the ledger's own words (守约 / 违约, kept / broken).
* The two reputations had no air between them; a small region-scoped margin.
Still true: the evidence repeats the record line directly above it for the two word-based labels (the label should carry its own proof; left as is).
Also: the QA script closes its browser on a crash (a timed-out run used to leave ten headless browsers behind, which made the next runs time out too). Simulated minutes differ between runs (the live sim is not seeded), so the script cross-checks against the same run's board, never fixed numbers.

## Earned by real play over several seasons (2026-01-01, scripts/measure/reputation-over-seasons.mjs)

One managed career with the contract rule, 1996 ATL, five whole seasons on the real engine (season, playoffs, draft, offseason; promises judged by the real rollover). Mid-season the user makes the promises the men honestly ask for.
Two users: "ignore" (promise, then never touch the rotation) and "honour" (set the promised man's `targetMinutes` above the line: the sim rotates by it). One seed each, so read it as a demonstration, not a distribution.

| user | season 3 | season 5 |
|---|---|---|
| ignores | outside | outside + breaksWord (kept 0, broken 5) |
| honours | outside | outside (kept 2, broken 0) |

* The reputation IS earned by play, with no injection: the seasons' finish and the promise book come out of the real rollover, and the labels follow from them ("outside" from three straight lottery seasons, "breaksWord" from five broken promises).
* Honouring a promise works through the real mechanism: 5 broken when ignored, 2 kept and 0 broken when honoured.
* FINDING 1, pace: only about one promise a season is asked for (2 in five honoured seasons, 5 in five ignored ones, the latter because a broken promise leaves the man asking again). `keepsWord` needs `minPromises` = 4 settled, so a careful club would need roughly 5-10 seasons to earn it. The bar may be too high for a 20-year career to feel it early; the fix is either a lower bar or more asks, and both need a wider measurement (more seeds, more clubs) before touching. NOT changed.
* FINDING 2, the results label decided the story: the club was bad, so it earned "shut out of the postseason" whatever it did with its word. Several seeds on a good club would show whether "title club" and "keeps its word" appear together at a sensible pace; not measured.
* Not measured: a good club, more than one seed, the contract discount over these seasons.
