// B309: B307 recorded findings 4-5 (trivial subset). playerRoleFit.js:
// an unknown roleId threw in roleScore/roleName, assignRoles threw on
// null overrides / non-array starters, averageRoleFit threw on null or
// null entries, mismatchKind threw on a null natural. coachDrivenAnalysis
// .js: analyzeTeam() with no argument or an unknown tactic string made
// tactic undefined and threw, null bench/playerRoles threw.
// lineupRecommendations.js: same unknown-tactic throw, recommendLineups
// threw on no argument / non-array currentIds, and duplicate currentIds
// or roster entries put the same player twice in a five. Corrupt inputs
// now degrade to empty/default (unknown tactic = the existing balanced
// default, duplicates deduped keeping first occurrence, never inventing
// a replacement player); valid inputs are byte-identical.
import test from "node:test";
import assert from "node:assert/strict";
import { realCards } from "./helpers/realGame.js";
import { COACHES } from "../js/data/coaches.js";
import { assignRoles, averageRoleFit, mismatchKind, roleName, roleScore } from "../js/myteam/playerRoleFit.js";
import { analyzeTeam } from "../js/myteam/coachDrivenAnalysis.js";
import { recommendLineups } from "../js/myteam/lineupRecommendations.js";

const pick = (b, y) => realCards(b).find((c) => c.season === y) || realCards(b).at(-1);
const FIVE = [pick("doncilu01", 2024), pick("hardati02", 2019), pick("dragigo01", 2013), pick("millspa01", 2013), pick("mutomdi01", 1998)];
const ROSTER = [...FIVE, pick("curryst01", 2016), pick("jordami01", 1996), pick("jamesle01", 2013)];
const coach = COACHES.find((c) => c.id === "kerr-2016-gsw");
const distinct = (ids) => new Set(ids).size === ids.length;

test("anchor: valid role/analysis/recommendation inputs behave exactly as before", () => {
  assert.equal(roleName("creator", "en"), "Primary Creator");
  assert.ok(roleScore("creator", FIVE[0]) > 0);
  const a = assignRoles(FIVE, "pnr_spam");
  assert.equal(Object.keys(a).length, 5);
  assert.equal(averageRoleFit({ x: { score: 80 }, y: { score: 60 } }), 70);
  assert.equal(mismatchKind(FIVE[0], "creator", 90, { id: "creator", score: 90 }), null);
  assert.equal(analyzeTeam({ coach, tacticalSystem: "pnr_spam", starters: FIVE }).tactic, "pnr_spam");
  const rec = recommendLineups({ coach, tacticalSystem: "five_out", roster: ROSTER, currentIds: FIVE.map((p) => p.id) });
  assert.equal(rec.best.ids.length, 5);
  assert.ok(distinct(rec.best.ids));
  assert.deepEqual(rec.current.ids, FIVE.map((p) => p.id));
});

test("unknown roleId degrades instead of throwing (incl. prototype keys)", () => {
  assert.equal(roleScore("bogus-role", FIVE[0]), 0);
  assert.equal(roleScore("__proto__", FIVE[0]), 0);
  assert.equal(roleScore("constructor", FIVE[0]), 0);
  assert.equal(roleScore(null, FIVE[0]), 0);
  assert.equal(roleName("bogus-role"), "bogus-role");
  assert.equal(roleName("__proto__"), "__proto__");
  assert.equal(roleName(null), "");
});

test("assignRoles tolerates null overrides and non-array starters", () => {
  assert.deepEqual(assignRoles(FIVE, "balanced", null), assignRoles(FIVE, "balanced", {}));
  assert.deepEqual(assignRoles("nope", "balanced"), {});
  assert.deepEqual(assignRoles(42, "balanced", null), {});
  assert.deepEqual(assignRoles(null, "balanced"), {});
});

test("averageRoleFit tolerates null and null/NaN entries", () => {
  assert.equal(averageRoleFit(null), 0);
  assert.equal(averageRoleFit(undefined), 0);
  assert.equal(averageRoleFit({}), 0);
  assert.equal(averageRoleFit({ a: { score: 80 }, b: null }), 80);
  assert.equal(averageRoleFit({ a: { score: 80 }, b: { score: NaN } }), 80);
});

test("mismatchKind tolerates a missing natural role", () => {
  assert.equal(mismatchKind(FIVE[0], "creator", 50, null), null);
  assert.equal(mismatchKind(FIVE[0], "creator", 50, undefined), null);
  assert.equal(mismatchKind(FIVE[0], "creator", 50, {}), null);
  assert.equal(mismatchKind(FIVE[0], "creator", 50, { score: NaN }), null);
});

