import test from "node:test";
import assert from "node:assert/strict";
import {
  ageRow, attributeCeiling, awardGrowth, gameXp, practiceXp, trainedAttributes,
} from "../js/career/playerGrowth.js";
import {
  CAREER_CAPABILITIES, CAREER_ROLES, identityOf, permissionsFor, setIdentity,
} from "../js/career/careerIdentity.js";
import { makeRandomCareerTeam, makeYearChallengeTeam } from "../js/career/careerTeams.js";

// B351: corrupt growth/identity/team inputs must not crash, pollute state, or
// fabricate XP, levels, ratings, roles or gold. Valid input is unchanged.

const YEAR = 2030;
const card = (over = {}) => ({
  id: "p1", bref: "p1", name: "p1", season: YEAR, age: 22,
  three: 60, mid: 60, scoring: 60, pass: 60, iq: 60, speed: 60,
  defense: 60, steal: 60, block: 60, stamina: 60, strength: 60, ...over,
});
const line = (over = {}) => ({ id: "p1", name: "p1", min: 30, score: 10, ...over });

test("anchor: valid growth/identity/team inputs behave as before", () => {
  assert.equal(gameXp({ min: 30, score: 10 }, 22), 45);
  assert.ok(practiceXp({ practice: true }, 22) > 0);
  assert.deepEqual(trainedAttributes({ focus: "defense" }), ["defense", "steal", "block"]);
  assert.equal(attributeCeiling(card(), "three", 60, [{ season: YEAR, three: 70 }]), 71);
  const out = awardGrowth({ year: YEAR, players: [card()], lines: [line()] });
  assert.equal(out.entries.length, 1);
  assert.equal(out.growth.p1.xp, 45);
  assert.equal(identityOf({}), "GM_COACH");
  assert.equal(identityOf({ reborn: { role: "player" } }), "PLAYER");
  assert.equal(setIdentity({ leagueCareer: {} }, "GM").leagueCareer.role, "GM");
  assert.ok(permissionsFor("GM_COACH").has("trade"));
  assert.equal(makeRandomCareerTeam({ used: new Set(), isYou: true, power: 1, index: 0 }).gold, 600);
  assert.equal(makeRandomCareerTeam({ used: new Set(), index: 0 }).name, "星火联队");
});

test("corrupt age/minutes/score/practice no longer crash or fabricate XP", () => {
  assert.equal(ageRow(NaN).levels, 0); // veteran row, not undefined
  assert.equal(ageRow(-5).levels, 0);
  assert.equal(ageRow("20").levels, 0);
  assert.equal(gameXp({ min: 30, score: 10 }, NaN), Math.round(30 * 1.1 * 0.45));
  assert.equal(gameXp({ min: Infinity, score: 10 }, 22), 0);
  assert.equal(gameXp({ min: "30", score: 10 }, 22), 0);
  assert.equal(gameXp({ min: 30, score: "10" }, 27), 18); // perf base only
  assert.equal(gameXp({ min: 30, score: Infinity }, 27), 18);
  assert.equal(practiceXp({ practice: "false" }, 22), 0);
  assert.equal(practiceXp({ practice: true }, NaN), Math.round(60 * 0.45));
});

test("trainedAttributes ignores prototype focus and corrupt attribute names", () => {
  assert.deepEqual(trainedAttributes({ focus: "constructor" }), ["scoring", "pass", "defense"]);
  assert.deepEqual(trainedAttributes({ focus: "__proto__" }), ["scoring", "pass", "defense"]);
  assert.deepEqual(trainedAttributes({ attributes: ["__proto__", "three", 42, ""] }), ["three"]);
  assert.deepEqual(
    trainedAttributes({ attributes: ["__proto__"], focus: "defense" }),
    ["defense", "steal", "block"],
  );
});

test("attributeCeiling tolerates corrupt ladder/base/own ceiling without fabricating 99", () => {
  assert.equal(attributeCeiling(card(), "three", 60, {}), 99); // no ladder: existing 99 wall
  assert.equal(attributeCeiling(card(), "three", 60, [null, { season: YEAR, three: 70 }]), 71);
  assert.equal(
    attributeCeiling(card({ ceilings: { three: Infinity } }), "three", 60, [{ season: YEAR, three: 70 }]),
    71,
  );
  assert.equal(
    attributeCeiling(card({ ceilings: { three: "80" } }), "three", 60, [{ season: YEAR, three: 70 }]),
    71,
  );
  assert.ok(attributeCeiling(card(), "three", NaN, [{ season: YEAR, three: 70 }]) < 0);
});

