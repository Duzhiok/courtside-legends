import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { hiredRoot } from "./helpers/careerFixtures.js";
import { seasonToCard } from "../js/data/players.js";
import {
  drawGameGoals, gameSeq, goalProgress, goalText, goalsForNextGame, rewardMultiplier, settleGameGoals,
} from "../js/career/gameGoals.js";
import { OVERRIDE_CAPABILITIES, capabilityForOverrideCategory } from "../js/career/careerGuards.js";
import { pledgeProphecy, prophecyBoard, settleProphecy, sleeperCandidates } from "../js/career/draftProphecy.js";
import { resolveFutureKnowledgeChoice } from "../js/modes/timeTravelCareer.js";

// B350: B349 recorded findings 4-6 -- corrupt lines/inputs must not crash
// judging or fabricate a met goal, multiplier, board, verdict or trust.
// Valid input is unchanged.

const REAL = JSON.parse(readFileSync(new URL("../js/data/roster.json", import.meta.url), "utf8")).players.map(seasonToCard);

function pledgedRoot() {
  const root = resolveFutureKnowledgeChoice(hiredRoot(), "share-draft-sleeper");
  const board = prophecyBoard(root, REAL);
  return pledgeProphecy(root, board[0].bref, REAL);
}

test("anchor: valid goals/multiplier/seq/capability behave as before", () => {
  assert.equal(goalText({ id: "margin", n: 10 }), "赢下 10 分以上");
  assert.equal(goalProgress({ won: true, margin: 12, lines: [] }, { id: "margin", n: 10 }).status, "ahead");
  assert.equal(goalProgress({ lines: [{ ast: 20 }, { ast: 15 }] }, { id: "assists", n: 35 }).status, "done");
  assert.equal(rewardMultiplier({ handPlayed: true, done: 2 }), 2.25);
  assert.equal(gameSeq({ gameSeq: 2.9 }), 2);
  assert.equal(capabilityForOverrideCategory("rotation"), "setRotation");
  assert.equal(capabilityForOverrideCategory("dance"), null);
  assert.equal(drawGameGoals("2026|A|0", []).length, 2);
});

test("corrupt box-score lines never throw and never fabricate a met goal", () => {
  const assists = goalProgress(
    { lines: [null, { ast: "99" }, { ast: Infinity }, { ast: 20 }, "junk"] },
    { id: "assists", n: 35 },
  );
  assert.equal(assists.cur, 20, "string/Infinity assists are not counted");
  assert.equal(assists.status, "open");
  const star = goalProgress({ lines: [null, { pts: "99" }, { pts: Infinity }] }, { id: "star", n: 30 });
  assert.equal(star.cur, 0);
  assert.equal(star.status, "open");
  const balance = goalProgress(
    { lines: [null, { pts: "99" }, { pts: Infinity }, { pts: 12 }] },
    { id: "balance", n: 5 },
  );
  assert.equal(balance.cur, 1, "only the real double-figure line counts");
  const rookie = goalProgress(
    { lines: [null, { id: "p1", min: "99" }, { id: "p1", min: Infinity }] },
    { id: "rookie", n: 20, playerId: "p1", name: "Kid" },
  );
  assert.equal(rookie.status, "open", "string/Infinity minutes do not meet the goal");
  // A corrupt turnover line must not read as 0 and meet the budget goal.
  const st = { year: 2026, userTeamId: "A", gameSeq: 0, gameGoals: { seq: 0, goals: [{ id: "careful", n: 16 }] } };
  const settled = settleGameGoals(st, [], { won: true, margin: 5, lines: [{ tov: Infinity }] });
  assert.equal(settled.goals[0].done, false);
  assert.equal(settled.done, 0);
});

test("drawGameGoals/goalsForNextGame/gameSeq tolerate corrupt input", () => {
  assert.equal(drawGameGoals("2026|A|0", null).length, 2);
  assert.equal(drawGameGoals("2026|A|0", "junk").length, 2);
  assert.equal(drawGameGoals("2026|A|0", [null, undefined, 42]).length, 2);
  assert.ok(Array.isArray(goalsForNextGame(null, [])));
  assert.ok(Array.isArray(goalsForNextGame(undefined, null)));
  for (const bad of ["5", Infinity, NaN, null, true, [5]]) {
    assert.equal(gameSeq({ gameSeq: bad }), 0, `gameSeq=${String(bad)}`);
  }
});

test("rewardMultiplier: corrupt done/handPlayed never fabricates XP", () => {
  assert.equal(rewardMultiplier({ done: NaN }), 1);
  assert.equal(rewardMultiplier({ done: Infinity }), 1);
  assert.equal(rewardMultiplier({ done: "2" }), 1);
  assert.equal(rewardMultiplier({ handPlayed: "false", done: 0 }), 1, "\"false\" is not hand-played");
  assert.equal(rewardMultiplier({ handPlayed: 1, done: 0 }), 1);
  assert.equal(rewardMultiplier(null), 1);
  assert.ok(rewardMultiplier({ done: 99 }) <= 1.5, "done is capped at the goals per game");
});

