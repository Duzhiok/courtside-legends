// B311: B307 recorded findings 8-9 (trivial subset). applyPlan.js: null
// entries in team.players threw, a length-5 string plan.ids threw on .every,
// duplicate ids (same player five times) passed validation and corrupted the
// lineup, matchupRotation threw on null team/plan, and NaN targetMinutes
// stayed NaN through Math.max/min. seasonReport.js: string/NaN standings
// w/l and missing stats fields made rank/ppg sorts NaN-unstable, and
// objectiveText/objectivesLine threw on null entries. seasonRecord.js:
// myTeamResult wrote string/Infinity games/w/l verbatim into history, and
// duplicate startingFiveSnapshot ids could fill five slots. Corrupt inputs
// now degrade to the existing refusal/null/0/empty behavior (duplicates
// deduped keeping first occurrence, never inventing a replacement player,
// score or result); valid inputs are byte-identical.
import test from "node:test";
import assert from "node:assert/strict";
import { realCards } from "./helpers/realGame.js";
import { applyCounterPlan, matchupRotation } from "../js/myteam/applyPlan.js";
import { seasonRank, myPlayerLines, objectiveText, objectivesLine } from "../js/myteam/seasonReport.js";
import { myTeamResult, startingFiveSnapshot } from "../js/myteam/seasonRecord.js";

const mkPlayer = (id, min = 20) => ({ id, name: id, pos: "SF", targetMinutes: min, injuredGames: 0 });
const teamOf = (ids) => ({ players: ids.map((id) => mkPlayer(id)), starterIds: ids.slice(0, 5), coach: { specialTactics: ["balanced"] } });
const IDS = ["a", "b", "c", "d", "e", "f", "g"];

const doneSeason = (over = {}) => ({
  userTeamId: "LAS", phase: "done", playoffs: { championId: "LAS" },
  standings: { LAS: { w: 15, l: 5 }, GSW: { w: 10, l: 10 } },
  playerSeason: {}, teams: {},
  myTeam: { seasonId: "s1", rules: { variant: "quick", seasonLength: 20 }, start: { starterIds: [] } },
  ...over,
});

test("anchor: valid plan/report/record inputs behave exactly as before", () => {
  const t = teamOf(IDS);
  assert.equal(applyCounterPlan(t, { id: "p", ids: ["f", "b", "c", "d", "e"], tacticId: "lockdown" }, "GSW"), true);
  assert.deepEqual(t.matchupPlan.rotation.starterIds, ["f", "b", "c", "d", "e"]);
  assert.deepEqual(seasonRank(doneSeason()), { rank: 1, teams: 2 });
  assert.equal(objectiveText({ id: "title", status: "done" }, "en"), "Win the title");
  assert.equal(objectivesLine([{ id: "title", status: "done" }], "en"), "✓ Win the title");
  const r = myTeamResult(doneSeason());
  assert.deepEqual([r.games, r.w, r.l, r.champion, r.finish, r.rank], [20, 15, 5, true, "champion", 1]);
});

test("applyCounterPlan tolerates null player entries; string/duplicate ids are refused", () => {
  const t = teamOf(IDS);
  t.players = [null, ...t.players, undefined];
  assert.equal(applyCounterPlan(t, { ids: ["f", "b", "c", "d", "e"] }, "GSW"), true);
  assert.ok(t.matchupPlan.rotation.players.every((p) => p && IDS.includes(p.id)));
  const t2 = teamOf(IDS);
  assert.equal(applyCounterPlan(t2, { ids: "abcde" }, "GSW"), false, "length-5 string is not a five");
  assert.equal(applyCounterPlan(t2, { ids: ["a", "a", "a", "a", "a"] }, "GSW"), false, "same player five times");
  assert.equal(applyCounterPlan(t2, { ids: ["a", "b", "c", "d", "d"] }, "GSW"), false, "four distinct");
  assert.equal(t2.matchupPlan, undefined, "refused plans write nothing");
});

test("matchupRotation tolerates null team/plan and NaN targetMinutes", () => {
  const t = teamOf(IDS);
  assert.equal(matchupRotation(null, { ids: IDS.slice(0, 5) }), null);
  assert.equal(matchupRotation(t, null), null);
  assert.equal(matchupRotation(t, { ids: "abcde" }), null);
  t.players.forEach((p) => (p.targetMinutes = NaN));
  const rot = matchupRotation(t, { ids: ["f", "b", "c", "d", "e"], tacticId: "lockdown" });
  assert.equal(rot.players.find((p) => p.id === "f").targetMinutes, 28, "plan starter NaN falls back to the starter floor");
  assert.equal(rot.players.find((p) => p.id === "a").targetMinutes, 24, "benched starter NaN falls back to the benched cap");
  assert.ok(rot.players.every((p) => Number.isFinite(p.targetMinutes) || p.id === "g"));
});