test("awardGrowth tolerates corrupt containers and null rows", () => {
  assert.deepEqual(awardGrowth(null), { growth: {}, changes: {}, entries: [] });
  assert.deepEqual(awardGrowth({ year: YEAR, players: [card()], lines: {} }).entries, []);
  assert.deepEqual(awardGrowth({ year: YEAR, players: "x", lines: [line()] }).entries, []);
  const out = awardGrowth({
    year: YEAR, growth: "x", plans: null,
    players: [null, card()], lines: [null, line()],
  });
  assert.equal(out.entries.length, 1);
  assert.equal(out.growth.p1.xp, 45);
});

test("awardGrowth sanitizes corrupt banked xp/levels instead of fabricating levels", () => {
  for (const bad of [
    { year: YEAR, xp: NaN, levels: 0, deltas: {} },
    { year: YEAR, xp: "50", levels: 0, deltas: {} },
    { year: YEAR, xp: 10000, levels: -5, deltas: {} },
    { year: YEAR, xp: 10000, levels: "0", deltas: {} },
  ]) {
    const out = awardGrowth({ year: YEAR, growth: { p1: bad }, players: [card()], lines: [line()] });
    assert.equal(out.growth.p1.xp, 45);
    assert.equal(out.growth.p1.levels, 0);
    assert.deepEqual(out.changes, {});
  }
  const dup = awardGrowth({ year: YEAR, players: [card()], lines: [line(), line()] });
  assert.equal(dup.entries.length, 1); // same player twice in one report counts once
  assert.equal(dup.growth.p1.xp, 45);
});

test("awardGrowth __proto__ bref/id neither pollutes Object.prototype nor loses the entry", () => {
  const out = awardGrowth({
    year: YEAR,
    players: [card({ id: "x", bref: "__proto__" })],
    lines: [line({ id: "x" })],
  });
  assert.equal(Object.prototype.xp, undefined);
  assert.ok(Object.hasOwn(out.growth, "__proto__"));
  assert.equal(out.growth.__proto__.xp, 45);
  const leveled = awardGrowth({
    year: YEAR,
    growth: { p1: { year: YEAR, xp: 10000, levels: 0, deltas: {} } },
    players: [card({ id: "__proto__" })],
    lines: [line({ id: "__proto__" })],
  });
  assert.ok(Object.hasOwn(leveled.changes, "__proto__"));
  assert.equal(Object.prototype.scoring, undefined);
});

test("awardGrowth does not level a corrupt (string) attribute value", () => {
  const corrupt = card({ scoring: "80", pass: "80", defense: "80" });
  const out = awardGrowth({
    year: YEAR,
    growth: { p1: { year: YEAR, xp: 10000, levels: 0, deltas: {} } },
    players: [corrupt], lines: [line()],
  });
  assert.deepEqual(out.changes, {});
  assert.equal(out.entries[0].leveled.length, 0);
});

test("careerIdentity: role tables frozen, corrupt reborn/root do not fabricate a role", () => {
  assert.ok(Object.isFrozen(CAREER_ROLES));
  assert.ok(Object.isFrozen(CAREER_CAPABILITIES));
  assert.equal(identityOf({ reborn: "false" }), "GM_COACH");
  assert.deepEqual(setIdentity("abc", "GM"), { identity: { initialRole: "GM", currentRole: "GM" } });
  const stamped = setIdentity({ leagueCareer: [1, 2] }, "GM");
  assert.deepEqual(stamped.leagueCareer, [1, 2]); // array shape not converted
});

test("careerTeams: corrupt power/index/isYou/used do not fabricate gold or names", () => {
  assert.equal(makeRandomCareerTeam({ used: new Set(), index: -1 }).name, "星火联队");
  assert.equal(makeRandomCareerTeam({ used: new Set(), index: NaN }).name, "星火联队");
  assert.equal(makeRandomCareerTeam({ used: new Set(), name: 123, index: 0 }).name, "星火联队");
  for (const power of [NaN, Infinity, -3, "2"]) {
    const team = makeRandomCareerTeam({ used: new Set(), power });
    assert.ok(Number.isFinite(team.gold) && team.gold >= 240 && team.gold < 400, `power=${power} gold=${team.gold}`);
  }
  const notYou = makeRandomCareerTeam({ used: new Set(), isYou: "false" });
  assert.notEqual(notYou.gold, 600);
  assert.notEqual(notYou.name, "你的联队");
  assert.equal(makeRandomCareerTeam({ index: 0 }).name, "星火联队"); // used omitted: no crash
  assert.equal(
    makeYearChallengeTeam({ teamId: "x", name: "X", year: 1996 }, new Set(), 0, NaN).gold,
    200,
  );
});
