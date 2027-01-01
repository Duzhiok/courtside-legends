# B401 follow-up: the private interview (GM6, 2026-12-29)

B277 rejected it because a prospect had no character to read. `needsBias` (B401-prospect-character.md) gave him one, so this is the slice that reads it.

## What it is

On the scouted draft board every prospect gets "Interview · 1 pt" beside the scout and the workout. One interview costs `INTERVIEW_COST = 1` scouting point (a workout is 2) and shows
his **character**: the two needs that stand out, the same `playerNeeds` focus the contract rules, the free market and the locker-room talks read, so what you learn is what he will act on.
It is labelled "game inference" (`needsLineHtml`), like everywhere else.

* **Truth-backed, nothing to roll.** The answer is read off his real card (`interviewRead`, js/engine/draftInterview.js): a generated man's seeded `needsBias` on his age, a historical man's card.
  It is categorical, not a band, so there is no noise to re-roll; the save keeps only that the interview was held (`management.scouting.interviews = {prospectId: true}`).
* **No farming.** One per prospect per draft year; a held interview is refused; points are derived from games played (the same budget as scouts and workouts), so the only way to more is playing.
* **Never changes the man.** A test pins that the prospect's card is byte-identical before and after.
* **Shared rules.** A workout and an interview had the same five refusal checks (role, no class, not in class, already held, points). They are now one function, `scoutActionBlock`
  (js/modes/careerScouting.js); `workoutBlock` adds only its roster check. Every writer of `management.scouting` now carries `interviews` (a scout or a workout used to rebuild the
  object and would have erased it; a test runs all three in three orders).

## Files

js/engine/draftInterview.js (new), js/modes/careerInterview.js (new), js/modes/careerScouting.js, js/modes/careerWorkout.js, js/ui/draftScoutingHtml.js, js/ui/leagueManagementView.js, js/app.js (one handler), css/style.css
(`.draft-interview .nowrap`: `.nowrap` is region-scoped, not global). Tests: tests/careerInterview.test.js (7), one assertion in careerScouting.test.js updated (the saved shape now also has `interviews: {}`).
5 mutations (free, a scout dropping the record, a workout dropping it, repeatable, reading a default character) are all caught.

## It is also a meeting (GM7 step 1: the bond before the draft)

Sitting a prospect down, or working him out, is a real acquaintance. Both now write ONE meeting into the manager's book (B400-R1, `management.recruiting.bonds`) under his stable
`bref` (a historical prospect's real id; a generated one's `bref = prospectId`, which his card keeps after the draft), via the shared `recordMeeting` (js/modes/careerRecruiting.js).
`RECRUIT.sourceWeight` gained `interview: 1, workout: 1`; the ledger already counts a (year, source) once, so it cannot be farmed: a second interview is refused anyway, and a second
season's meeting counts again, which is the only way to a deeper bond. An interview plus a workout in one season = 2 points = "familiar" (you may read all that stands out about him).
It never touches a contract, a pick or a rating: a drafted man is still drafted by whoever picks him, and the bond only decides what you are allowed to KNOW about him once he is a
man on another club you can follow (the panel reads `levelOf(bonds[bref])`). A career with no contracts rule has no book: `recordMeeting` returns it unchanged.
Tests (tests/careerInterview.test.js, 11): both sources recorded once a season, 3 meetings across 2 seasons, name kept as a contact, unknown sources never written, a refused interview writes nothing,
no contracts rule = unchanged, and the end-to-end read (a bond written before he is in the league is read when you follow him; without it he is a stranger). 5 mutations caught.

## Limits

* Coach roles can scout (they may suggest the draft), so they can interview too; a player-role career cannot.
* Only the focus is read. The design also mentions career goals and club fit; those need real consumers first (a generated man's `needsBias` is the only character he has).
* The first label is almost always "wants to grow" for a young man (it is his age), so an interview's real information is the second one.

## Real-browser QA (phone 360x780 + desktop 1440x900, zh + en)

`scripts/qa/gm6-interview.mjs` (13 checks per viewport): a real click spends 1 point and shows "Interview: Character (game inference): A · B"; his button is gone and the others remain;
a reload shows the same line and the point stays spent; no horizontal overflow, no card scrolling sideways, buttons 34px (desktop) / 44px (phone) tall, no page errors.
The phone check that matters: every character label is ONE line box with computed `white-space: nowrap`. NOT vacuous: deleting the `.draft-interview .nowrap` selector makes it fail
("Wants the ball" and "渴望成长" really break in the middle on a phone); restored, it passes. This is the region-scoped `.nowrap` trap from B276.

P2 layout (B401 locker card) is asserted in `scripts/qa/gm2-locker-room.mjs` on every card at 1440 / 390 / 320 / 430, zh and en: the promise button is a full row of its own, the two short answers share the row under it at the same height, nothing pokes out or is clipped, the card's paragraphs have a computed margin of 0, and the page does not scroll sideways. It found (and the fix in `css/style.css` removes) the English pair stacking at 390/430 and uneven button heights.

**Harness note, root cause found (B401 P2 follow-up):** the intermittent `homeActive` / `resumeToHub` timeout was NOT a browser flake. `scripts/serve_nocache.py` listened with the default backlog of 5; one page (re)load fires 100+ module requests at once, the overflow got `ERR_CONNECTION_RESET` for local `/js` and `/css` files, and the app then sat on its loading screen for good (a module that never loads never resolves). Reproduced in 4 reloads: 2 hung; with `request_queue_size = 256` 8 of 8 boot in 1-3 s. So a timeout at the boot screen is the dev server, and after this fix it is a result worth looking at, not noise. Leftover `chrome-headless-shell` processes from crashed runs still slow a machine down, but do NOT `pkill -f chrome-headless-shell`: it kills every session's browser run on the machine (a blanket pkill closed two of this follow-up's QA runs mid-test, both at the same instant, with `Target page, context or browser has been closed`). Kill only PIDs you started, and treat that error as a killed run, not a result.