test("seasonRank treats string/NaN standings as 0, sort stays deterministic", () => {
  const st = { userTeamId: "LAS", standings: { LAS: { w: "12", l: NaN }, GSW: { w: 5, l: 0 }, MIA: { w: 0, l: 0 } } };
  assert.deepEqual(seasonRank(st), { rank: 2, teams: 3 });
  const st2 = { userTeamId: "LAS", standings: { LAS: { w: Infinity, l: -3 }, GSW: { w: 5, l: 0 } } };
  assert.deepEqual(seasonRank(st2), { rank: 2, teams: 2 }, "Infinity/negative counts fall back to 0, never fabricate wins");
});

test("myPlayerLines: missing/corrupt stats fields read as 0, never NaN", () => {
  const st = {
    userTeamId: "LAS",
    playerSeason: {
      p1: { playerId: "p1", name: "NoStats", pos: "SF", teamId: "LAS", stats: { gp: 10 } },
      p2: { playerId: "p2", name: "Scorer", pos: "SG", teamId: "LAS", stats: { gp: 10, min: 300, pts: 200, reb: 50, ast: 40 } },
      p3: { playerId: "p3", name: "StringGp", pos: "PG", teamId: "LAS", stats: { gp: "10", pts: 999 } },
    },
  };
  const lines = myPlayerLines(st);
  assert.deepEqual(lines.map((p) => p.id), ["p2", "p1"], "real scorer first, corrupt gp excluded, no fabricated sample");
  assert.deepEqual([lines[1].mpg, lines[1].ppg, lines[1].rpg, lines[1].apg], [0, 0, 0, 0]);
  assert.ok(lines.every((p) => [p.mpg, p.ppg, p.rpg, p.apg].every(Number.isFinite)));
});

test("objectiveText/objectivesLine tolerate null entries and non-array lists", () => {
  assert.equal(objectiveText(null), "");
  assert.equal(objectiveText(undefined, "en"), "");
  assert.equal(objectivesLine([null, { id: "title", status: "done" }, undefined], "en"), "✓ Win the title");
  assert.equal(objectivesLine("nope"), "");
  assert.equal(objectivesLine(null), "");
});

test("myTeamResult cleans corrupt games/w/l instead of writing them into history", () => {
  const st = doneSeason({
    standings: { LAS: { w: "15", l: Infinity }, GSW: { w: 10, l: 10 } },
    myTeam: { seasonId: "s2", rules: { variant: "quick", seasonLength: Infinity }, start: { starterIds: [] } },
  });
  const r = myTeamResult(st);
  assert.deepEqual([r.games, r.w, r.l], [0, 0, 0]);
  const st2 = doneSeason({ standings: { LAS: { w: 15.9, l: -2 } } });
  assert.deepEqual([myTeamResult(st2).w, myTeamResult(st2).l], [15, 0], "fractional floors, negative falls back to 0");
});

test("startingFiveSnapshot: duplicate ids cannot fill five slots", () => {
  const pick = (b, y) => realCards(b).find((c) => c.season === y) || realCards(b).at(-1);
  const cards = [pick("doncilu01", 2024), pick("hardati02", 2019), pick("jamesle01", 2013), pick("duranke01", 2014), pick("antetgi01", 2021), pick("curryst01", 2016)];
  const ids = cards.map((c) => c.id);
  const st = (starterIds) => ({ userTeamId: "LAS", teams: { LAS: { players: cards, starterIds } }, myTeam: { start: { starterIds: [] } } });
  assert.equal(startingFiveSnapshot(st([ids[0], ids[0], ids[1], ids[2], ids[3]])), null, "four distinct is not a five");
  const snap = startingFiveSnapshot(st([ids[0], ids[0], ids[1], ids[2], ids[3], ids[4]]));
  assert.deepEqual(snap.map((e) => e.id), ids.slice(0, 5), "deduped keeping first occurrence");
  assert.deepEqual(startingFiveSnapshot(st(ids.slice(0, 5))).map((e) => e.id), ids.slice(0, 5), "valid five unchanged");
});
