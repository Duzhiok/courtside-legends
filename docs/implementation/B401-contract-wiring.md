# B401 follow-up P1: your word reaches the contract (2026-12-28)

## What was wired, and what was not

Before: renewal read only THIS season's promises (a break not made good this year makes him walk). The free market's `trust` fact read the club's lifetime
`kept / (kept + broken)` for every man alike. Nothing read a man's own history over the years, and nothing read what real minutes had made up for
(docs/implementation/B401-trust-recovery.md).

Now (the record is always `recordWith`: kept, broken, forgiven, the one the talk and the recovery read; owed = broken - forgiven):

* **Renewal** (js/career/contracts.js, `contractStance({ recordOf })`): a price nudge only.
  * wary: owed broken promises outnumber the kept ones, so he asks `waryMarkup` (x1.10) more.
  * trusting: you kept at least `trustingKept` (2) and owe him none, so he takes `trustingDiscount` (x0.95).
  * Stacks with his own character (money-minded and wary = x1.15 x 1.10); tags `wary` / `trusting` are saved in the offseason note and shown in both languages (panel and "last offseason" line).
  * It never changes whether he stays: the leaver rates are calibrated (scripts/measure/contracts-leavers-by-era.mjs) and a record cannot move them. A man with no history, or a CPU club's man, is priced exactly as before.
  * The panel and the offseason ask the same `answers()` over the same promise list, so what you were told is what happens.
* **Free market** (js/modes/careerFreeAgency.js, `trustValue(career, card)`): the `trust` fact is unchanged (`trustOf`, same weight, professionalism); only its input is. A man you promised reads HIS
  history with you, with the broken ones real minutes made up for taken off; a stranger reads the club's totals minus everything forgiven. A man who left keeps his history (his settled
  promises stay in the saved ledger until trimmed). `FA_TUNING` and the offer scoring are untouched (a test pins three of its constants).

## Not done / limits

* UNCALIBRATED: x1.10 and x0.95 are guesses of the same size as the existing character nudges (x1.15, x0.90). Their effect on a full offseason's payroll or on how often a free agent picks the user's club is not measured.
* The ledger trims to the last 30 settled promises, so a man's history with you is forgotten after that many newer ones; the club-wide totals are never trimmed.
* "A man who left keeps his private relationship" is only as deep as that ledger: a separate per-man relationship record that outlives the trim belongs to B400-R1's relationship ledger, which I did not touch.
* Long-term dissatisfaction still makes a man walk only through the existing this-season reasons (broken and not made good, losing, benched). A record never adds a new reason to leave.
