// Player Reborn Milestones #13, first playable slice (?exp=milestones):
// firsts + single-game marks fire live from the log, settle idempotently
// with one timeline event each, and the report / timeline / museum all
// read the same records. No rating, trust or game ever changes.
import test from "node:test";
import assert from "node:assert/strict";
import { experimentOn } from "../js/core/experiments.js";
import {
  careerTotals,
  describeMilestones,
  milestonesFor,
  milestoneText,
  mirrorMilestonesToAccount,
  settleMilestones,
} from "../js/reborn/milestones.js";
import { buildSeason, playGame } from "../js/reborn/season.js";
import { createRebornState, REBORN_TEAM_IDS } from "../js/reborn/identity.js";
import { settlePlayoffSeason } from "../js/reborn/honors.js";
import { advanceLeague, leagueStandings } from "../js/reborn/league.js";
import { startPlayoffs } from "../js/reborn/playoffs.js";
import { legacyOf, legacySummaryFor } from "../js/career/careerRelationships.js";
import { careerTimelineHtml, milestonesPanelHtml, rebornReportHtml } from "../js/ui/reborn/rebornView.js";
import { coin, fakeUserLog, playRun, ROWS, run, userAlways } from "./helpers/rebornLeagueFixtures.js";

/** One log line; the defaults are a DNP (dressed, no minutes, no line). */
const g = (game, { year = 1997, opp = "LAL", min = 0, pts = 0, reb = 0, ast = 0, stl = 0, blk = 0, started = false, won = false, po = null } = {}) =>
  ({ year, game, gameId: `g${year}-${game}`, started, opp, home: true, min, pts, reb, ast, stl, blk, won, ...(po ? { po } : {}) });

/** A bare run whose log is exactly `entries` (no engine, no bracket). */
const logged = (entries, extra = {}) => ({ seed: "ms-test", player: { teamId: "LAL", seasonLog: entries }, timeline: { events: [] }, ...extra });

const ids = (list) => list.map((m) => m.id);

test("the experiment registers: ?exp=milestones turns it on, ?exp=off clears it, an unknown name never does", () => {
  const memory = (json = "[]") => {
    let value = json;
    return { getItem: () => value, setItem: (_, v) => { value = v; }, removeItem: () => { value = "[]"; } };
  };
  assert.equal(experimentOn("milestones", { search: "?exp=milestones", storage: memory() }), true);
  assert.equal(experimentOn("milestones", { search: "?exp=off", storage: memory('["milestones"]') }), false);
  assert.equal(experimentOn("milestones", { search: "?exp=typo", storage: memory() }), false);
});

test("firsts fire on the right game and only once: appearance, points, assist, start, win", () => {
  const reborn = logged([
    g(1, { min: 0 }), // dressed, DNP: no appearance, no points
    g(2, { min: 12, pts: 0, ast: 0 }),
    g(3, { min: 15, pts: 4, ast: 2, won: true }),
    g(4, { min: 20, pts: 8, ast: 1, started: true }),
  ]);
  const found = milestonesFor(reborn);
  const byId = Object.fromEntries(found.map((m) => [m.id, m]));
  assert.equal(byId["first-appearance"].game, 2);
  assert.equal(byId["first-points"].game, 3);
  assert.equal(byId["first-assist"].game, 3);
  assert.equal(byId["first-start"].game, 4);
  assert.equal(byId["first-win"].game, 3);
  assert.equal(found.filter((m) => m.kind === "first").length, 5, "no double-double, no triple-double, no playoffs on this log");
  assert.equal(ids(found).length, new Set(ids(found)).size, "each milestone once");
});

