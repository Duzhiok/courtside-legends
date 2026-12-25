/**
 * B327: fallback review of js/modes/leagueCareerPhase.js (45 lines),
 * playerDevelopment.js (300) and careerContract.js (327). Fixed here:
 * careerPerformance() crashed on corrupt seasonHistory/eventLog shapes and
 * fabricated championships / negative-or-NaN win rates from corrupt records;
 * seasonPhaseLabel() read inherited prototype values for "constructor" /
 * "__proto__" / "toString" and returned undefined instead of the existing
 * "—" fallback. Pure corrupt-input guards; valid inputs stay byte-identical.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { careerPerformance } from "../js/modes/careerContract.js";
import { seasonPhaseLabel } from "../js/modes/leagueCareerPhase.js";

function rootWith(history, eventLog = []) {
  return {
    leagueCareer: { season: { year: 1996 }, management: { seasonHistory: history } },
    story: { frontOfficeTrust: 50, eventLog, employment: { status: "active" } },
  };
}
const summary = (w, l, championId = "LAL", teamId = "CHI") => ({
  year: 1995, teamId, record: { w, l }, championId,
});

test("anchor: valid history and phase labels are unchanged", () => {
  const p = careerPerformance(rootWith(
    [summary(50, 32, "CHI"), summary(30, 52)],
    [{ type: "season-goal-result", achieved: true }, { type: "season-goal-result", achieved: false }],
  ));
  assert.equal(p.seasons, 2);
  assert.equal(p.wins, 80);
  assert.equal(p.games, 164);
  assert.equal(p.championships, 1);
  assert.equal(p.goalHitRate, 0.5);
  assert.equal(seasonPhaseLabel("playoffs"), "季后赛");
  assert.equal(seasonPhaseLabel("regular", "en"), "Regular Season");
  assert.equal(seasonPhaseLabel("bogus"), "—");
});

test("careerPerformance: corrupt seasonHistory/eventLog read as empty, never throw", () => {
  for (const history of ["abc", { length: 2 }, 42, true]) {
    const p = careerPerformance(rootWith(history));
    assert.equal(p.seasons, 0, `history ${JSON.stringify(history)}`);
    assert.equal(p.wins, 0);
    assert.equal(p.championships, 0);
    assert.equal(p.goalHitRate, null);
  }
  // Null / non-object entries are skipped; the real season still counts.
  const p = careerPerformance(rootWith([null, "junk", 7, summary(50, 32, "CHI")]));
  assert.equal(p.seasons, 1);
  assert.equal(p.wins, 50);
  assert.equal(p.championships, 1);
  // Corrupt eventLog shapes / entries do not throw and invent no goal record.
  for (const eventLog of ["abc", { type: "season-goal-result" }, 42, [null, "junk", { type: "other" }]]) {
    assert.equal(careerPerformance(rootWith([], eventLog)).goalHitRate, null);
  }
});

test("careerPerformance: missing champion/team ids never fabricate a championship", () => {
  const p = careerPerformance(rootWith([
    { year: 1991, record: { w: 50, l: 32 } }, // championId and teamId both undefined
    summary(50, 32, null, null),
    summary(50, 32, "", ""),
  ]));
  assert.equal(p.championships, 0);
  assert.equal(p.seasons, 3);
});

test("careerPerformance: negative / Infinity / string records never poison wins or rates", () => {
  const p = careerPerformance(rootWith([
    summary(-10, 32),
    summary(Infinity, 32),
    summary("50", "32"),
    summary(40, -5),
  ]));
  assert.equal(p.wins, 40, "only the finite non-negative numeric wins count");
  assert.equal(p.games, 40 + 32 + 32, "corrupt w/l components read as 0, real ones still count");
  assert.ok(Number.isFinite(p.winRate) && p.winRate >= 0 && p.winRate <= 1);
  assert.ok(Number.isFinite(p.lastSeasonRate));
  assert.equal(p.consecutiveBadSeasons, false);
});

test("seasonPhaseLabel: prototype keys fall back to the existing dash", () => {
  for (const phase of ["constructor", "__proto__", "toString", "hasOwnProperty", null, undefined, 42]) {
    assert.equal(seasonPhaseLabel(phase), "—", `phase ${String(phase)}`);
    assert.equal(seasonPhaseLabel(phase, "en"), "—");
  }
});
