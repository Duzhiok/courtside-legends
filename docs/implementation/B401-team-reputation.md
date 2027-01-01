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