test("single-game marks: every rung of the owner's ladder, repeats aggregate with the first game kept", () => {
  const reborn = logged([
    g(1, { min: 20, pts: 6, reb: 6, ast: 3, stl: 2, blk: 2 }),
    g(2, { min: 22, pts: 11, reb: 11, ast: 5, stl: 3, blk: 3 }),
    g(3, { min: 25, pts: 32, reb: 16, ast: 11, stl: 5, blk: 5 }),
    g(4, { min: 25, pts: 31, reb: 21, ast: 16, stl: 2, blk: 2 }),
  ]);
  const byId = Object.fromEntries(milestonesFor(reborn).map((m) => [m.id, m]));
  assert.deepEqual(["pts-5", "pts-10", "pts-15", "pts-20", "pts-30"].map((id) => byId[id]?.game), [1, 2, 3, 3, 3]);
  assert.equal(byId["pts-30"].count, 2, "two 30-point games, one line");
  assert.equal(byId["pts-40"], undefined, "nothing invented above the log");
  assert.equal(byId["reb-20"].game, 4);
  assert.equal(byId["ast-15"].game, 4);
  assert.equal(byId["stl-5"].count, 1);
  assert.equal(byId["blk-5"].count, 1);
  // A double-double is any two of pts/reb/ast >= 10; a triple-double all three.
  assert.equal(byId["first-double-double"].game, 2, "11 pts + 11 reb in game 2");
  assert.equal(byId["first-triple-double"].game, 3, "32 / 16 / 11 in game 3");
  assert.equal(byId["first-double-double"].kind, "first");
});

test("career totals: the crossing game is recorded, with the running total at the time", () => {
  const entries = [];
  for (let i = 1; i <= 12; i++) entries.push(g(i, { min: 20, pts: 9 })); // 9 pts a game: 100 pts in game 12
  const reborn = logged(entries);
  assert.deepEqual(careerTotals(reborn), { games: 12, pts: 108, reb: 0, ast: 0, stl: 0, blk: 0 });
  const byId = Object.fromEntries(milestonesFor(reborn).map((m) => [m.id, m]));
  assert.equal(byId["games-10"].game, 10);
  assert.equal(byId["games-50"], undefined);
  assert.equal(byId["career-pts-100"].game, 12);
  assert.equal(byId["career-pts-100"].value, 108, "the running total when it crossed, not the threshold");
  assert.equal(byId["career-pts-500"], undefined);
});

test("settle is idempotent: run twice, same record; a reload settles nothing twice; timeline gets one line each", () => {
  const reborn = logged([g(1, { min: 20, pts: 12, reb: 11, ast: 5, won: true, started: true })]);
  const once = settleMilestones(reborn);
  assert.notEqual(once, reborn, "something settled");
  assert.equal(once.milestones.length, milestonesFor(reborn).length);
  assert.equal(once.timeline.events.filter((e) => e.event === "milestone").length, once.milestones.length);
  assert.equal(settleMilestones(once), once, "already settled: the very same state comes back");
  const reloaded = JSON.parse(JSON.stringify(once));
  assert.equal(settleMilestones(reloaded), reloaded, "a reloaded save settles nothing twice");
  assert.equal(reborn.milestones, undefined, "the input is never mutated");
  assert.equal(reborn.timeline.events.length, 0);
});

test("settle touches milestones and the timeline only: trust, ratings, growth and the log are exactly as they were", () => {
  const reborn = {
    seed: "ms-test",
    player: { teamId: "LAL", coachTrust: 42, growth: { spd: 1 }, seasonLog: [g(1, { min: 20, pts: 12 }), g(2, { min: 20, pts: 8 })] },
    timeline: { events: [] },
  };
  const settled = settleMilestones(reborn);
  const strip = (r) => { const c = structuredClone(r); delete c.milestones; if (c.timeline) c.timeline.events = c.timeline.events.filter((e) => e.event !== "milestone"); return c; };
  assert.deepEqual(strip(settled), strip(reborn));
});

test("an old save with a partial log shows only what the log supports, nothing back-filled", () => {
  const oneGame = logged([g(1, { min: 5, pts: 2 })]);
  assert.deepEqual(ids(milestonesFor(oneGame)), ["first-appearance", "first-points"]);
  assert.deepEqual(milestonesFor(logged([])), [], "an empty log derives nothing");
  const empty = logged([]);
  assert.equal(settleMilestones(empty), empty, "an empty log settles nothing");
});

test("a milestone's line names the game and the opponent, in both languages", () => {
  const m = milestonesFor(logged([g(3, { min: 20, pts: 22, started: true })])).find((x) => x.id === "pts-20");
  assert.equal(milestoneText(m, "zh"), "单场 20 分 · 第 3 场对 LAL");
  assert.equal(milestoneText(m, "en"), "20-points game · Game 3 vs LAL");
  assert.deepEqual(describeMilestones([m], "zh"), ["里程碑：单场 20 分 · 第 3 场对 LAL"]);
  assert.deepEqual(describeMilestones([], "zh"), []);
});

