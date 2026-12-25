import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { hiredRoot } from "./helpers/careerFixtures.js";
import { seasonToCard } from "../js/data/players.js";
import { goalProgress, goalText, goalsForNextGame, settleGameGoals } from "../js/career/gameGoals.js";
import { capabilityForOverrideCategory } from "../js/career/careerGuards.js";
import { pledgeProphecy, prophecyBoard, settleProphecy, sleeperCandidates } from "../js/career/draftProphecy.js";
import { resolveFutureKnowledgeChoice } from "../js/modes/timeTravelCareer.js";

// B349: corrupt stored goals / prophecy records must not crash judging or
// fabricate a goal, board, verdict or payout. Valid input is unchanged.

const REAL = JSON.parse(readFileSync(new URL("../js/data/roster.json", import.meta.url), "utf8")).players.map(seasonToCard);

function pledgedRoot() {
  const root = resolveFutureKnowledgeChoice(hiredRoot(), "share-draft-sleeper");
  const board = prophecyBoard(root, REAL);
  return pledgeProphecy(root, board[0].bref, REAL);
}

test("anchor: valid goals, board and prophecy verdict behave as before", () => {
  assert.equal(goalText({ id: "margin", n: 10 }), "赢下 10 分以上");
  assert.equal(goalProgress({ won: true, margin: 12, lines: [] }, { id: "margin", n: 10 }).status, "ahead");
  assert.equal(capabilityForOverrideCategory("__proto__"), null, "B333 own-key lookup stays");
  assert.equal(sleeperCandidates({ year: 1995, seed: 7, players: REAL }).length, 3);
  const pledged = pledgedRoot();
  const judge = pledged.story.prophecy.judgeYear;
  assert.equal(settleProphecy(pledged, { year: judge, players: REAL }), pledged, "not judged early");
  assert.notEqual(settleProphecy(pledged, { year: judge + 1, players: REAL }), pledged, "judged after third season");
});

test("prototype goal ids read as unknown goals, never inherited DEFS values", () => {
  for (const id of ["__proto__", "constructor", "toString", "hasOwnProperty", "valueOf"]) {
    assert.equal(goalText({ id, n: 5 }), "", id);
    assert.equal(goalProgress({ won: true, margin: 20, lines: [] }, { id, n: 5 }), null, id);
  }
});

test("a stored prototype-id goal is redrawn, not judged (settle does not throw)", () => {
  const st = { year: 2026, userTeamId: "A", gameSeq: 0, gameGoals: { seq: 0, goals: [{ id: "constructor", n: 5 }] } };
  const goals = goalsForNextGame(st, []);
  assert.ok(goals.length > 0 && goals.every((goal) => goal.id !== "constructor"), "redrawn real goals");
  const settled = settleGameGoals(st, [], { won: true, margin: 20, lines: [] });
  assert.ok(settled.goals.every((goal) => typeof goal.done === "boolean"));
  assert.ok(Number.isFinite(settled.multiplier));
});

test("sleeperCandidates: corrupt year/players/argument gives no board, never a fabricated one", () => {
  for (const year of [NaN, Infinity, "1995", 1995.5, null, undefined]) {
    assert.deepEqual(sleeperCandidates({ year, seed: 7, players: REAL }), [], `year=${String(year)}`);
  }
  assert.deepEqual(sleeperCandidates({ year: 1995, seed: 7, players: null }), []);
  assert.deepEqual(sleeperCandidates({ year: 1995, seed: 7, players: "abc" }), []);
  assert.deepEqual(sleeperCandidates(null), []);
  assert.deepEqual(sleeperCandidates(), []);
});

test("settleProphecy: corrupt judgeYear/rookieSeason is a no-op, never an early payout", () => {
  const pledged = pledgedRoot();
  const { judgeYear, rookieSeason, madeYear } = pledged.story.prophecy;
  for (const bad of [undefined, null, NaN, Infinity, String(judgeYear), judgeYear + 0.5]) {
    const root = { ...pledged, story: { ...pledged.story, prophecy: { ...pledged.story.prophecy, judgeYear: bad } } };
    assert.equal(settleProphecy(root, { year: madeYear, players: REAL }), root, `judgeYear=${String(bad)}`);
  }
  for (const bad of [undefined, null, NaN, String(rookieSeason), rookieSeason + 0.5]) {
    const root = { ...pledged, story: { ...pledged.story, prophecy: { ...pledged.story.prophecy, rookieSeason: bad } } };
    assert.equal(settleProphecy(root, { year: judgeYear + 1, players: REAL }), root, `rookieSeason=${String(bad)}`);
  }
});