test("analyzeTeam tolerates no argument, unknown tactic, null bench/playerRoles", () => {
  const empty = analyzeTeam();
  assert.equal(empty.tactic, "balanced");
  assert.equal(empty.roleFitAverage, 0);
  assert.deepEqual(empty.playerRoleFits, {});
  const bogus = analyzeTeam({ coach, tacticalSystem: "bogus-system", starters: FIVE });
  const balanced = analyzeTeam({ coach, tacticalSystem: "balanced", starters: FIVE });
  assert.equal(bogus.tactic, "balanced");
  assert.deepEqual(bogus.playerRoleFits, balanced.playerRoleFits);
  const nulled = analyzeTeam({ coach, tacticalSystem: "five_out", starters: FIVE, bench: null, playerRoles: null });
  assert.deepEqual(nulled.playerRoleFits, analyzeTeam({ coach, tacticalSystem: "five_out", starters: FIVE }).playerRoleFits);
  assert.equal(analyzeTeam({ coach, tacticalSystem: "five_out", starters: "nope", bench: "nope" }).roleFitAverage, 0);
});

test("recommendLineups tolerates no argument, non-array currentIds, unknown tactic", () => {
  assert.equal(recommendLineups(), null);
  assert.equal(recommendLineups(null), null);
  const rec = recommendLineups({ coach, tacticalSystem: "bogus-system", roster: ROSTER, currentIds: "abc" });
  assert.equal(rec.tactic, "balanced");
  assert.equal(rec.current, null);
  assert.equal(rec.best.ids.length, 5);
  assert.ok(distinct(rec.best.ids));
  assert.equal(recommendLineups({ coach, tacticalSystem: "five_out", roster: "nope" }), null);
});

test("duplicate currentIds/roster entries never put a player twice in a five", () => {
  const ids = FIVE.map((p) => p.id);
  // Five entries but only four distinct players: no current five is invented.
  const short = recommendLineups({ coach, tacticalSystem: "five_out", roster: ROSTER, currentIds: [ids[0], ids[0], ids[1], ids[2], ids[3]] });
  assert.equal(short.current, null);
  assert.ok(distinct(short.best.ids));
  // A trailing duplicate dedupes back to the real current five, order kept.
  const trailed = recommendLineups({ coach, tacticalSystem: "five_out", roster: ROSTER, currentIds: [...ids, ids[0]] });
  assert.deepEqual(trailed.current.ids, ids);
  // Duplicated roster entries: every recommended five stays distinct.
  const dupRoster = recommendLineups({ coach, tacticalSystem: "five_out", roster: [...ROSTER, FIVE[0], FIVE[0]], currentIds: ids });
  assert.ok(distinct(dupRoster.best.ids));
  assert.ok(distinct(dupRoster.abilityOnly.ids));
  // Only four distinct players on the roster: no recommendation at all.
  assert.equal(recommendLineups({ coach, tacticalSystem: "five_out", roster: [FIVE[0], FIVE[0], FIVE[1], FIVE[2], FIVE[3]] }), null);
});

// B334: prototype keys leaked through playerRoleFit. Inside
// withRoleScoreMemo the per-player cache was a plain object, so
// roleScore("constructor") returned the inherited Object constructor
// instead of the unknown-role 0 it returns outside the memo. And
// assignRoles wrote results with plain assignment, so a corrupt card id
// of "__proto__" set the result's prototype and the player vanished
// from the assignment (downstream roleFits/conflicts then read
// inherited values for him).
test("memoised unknown prototype roleIds score 0, same as unmemoised", async () => {
  const { withRoleScoreMemo } = await import("../js/myteam/playerRoleFit.js");
  for (const roleId of ["__proto__", "constructor", "toString"]) {
    assert.equal(roleScore(roleId, FIVE[0]), 0, `${roleId} unmemoised`);
    assert.equal(withRoleScoreMemo(() => roleScore(roleId, FIVE[0])), 0, `${roleId} memoised`);
  }
  assert.ok(withRoleScoreMemo(() => roleScore("creator", FIVE[0])) > 0, "real roles still memoise");
});

test("assignRoles keeps prototype-key card ids as own entries", () => {
  const five = [
    { ...FIVE[0], id: "__proto__" }, { ...FIVE[1], id: "constructor" },
    FIVE[2], FIVE[3], FIVE[4],
  ];
  const out = assignRoles(five, "balanced", {});
  for (const id of ["__proto__", "constructor"]) {
    assert.ok(Object.hasOwn(out, id), `${id} is an own assignment entry`);
    assert.equal(typeof out[id].roleId, "string");
    assert.ok(Number.isFinite(out[id].score), `${id} has a real score`);
  }
  assert.equal(Object.getPrototypeOf(out), Object.prototype, "assignment prototype untouched");
  assert.equal(Object.keys(out).length, 5, "all five players assigned, none swallowed");
});
