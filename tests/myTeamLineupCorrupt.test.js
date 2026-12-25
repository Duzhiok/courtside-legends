// B308: B307 recorded findings 1-3 (trivial subset). lineup.js trusted
// corrupt shapes: playerIds as a string/number/object threw in
// ownedCards, toggleRoster/toggleStarter threw on a null draft or null
// rules, and a string coachIds made includes() degrade to a substring
// match (coach "coach_x" counted as owned inside "coach_xyz").
// courtSlots.js: a pos of "__proto__"/"constructor" satisfied
// `pos in placed`, so the card was written onto placed's prototype /
// constructor field instead of a slot; non-function posOf/strength
// threw, and a NaN strength made the claim order arbitrary.
// rolePermutations.js: a null pool threw, and the cache key join("|")
// collided ["a|b"] with ["a","b"], returning the wrong pick list.
// Corrupt inputs now degrade to empty/default; valid inputs are
// byte-identical.
import test from "node:test";
import assert from "node:assert/strict";
import { createMemoryStorage } from "./helpers/memoryStorage.js";

globalThis.localStorage = createMemoryStorage();

const { installRealCards, realCards } = await import("./helpers/realGame.js");
const { overall } = await import("../js/data/players.js");
const { ownedCards, toggleRoster, toggleStarter, validateMyTeamLineup } = await import("../js/myteam/lineup.js");
const { assignCourtSlots } = await import("../js/myteam/courtSlots.js");
const { permutations, permutationList } = await import("../js/myteam/rolePermutations.js");

const STARS = ["curryst01", "jordami01", "jamesle01", "duncati01", "onealsh01", "bryanko01", "johnsma02", "birdla01"];
installRealCards(...STARS);
const peak = (bref) => realCards(bref).sort((a, b) => overall(b) - overall(a))[0];
const ids = STARS.map((b) => peak(b).id);
const acct = (extra = {}) => ({ id: "acc-t", playerIds: ids, cardMods: {}, gold: 5, ...extra });

test("anchor: valid lineup/court/permutation inputs behave exactly as before", () => {
  const a = acct({ coachId: "coach_a", coachIds: ["coach_a"] });
  assert.equal(ownedCards(a).length, STARS.length);
  const d = toggleRoster(a, { rosterIds: [], starterIds: [] }, ids[0]).draft;
  assert.deepEqual(d, { rosterIds: [ids[0]], starterIds: [] });
  assert.deepEqual(toggleStarter(d, ids[0]).draft, { rosterIds: [ids[0]], starterIds: [ids[0]] });
  const v = validateMyTeamLineup(a, { rosterIds: ids, starterIds: ids.slice(0, 5) });
  assert.ok(!v.issues.some((i) => i.code === "coach_not_owned"), "owned coach passes");
  const five = ["PG", "SG", "SF", "PF", "C"].map((pos) => ({ pos }));
  const placed = assignCourtSlots(five, (c) => c.pos);
  for (const c of five) assert.equal(placed[c.pos], c);
  assert.deepEqual(permutationList(["a", "b", "c"], 2), [...permutations(["a", "b", "c"], 2)]);
});

test("non-array playerIds degrades to no owned cards instead of throwing", () => {
  for (const playerIds of ["curryst01", 42, {}, true]) {
    assert.deepEqual(ownedCards(acct({ playerIds })), [], `playerIds=${String(playerIds)}`);
    assert.doesNotThrow(() => validateMyTeamLineup(acct({ playerIds }), { rosterIds: [], starterIds: [] }));
  }
});

test("toggleRoster/toggleStarter survive a null draft or null rules", () => {
  const a = acct();
  assert.deepEqual(toggleRoster(a, null, ids[0]).draft, { rosterIds: [ids[0]], starterIds: [] });
  assert.deepEqual(toggleRoster(a, undefined, ids[0], null).draft, { rosterIds: [ids[0]], starterIds: [] });
  const d = { rosterIds: ids.slice(0, 5), starterIds: [] };
  assert.deepEqual(toggleRoster(a, d, ids[5], null).draft.rosterIds, [...ids.slice(0, 5), ids[5]],
    "null rules fall back to the default roster cap");
  assert.equal(toggleStarter(null, ids[0]).blocked, "not_on_roster");
  assert.deepEqual(toggleStarter(d, ids[0], null).draft.starterIds, [ids[0]],
    "null rules fall back to the default starter cap");
});

test("a string coachIds is not a substring ownership check", () => {
  const a = acct({ coachId: "coach_x", coachIds: "coach_xyz" });
  const v = validateMyTeamLineup(a, { rosterIds: ids, starterIds: ids.slice(0, 5) });
  assert.ok(v.issues.some((i) => i.code === "coach_not_owned"),
    "coach_x inside the string coach_xyz is not ownership");
  const b = acct({ coachId: "coach_x", coachIds: 42 });
  assert.ok(validateMyTeamLineup(b, { rosterIds: ids, starterIds: ids.slice(0, 5) })
    .issues.some((i) => i.code === "coach_not_owned"));
});

test("pos __proto__/constructor cannot pollute placed or swallow the card", () => {
  for (const pos of ["__proto__", "constructor", "toString"]) {
    const card = { pos, id: `c-${pos}` };
    const placed = assignCourtSlots([card], (c) => c.pos);
    assert.equal(Object.getPrototypeOf(placed), Object.prototype, `pos=${pos} leaves the prototype alone`);
    assert.deepEqual(Object.keys(placed).sort(), ["C", "PF", "PG", "SF", "SG"], `pos=${pos} adds no fields`);
    assert.ok(Object.values(placed).includes(card), `pos=${pos} card still lands in a real slot`);
  }
});

test("non-function posOf/strength and NaN strength degrade deterministically", () => {
  const five = ["PG", "SG", "SF", "PF", "C"].map((pos) => ({ pos }));
  const placed = assignCourtSlots(five, null, "strong");
  assert.deepEqual(Object.values(placed).filter(Boolean).length, 5, "all five placed without posOf/strength");
  const weak = { pos: "PG", id: "weak" };
  const nanStrong = { pos: "PG", id: "nan" };
  const p2 = assignCourtSlots([nanStrong, weak, { pos: "SG" }], (c) => c.pos, (c) => (c.id === "weak" ? 10 : NaN));
  assert.equal(p2.PG, weak, "NaN strength counts as 0, so the real strength keeps the spot");
  assert.equal(p2.SF, nanStrong, "the NaN-strength card takes the nearest free spot (SG already claimed)");
});

test("null pool yields no picks instead of throwing", () => {
  assert.deepEqual([...permutations(null, 2)], []);
  assert.deepEqual(permutationList(null, 2), []);
  assert.deepEqual(permutationList(undefined, 1), []);
});

test("permutation cache key cannot collide across different pools", () => {
  assert.deepEqual(permutationList(["x|y"], 1), [["x|y"]]);
  assert.deepEqual(permutationList(["x", "y"], 1), [["x"], ["y"]],
    "[x, y] must not return the cached [x|y] list");
  assert.deepEqual(permutationList(["x", "y"], 1), [["x"], ["y"]], "and stays correct on repeat");
});
