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

## Limits

* Coach roles can scout (they may suggest the draft), so they can interview too; a player-role career cannot.
* Only the focus is read. The design also mentions career goals and club fit; those need real consumers first (a generated man's `needsBias` is the only character he has).
* The first label is almost always "wants to grow" for a young man (it is his age), so an interview's real information is the second one.
* The board's layout on a phone was not checked in a real browser.
