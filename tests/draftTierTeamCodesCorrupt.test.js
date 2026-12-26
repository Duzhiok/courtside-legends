// B416: corrupt-input guards for draftRandom + leagueTier + teamCodes. Corrupt input falls back to each
// module's existing default/empty shape; nothing fabricates a hash stream, a roll, a pool, or a team code.
import test from "node:test";
import assert from "node:assert/strict";
import { hash32, randomInt, seededRandom } from "../js/engine/draftRandom.js";
import { LEAGUE_TIERS, normalizeTier, tierPool } from "../js/engine/leagueTier.js";
import { FRANCHISE_CODES, REBORN_TEAM_IDS, rosterCode, stableTeamId } from "../js/reborn/teamCodes.js";

const boom = () => { throw new Error("boom"); };

test("anchor: valid hashes, rolls, tiers and team codes are unchanged", () => {
  assert.equal(hash32("seed|2026"), hash32("seed|2026"));
  assert.notEqual(hash32("seed|2026"), hash32("seed|2027"));
  const a = seededRandom("b416-anchor");
  const b = seededRandom("b416-anchor");
  assert.deepEqual([a(), a(), a()], [b(), b(), b()]);
  assert.equal(randomInt(() => 0, 48, 78), 48);
  assert.equal(randomInt(() => 0.999999, 48, 78), 78);
  assert.equal(normalizeTier("legends"), "legends");
  assert.equal(tierPool("development"), 640);
  assert.equal(tierPool("professional", 123.9), 123);
  assert.equal(rosterCode("WSB", 1998), "WAS");
  assert.equal(rosterCode("CHH", 2006), "NOK");
  assert.equal(rosterCode("BOS", 2010), "BOS");
  assert.equal(stableTeamId("MEM", 2002), "VAN");
  assert.equal(stableTeamId("NBA", 2002), "NBA");
});

test("hash32: coerced/throwing seeds never impersonate a real seed", () => {
  for (const junk of [null, undefined, true, {}, [], ["seed"], Symbol("seed"), 10n, NaN, Infinity,
    { toString: () => "seed" }, { [Symbol.toPrimitive]: () => "seed" }, { toString: boom }]) {
    assert.equal(hash32(junk), hash32(""), String(typeof junk));
  }
  assert.notEqual(hash32("seed"), hash32(""));
  assert.equal(seededRandom({ toString: boom })(), seededRandom("")());
});

test("randomInt: corrupt rng/bounds never fabricate an out-of-range roll", () => {
  for (const rng of [null, undefined, "rng", 0.5, boom, () => NaN, () => Infinity, () => "0.5", () => null, () => -1]) {
    assert.equal(randomInt(rng, 48, 78), 48);
  }
  assert.equal(randomInt(() => 1, 48, 78), 78, "a roll of exactly 1 stays inside the range");
  assert.equal(randomInt(() => 99, 48, 78), 78);
  for (const [lo, hi] of [["48", 78], [48, "78"], [null, 78], [48, null], [NaN, 78], [48, Infinity], [78, 48]]) {
    const v = randomInt(() => 0.5, lo, hi);
    assert.equal(typeof v, "number");
    assert.ok(Number.isFinite(v));
  }
  assert.equal(randomInt(() => 0.5, "48", 78), 0);
  assert.equal(randomInt(() => 0.5, 78, 48), 78);
});

test("leagueTier: sub-one override never fabricates an empty pool; tier table is frozen deep", () => {
  assert.equal(tierPool("legends", 0.5), 80);
  assert.equal(tierPool("development", 0.99), 640);
  assert.equal(tierPool("legends", 1), 1);
  assert.equal(tierPool("constructor"), 80);
  assert.equal(tierPool("__proto__", "640"), 80);
  for (const tier of Object.values(LEAGUE_TIERS)) assert.ok(Object.isFrozen(tier));
  assert.throws(() => { LEAGUE_TIERS.legends.pool = 1; }, TypeError);
  assert.equal(tierPool("legends"), 80);
});

test("rosterCode: prototype/coerced ids and seasons never fabricate a code", () => {
  for (const id of ["constructor", "__proto__", "toString", "hasOwnProperty"]) {
    assert.equal(rosterCode(id, 2010), id, "unknown id is its own code, never a throw");
  }
  for (const id of [null, undefined, 42, ["WSB"], { toString: () => "WSB" }, Symbol("WSB")]) {
    assert.equal(rosterCode(id, 2010), "");
  }
  for (const season of ["2010", [2010], { valueOf: () => 2010 }, null, undefined, NaN, Infinity, Symbol(), 2010n]) {
    assert.equal(rosterCode("WSB", season), "WSB", "corrupt season: no lineage step applies");
  }
  assert.equal(rosterCode("NOPE", 2010), "NOPE");
});

test("stableTeamId: corrupt code/season never fabricates a stable id", () => {
  for (const code of [null, undefined, 42, ["WAS"], { toString: () => "WAS" }, Symbol("WAS")]) {
    assert.equal(stableTeamId(code, 2010), "");
  }
  for (const season of ["2010", [2010], { valueOf: () => 2010 }, null, Symbol()]) {
    assert.equal(stableTeamId("WAS", season), "WAS", "corrupt season: code comes back unchanged");
  }
  assert.equal(stableTeamId("constructor", 2010), "constructor");
});

test("teamCodes tables are frozen deep", () => {
  assert.ok(Object.isFrozen(REBORN_TEAM_IDS));
  assert.throws(() => REBORN_TEAM_IDS.push("XXX"), TypeError);
  for (const steps of Object.values(FRANCHISE_CODES)) {
    assert.ok(Object.isFrozen(steps));
    for (const step of steps) assert.ok(Object.isFrozen(step));
  }
  assert.throws(() => { FRANCHISE_CODES.WSB[0][1] = "XXX"; }, TypeError);
  assert.equal(rosterCode("WSB", 2010), "WAS");
});
