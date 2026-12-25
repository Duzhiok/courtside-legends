// B355: B334 findings 1+4 were already closed by B335; these pin the
// residual same-pattern corrupt-input leaks in seasonReport.js (objective
// target printing, fractional rsGames, negative mvp ppg) plus anchors that
// the B335 proto-key fixes still hold. Valid inputs byte-identical.
import test from "node:test";
import assert from "node:assert/strict";
import { createMemoryStorage } from "./helpers/memoryStorage.js";

globalThis.localStorage = createMemoryStorage();
const { seasonObjectives, objectiveText, objectivesLine, seasonReport } = await import("../js/myteam/seasonReport.js");
const { tradeoffs } = await import("../js/myteam/lineupRecommendations.js");

const st = (over = {}) => ({
  userTeamId: "LAS", phase: "done", standings: { LAS: { w: 0, l: 0 } }, playerSeason: {},
  myTeam: { rules: { seasonLength: 20 } }, ...over,
});

test("anchor: B335 proto-key fixes still hold (findings 1+4)", () => {
  for (const id of ["constructor", "__proto__", "toString"]) assert.equal(objectiveText({ id }), id);
  assert.equal(objectivesLine([{ id: "title", status: "constructor" }], "en"), "· Win the title");
  assert.equal(seasonObjectives(st({ rsGames: Infinity }))[0].target, 12);
  const t = tradeoffs({ playerRoleFits: {}, intrinsicStrengths: {} }, { intrinsicStrengths: {} },
    [{ id: "constructor", name: "X", ovr: 95 }], []);
  assert.equal(t.benchedStars[0].role, null);
  assert.equal(objectiveText({ id: "wins60", target: 12 }, "en"), "Win 12+ games");
});

test("wins60 corrupt target never prints undefined/Infinity/negative/string", () => {
  for (const target of [undefined, null, NaN, Infinity, -3, 0, "12", {}]) {
    assert.equal(objectiveText({ id: "wins60", target }, "en"), "wins60", String(target));
    assert.equal(objectiveText({ id: "wins60", target }), "wins60", String(target));
  }
});

test("fractional rsGames floors to whole games; sub-1 falls back", () => {
  assert.equal(seasonObjectives(st({ rsGames: 20.9 }))[0].target, 12);
  assert.equal(seasonObjectives(st({ rsGames: 0.5 }))[0].target, 12);
  assert.equal(seasonObjectives(st({ rsGames: 82 }))[0].target, 50);
});

test("mvp negative ppg reads 0, valid ppg untouched", () => {
  assert.equal(seasonReport(st({ awards: { mvp: { name: "A", ppg: -5, teamId: "GSW" } } })).mvp.ppg, 0);
  assert.equal(seasonReport(st({ awards: { mvp: { name: "A", ppg: 27.4, teamId: "GSW" } } })).mvp.ppg, 27.4);
});
