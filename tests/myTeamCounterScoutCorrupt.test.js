// B310: B307 recorded findings 6-7 (trivial subset). counterStrategy.js:
// counterStrategies() with no argument threw on destructuring, malformed
// opponent.threats/profile threw inside effectOf/rotationAdvice, an empty
// selectable-systems set left best null and threw, and non-array
// currentIds threw. opponentScouting.js: non-array players/starterIds
// threw, and duplicate saved starterIds put the same player twice in the
// assumed starting five. Corrupt inputs now degrade to null/empty/the
// existing top-five fallback (duplicates deduped keeping first occurrence,
// never inventing a replacement player or a counter recommendation);
// valid inputs are byte-identical.
import test from "node:test";
import assert from "node:assert/strict";
import { realCards } from "./helpers/realGame.js";
import { COACHES } from "../js/data/coaches.js";
import { counterStrategies, PLAN_IDS } from "../js/myteam/counterStrategy.js";
import { assumedStarters, scoutOpponent } from "../js/myteam/opponentScouting.js";

const pick = (b, y) => realCards(b).find((c) => c.season === y) || realCards(b).at(-1);
const ROSTER = [
  pick("doncilu01", 2024), pick("hardati02", 2019), pick("dragigo01", 2013), pick("millspa01", 2013),
  pick("mutomdi01", 1998), pick("curryst01", 2016), pick("jordami01", 1996), pick("jamesle01", 2013),
];
const OPP_TEAM = {
  name: "OPP",
  players: [
    pick("onealsh01", 2000), pick("bryanko01", 2000), pick("harpero01", 2000), pick("foxra01", 2000),
    pick("shawbr01", 2000), pick("fishede01", 2000), pick("horryro01", 2000), pick("greenhor01", 2000),
  ],
};
const coach = COACHES.find((c) => c.id === "kerr-2016-gsw");
const scout = scoutOpponent(OPP_TEAM);
const distinct = (ids) => new Set(ids).size === ids.length;

test("anchor: valid scouting/counter inputs behave exactly as before", () => {
  assert.equal(scout.starters.length, 5);
  assert.ok(distinct(scout.starters));
  assert.equal(scout.threats[0].name, "Shaquille O'Neal");
  const saved = ROSTER.slice(0, 5).map((p) => p.id);
  assert.deepEqual(assumedStarters(ROSTER, saved).map((p) => p.id), saved);
  const r = counterStrategies({ coach, roster: ROSTER, opponent: scout, currentIds: saved, currentTacticId: "balanced" });
  assert.deepEqual(r.plans.map((p) => p.id), PLAN_IDS);
  assert.ok(PLAN_IDS.includes(r.recommended));
  for (const plan of r.plans) assert.ok(distinct(plan.ids));
});

test("counterStrategies tolerates no argument / null / non-object input", () => {
  assert.equal(counterStrategies(), null);
  assert.equal(counterStrategies(null), null);
  assert.equal(counterStrategies("nope"), null);
  assert.equal(counterStrategies(42), null);
});

test("malformed opponent degrades to no recommendation, never a fabricated one", () => {
  const base = { coach, roster: ROSTER };
  assert.equal(counterStrategies({ ...base, opponent: { threats: "x", profile: scout.profile } }), null);
  assert.equal(counterStrategies({ ...base, opponent: { threats: scout.threats, profile: null } }), null);
  assert.equal(counterStrategies({ ...base, opponent: { threats: scout.threats } }), null);
  assert.equal(counterStrategies({ ...base, opponent: { profile: scout.profile } }), null);
  assert.equal(counterStrategies({ ...base, opponent: { threats: scout.threats, profile: { ...scout.profile, perimeterThreat: NaN } } }), null);
  assert.equal(counterStrategies({ ...base, opponent: { threats: scout.threats, profile: { ...scout.profile, rimProtection: "high" } } }), null);
  assert.equal(counterStrategies({ ...base, opponent: "OPP" }), null);
});

test("null threat entries are skipped; the real threat still drives the plans", () => {
  const r = counterStrategies({ coach, roster: ROSTER, opponent: { threats: [null, ...scout.threats], profile: scout.profile } });
  assert.deepEqual(r.plans.map((p) => p.id), PLAN_IDS);
  assert.equal(r.plans[0].targetsStar.id, scout.threats[0].id);
});

test("non-array currentIds / roster degrade instead of throwing", () => {
  const empty = counterStrategies({ coach, roster: ROSTER, opponent: scout, currentIds: [] });
  for (const bad of ["abc", 42, {}, null]) {
    assert.deepEqual(counterStrategies({ coach, roster: ROSTER, opponent: scout, currentIds: bad }), empty);
  }
  assert.equal(counterStrategies({ coach, roster: "nope", opponent: scout }), null);
  assert.equal(counterStrategies({ coach, roster: 42, opponent: scout }), null);
});

test("scoutOpponent / assumedStarters tolerate non-array players and starterIds", () => {
  assert.equal(scoutOpponent({ name: "x", players: "abc" }), null);
  assert.equal(scoutOpponent({ name: "x", players: 42 }), null);
  assert.equal(scoutOpponent(null), null);
  assert.deepEqual(assumedStarters("abc", []), []);
  assert.deepEqual(assumedStarters(42, "abc"), []);
  const top = assumedStarters(ROSTER, []).map((p) => p.id);
  assert.deepEqual(assumedStarters(ROSTER, "abc").map((p) => p.id), top);
  assert.deepEqual(assumedStarters(ROSTER, 42).map((p) => p.id), top);
  assert.deepEqual(scoutOpponent({ ...OPP_TEAM, starterIds: "abc" }).starters, scout.starters);
});

test("duplicate saved starterIds never put the same player twice in the five", () => {
  const ids = ROSTER.slice(0, 5).map((p) => p.id);
  // Five entries but only four distinct players: dedupe leaves <5, so the
  // existing insufficient-saved-five fallback (healthy top five) applies.
  const dup = assumedStarters(ROSTER, [ids[0], ids[0], ids[1], ids[2], ids[3]]);
  assert.equal(dup.length, 5);
  assert.ok(distinct(dup.map((p) => p.id)));
  assert.deepEqual(dup.map((p) => p.id), assumedStarters(ROSTER, []).map((p) => p.id));
  // Duplicates plus a real fifth distinct player: first-seen order kept.
  const withFifth = assumedStarters(ROSTER, [ids[0], ids[0], ids[1], ids[2], ids[3], ids[4]]);
  assert.deepEqual(withFifth.map((p) => p.id), ids);
  const s = scoutOpponent({ ...OPP_TEAM, starterIds: [scout.starters[0], scout.starters[0], ...scout.starters.slice(1)] });
  assert.ok(distinct(s.starters));
  assert.equal(s.starters.length, 5);
});
