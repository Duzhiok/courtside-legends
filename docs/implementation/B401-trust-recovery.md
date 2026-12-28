# B401 follow-up P1: trust recovery (2026-12-28)

## The problem

What your word is worth to a man was a lifetime count: promises you kept against promises you broke (`recordWith`). Once he held more broken than kept he refused a plain
explanation of his role, and the only way back was to make more promises and keep every one (at most two open, each judged after 8 team games). A man you had simply started
to play properly again got no credit for it.

## The rule (js/career/lockerRoom.js `mendTrust`, `TRUST_RULE`)

* Every 20 team games (`windowGames`, deliberately longer than the 8-game promise window) in which a man who is owed really got what his rank gets, one broken promise is made up for.
  "What his rank gets" is the same line that stops a man being called slipping: his minutes per TEAM game over the window, at least 0.85 (`ROLE_GAP.watchLine`) of the league's median at his rank
  (`rankBaseline`). No second signal.
* The record is never rewritten: `broken` stays, `forgiven` (saved per man, never above `broken`) is counted beside it, and he refuses an explanation only while `broken - forgiven > kept`
  (`explanationRefusal`, so the note by the button and the click still read one function).
* Only minutes count. Talks, promises, declines and clicks cannot earn it. A window that holds an open promise is thrown away (the promise judges those minutes; they are never paid twice).
  A hurt man, a man with no role expectation, a league with no baseline for his rank, and a season change do not advance or carry a window.
* A man who owes nothing keeps no window; the last make-up deletes it, so settling again changes nothing (idempotent, safe to call after every game).
* Saved state: `management.lockerRoom.forgiven = {bref: n}` and `mend = {bref: {year, game, minutes}}`. An old save has neither and reads as no recovery; corrupt entries are dropped.
* The panel's record line adds "made up for with real minutes N" only once there is one.

## Not done / limits

* Checked by unit tests and 6 mutations (bar removed, window shortened, open-promise reset removed, forgiven ignored by the refusal, uncapped, injured judged), and by the full suite
  (7484 tests). Not run through a full simulated season: the window is judged on the same minutes the existing role-gap measurements calibrated (docs/implementation/gm-role-talk.txt),
  but how often a real held-back man earns a make-up credit is unmeasured.
* The make-up only lifts the explanation refusal today. Wiring the (kept, broken, forgiven) record into renewal and the free market is the next slice.