test("settleGameGoals: corrupt st/report/opts refuses safely, never fabricates done", () => {
  const st = { year: 2026, userTeamId: "A", gameSeq: 0 };
  const settled = settleGameGoals(st, [], null, null);
  assert.equal(settled.done, 0);
  assert.equal(settled.multiplier, 1);
  assert.ok(settled.goals.every((goal) => goal.done === false));
  assert.deepEqual(settleGameGoals(null, [], { won: true, margin: 99, lines: [] }),
    { handPlayed: false, goals: [], done: 0, multiplier: 1 });
  const st2 = { year: 2026, userTeamId: "A", gameSeq: 0 };
  assert.equal(settleGameGoals(st2, [], { won: true, margin: 99, lines: [] }, { handPlayed: "false" }).handPlayed, false);
});

test("goalText/goalProgress: corrupt n reads as no goal, never prints undefined/NaN", () => {
  for (const n of [undefined, NaN, Infinity, "10", 0, -3, null]) {
    assert.equal(goalText({ id: "margin", n }), "", `n=${String(n)}`);
    assert.equal(goalProgress({ won: true, margin: 99, lines: [] }, { id: "margin", n }), null, `n=${String(n)}`);
  }
  assert.equal(goalText({ id: "rookie", n: 20 }), "", "rookie without playerId/name is not a goal");
});

test("prophecyBoard/pledgeProphecy: corrupt root/eventLog never throws the wrong error", () => {
  for (const root of [null, undefined, {}, { leagueCareer: null }, { leagueCareer: { season: null } }, "junk"]) {
    assert.deepEqual(prophecyBoard(root, REAL), [], `root=${JSON.stringify(root)}`);
  }
  for (const eventLog of [[null, 42], {}, 42, "abc", null]) {
    assert.throws(
      () => pledgeProphecy({ story: { eventLog } }, "nobody", []),
      /only after choosing to share a draft sleeper/,
      `eventLog=${JSON.stringify(eventLog)}`,
    );
  }
});

test("settleProphecy: missing eventLog / string trust settles finitely, corrupt players/opts no-op", () => {
  const pledged = pledgedRoot();
  const judge = pledged.story.prophecy.judgeYear;
  const corrupt = {
    ...pledged,
    story: { ...pledged.story, frontOfficeTrust: "50", eventLog: undefined },
  };
  const settled = settleProphecy(corrupt, { year: judge + 1, players: REAL });
  assert.notEqual(settled, corrupt, "a real verdict still settles");
  assert.ok(Number.isFinite(settled.story.frontOfficeTrust), "trust is never NaN");
  assert.ok(Array.isArray(settled.story.eventLog) && settled.story.eventLog.length === 1);
  assert.equal(settleProphecy(pledged, { year: judge + 1, players: null }), pledged);
  assert.equal(settleProphecy(pledged, null), pledged);
});

test("sleeperCandidates: same-length in-place card swap is not served stale; NaN overall excluded", () => {
  const card = (bref, season, ovr) => ({
    bref, season, ovr2k: ovr, ratingSource: "anchor",
    name: bref, id: `${bref}-${season}`, pos: "SF", team: "AAA", raw: {},
  });
  const players = [
    card("sleeper", 2001, 60), card("sleeper", 2002, 85), card("sleeper", 2003, 85),
    card("decoy1", 2001, 65), card("decoy1", 2002, 66), card("decoy1", 2003, 66),
    card("decoy2", 2001, 64), card("decoy2", 2002, 65), card("decoy2", 2003, 65),
    card("nanman", 2001, NaN), card("nanman", 2002, NaN), card("nanman", 2003, NaN),
  ];
  const board = sleeperCandidates({ year: 2000, seed: 7, players });
  assert.equal(board.length, 3);
  assert.ok(board.every((row) => Number.isFinite(row.rookieOvr) && Number.isFinite(row.low)));
  // Same length, different cards in place: the cache must not serve the old board.
  players[0] = card("sleeper", 2001, 90);
  players[1] = card("sleeper", 2002, 90);
  players[2] = card("sleeper", 2003, 90);
  assert.deepEqual(sleeperCandidates({ year: 2000, seed: 7, players }), [],
    "no sleeper remains once the cards are swapped in place");
});

test("careerGuards: capability table is frozen; throwing-toString category reads ungated", () => {
  assert.ok(Object.isFrozen(OVERRIDE_CAPABILITIES));
  const evil = { toString() { throw new Error("boom"); } };
  assert.equal(capabilityForOverrideCategory(evil), null);
  assert.equal(capabilityForOverrideCategory(Symbol("rotation")), null);
  assert.equal(capabilityForOverrideCategory(42), null);
});