/** A run at the end of its regular season, bracket started, player's run played to `winRounds` wins. */
function finished(seed, year, winRounds, { minutes = 20 } = {}) {
  const reborn = run(seed, year);
  fakeUserLog(reborn, year, userAlways(reborn, true));
  advanceLeague(reborn, ROWS, { year, simulate: coin });
  reborn.playoffs = startPlayoffs(leagueStandings(reborn, year), { year, userId: reborn.player.teamId });
  playRun(reborn.playoffs, winRounds, { reborn, minutes });
  return reborn;
}

test("playoff achievements: first playoffs, first playoff game, first series win — and a title only once the honour exists", () => {
  const reborn = finished("ms-po-1", 2014, 1); // wins round one, loses round two
  const settled = settleMilestones(reborn);
  const byId = Object.fromEntries(settled.milestones.map((m) => [m.id, m]));
  assert.ok(byId["first-playoffs"], "the team's first playoff game is on the log");
  assert.ok(byId["first-playoff-game"], "he played in it (20 minutes a game)");
  assert.equal(byId["first-series-win"].round, 1, "the first series he won was round one");
  assert.equal(byId["first-title"], undefined, "no title yet: no honour, no milestone");
  // The title is a milestone only after the honour is settled — the settle inside a playoff game cannot see it yet.
  const withHonors = settlePlayoffSeason(reborn);
  assert.equal(withHonors.honors, undefined, "lost in round two: no honour at all");
  assert.equal(settleMilestones(withHonors).milestones.find((m) => m.id === "first-title"), undefined);

  const champ = finished("ms-po-2", 2014, 4);
  assert.equal(settleMilestones(champ).milestones.find((m) => m.id === "first-title"), undefined, "before the honour, no title milestone");
  const titled = settleMilestones(settlePlayoffSeason(champ));
  const title = titled.milestones.find((m) => m.id === "first-title");
  assert.ok(title, "the honour settles, then the milestone follows");
  assert.equal(title.year, 2014);
  assert.ok(title.game != null && title.opp, "the clinching game is on the record");
  assert.equal(titled.milestones.find((m) => m.id === "first-series-win").round, 1);
});

test("the account mirror is idempotent, and the museum reads the milestone headline type", () => {
  const reborn = logged([g(1, { min: 20, pts: 12, started: true, won: true })]);
  const settled = settleMilestones(reborn);
  const account = {};
  assert.equal(mirrorMilestonesToAccount(account, settled), settled.milestones.length);
  assert.equal(mirrorMilestonesToAccount(account, settled), 0, "mirroring again adds nothing");
  assert.equal(mirrorMilestonesToAccount(null, settled), 0);
  assert.equal(mirrorMilestonesToAccount(account, logged([])), 0);
  const legacy = legacyOf(account).filter((e) => e.type === "milestone");
  assert.equal(legacy.length, settled.milestones.length);
  assert.ok(legacy.every((e) => e.summary && e.summaryEn));
  const summary = legacySummaryFor(account);
  assert.ok(summary.headlines.some((h) => h.type === "milestone"), "the museum's headline list carries the type");
});

test("the post-game report, the timeline and the panel all read the same records", () => {
  const reborn = logged([g(1, { min: 20, pts: 6 }), g(2, { min: 20, pts: 22, reb: 11, started: true })]);
  const settled = settleMilestones(reborn);
  const fresh = settled.milestones;
  const report = { game: 2, year: 1997, won: true, home: true, opp: "BOS", score: { home: 100, away: 90 }, line: { min: 20, pts: 22, reb: 11, ast: 0 }, trustAfter: 30, trustDelta: 1, roleAfter: "rotation", milestones: fresh.filter((m) => m.game === 2) };
  const html = rebornReportHtml({ report, lang: "zh" });
  assert.ok(html.includes("milestone-feedback"), "the report carries the milestone lines");
  assert.ok(html.includes("单场 20 分"), "tonight's mark is in the report");
  assert.ok(!html.includes("首次登场"), "game 1's first is not tonight's news");
  const timeline = careerTimelineHtml({ reborn: settled, lang: "zh" });
  assert.ok(timeline.includes("里程碑"), "the career timeline shows milestone lines");
  assert.ok(timeline.includes("单场 20 分"), "the same mark, the same words");
  const panel = milestonesPanelHtml({ reborn: settled, lang: "en" });
  assert.ok(panel.includes("Firsts") && panel.includes("Single-game"), "the panel groups by tier");
  assert.ok(panel.includes("First appearance"), "the firsts are in the panel");
  assert.ok(panel.includes("×"), "a repeated mark aggregates in the panel");
  assert.equal(milestonesPanelHtml({ reborn: logged([]), lang: "zh" }), "", "no milestones, no panel");
  assert.equal(rebornReportHtml({ report: { ...report, milestones: undefined }, lang: "zh" }).includes("milestone-feedback"), false, "no milestones tonight, no lines");
});

function twoGameSeason(reborn) {
  const teamId = reborn.player.teamId;
  const [opp1, opp2] = REBORN_TEAM_IDS.filter((t) => t !== teamId).slice(0, 2);
  return buildSeason(reborn, ROWS, {
    games: [
      { homeId: teamId, awayId: opp1, day: 1, played: false },
      { homeId: opp2, awayId: teamId, day: 2, played: false },
    ],
  });
}

test("real game, default path bit-for-bit: off, no milestone exists anywhere; on, the same game settles the same log", { timeout: 120000 }, async () => {
  const strip = (r) => {
    const c = structuredClone(r);
    delete c.milestones;
    delete c.playtest; // the playtest ledger records WHICH experiments a game ran with (js/reborn/playtest.js): it is a record of the switch, not game state
    if (c.timeline) c.timeline.events = c.timeline.events.filter((e) => e.event !== "milestone");
    return c;
  };
  // Adaptive personality (B240 AC6) and PnR coverage (AC7) off: this pins the milestone settle to a
  // known real-game trajectory. With either on, the garbage-role hero (target 4) never gets in and
  // his team still wins 84-46, so the team-achievement first-win fires on a DNP (CI 50470853064,
  // again 50476829584) — a trajectory change, not a milestone change: first-win derives from the
  // log's won flag like first-playoffs, and both-off reproduces the pre-AC6 game exactly
  // (2 min, 3 pts, won 77-64).
  const offReborn = createRebornState("ms-real-1", ROWS);
  const off = await playGame(offReborn, twoGameSeason(offReborn), ROWS, { adaptivePersonality: false, adaptiveCoverage: false });
  const onReborn = createRebornState("ms-real-1", ROWS);
  const on = await playGame(onReborn, twoGameSeason(onReborn), ROWS, { milestones: true, adaptivePersonality: false, adaptiveCoverage: false });
  assert.equal(off.reborn.milestones, undefined, "off: no milestone record");
  assert.equal(off.reborn.timeline.events.some((e) => e.event === "milestone"), false, "off: no timeline line");
  assert.equal(off.report.milestones, undefined, "off: no report line");
  assert.deepEqual(strip(on.reborn), strip(off.reborn), "on settles milestones and nothing else");
  const offReport = { ...off.report };
  delete offReport.milestones;
  const onReport = { ...on.report };
  delete onReport.milestones;
  assert.deepEqual(onReport, offReport, "the reports match apart from the milestone lines");
  assert.deepEqual(on.reborn.milestones, milestonesFor(on.reborn), "the stored record is exactly what the log derives");
  assert.equal(on.reborn.timeline.events.filter((e) => e.event === "milestone").length, on.reborn.milestones.length);
  if (on.report.milestones) assert.deepEqual(ids(on.report.milestones).sort(), ids(on.reborn.milestones).sort(), "everything that fired tonight is in the report");
  if (on.reborn.player.seasonLog[0]?.min > 0) {
    assert.ok(on.reborn.milestones.some((m) => m.id === "first-appearance"), "a real first game fires the appearance");
  } else {
    assert.equal(on.reborn.milestones.length, 0, "a DNP fires nothing");
  }
});
