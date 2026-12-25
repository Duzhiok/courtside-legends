import test from "node:test";
import assert from "node:assert/strict";
import { attributeCeiling, awardGrowth, trainedAttributes } from "../js/career/playerGrowth.js";
import { identityOf, setIdentity } from "../js/career/careerIdentity.js";
import { CHALLENGER_NAMES } from "../js/career/careerTeams.js";
import { FOCUS_ATTRIBUTES } from "../js/engine/developmentRules.js";
import { resolvedAge } from "../js/data/playerAge.js";

// B352: trivially-safe subset of the B351 unrepaired findings ④-⑥.
// Pure corrupt-input guards: valid input unchanged, corrupt input falls
// back to existing default/empty/refusal shapes, nothing fabricated.

const YEAR = 2030;
const card = (over = {}) => ({
  id: "p1", bref: "p1", name: "p1", season: YEAR, age: 22,
  three: 60, mid: 60, scoring: 60, pass: 60, iq: 60, speed: 60,
  defense: 60, steal: 60, block: 60, stamina: 60, strength: 60, ...over,
});
const line = (over = {}) => ({ id: "p1", name: "p1", min: 30, score: 10, ...over });

test("anchor: valid inputs behave as before", () => {
  assert.equal(identityOf({ reborn: { role: "player" }, leagueCareer: {} }), "GM_COACH");
  assert.equal(identityOf({ reborn: { role: "player" } }), "PLAYER");
  assert.equal(attributeCeiling(card(), "three", 60, [{ season: YEAR, three: 70 }]), 71);
  assert.equal(attributeCeiling(card(), "three", 60, []), 99);
  const out = awardGrowth({
    year: YEAR,
    growth: { p1: { year: YEAR, xp: 10, levels: 0, deltas: {} } },
    players: [card()], lines: [line()],
  });
  assert.equal(out.growth.p1.xp, 55);
  assert.deepEqual(trainedAttributes({ focus: "defense" }), ["defense", "steal", "block"]);
  assert.equal(resolvedAge({ age: 24 }), 24);
  assert.equal(resolvedAge({ age: "31" }), 31); // numeric-string age is pinned behaviour
  assert.equal(CHALLENGER_NAMES[0], "星火联队");
  assert.equal(CHALLENGER_NAMES.length, 31);
});

test("CHALLENGER_NAMES is frozen so the team-name pool cannot be polluted", () => {
  assert.ok(Object.isFrozen(CHALLENGER_NAMES));
  assert.throws(() => CHALLENGER_NAMES.push("注入队"), TypeError);
  assert.equal(CHALLENGER_NAMES.length, 31);
});

test("identityOf: corrupt leagueCareer no longer blocks reborn derivation", () => {
  for (const leagueCareer of ["false", "coach", 1, true, [1, 2]]) {
    assert.equal(
      identityOf({ reborn: { role: "player" }, leagueCareer }),
      "PLAYER",
      `leagueCareer=${JSON.stringify(leagueCareer)}`,
    );
  }
  // A real (plain-object) leagueCareer still keeps the old coach reading.
  assert.equal(identityOf({ reborn: { role: "player" }, leagueCareer: { role: "COACH" } }), "GM_COACH");
});

test("identityOf/setIdentity tolerate throwing getters", () => {
  const evilIdentity = {};
  Object.defineProperty(evilIdentity, "identity", { enumerable: true, get() { throw new Error("boom"); } });
  assert.equal(identityOf(evilIdentity), "GM_COACH");
  assert.deepEqual(setIdentity(evilIdentity, "GM").identity, { initialRole: "GM", currentRole: "GM" });

  const evilLeague = { reborn: { role: "player" } };
  Object.defineProperty(evilLeague, "leagueCareer", { enumerable: true, get() { throw new Error("boom"); } });
  assert.equal(identityOf(evilLeague), "PLAYER");
  assert.equal(setIdentity(evilLeague, "PLAYER").identity.currentRole, "PLAYER");
});

test("attributeCeiling: corrupt season refuses instead of counting every ladder card", () => {
  const ladder = [{ season: YEAR - 5, three: 90 }, { season: YEAR, three: 70 }];
  for (const season of ["x", NaN, null, undefined, {}, true]) {
    assert.ok(
      attributeCeiling(card({ season }), "three", 60, ladder) < 60,
      `season=${String(season)} must not fabricate a ceiling from the whole ladder`,
    );
  }
  // No ladder evidence at all keeps the existing 99 wall (custom/rookie cards).
  assert.equal(attributeCeiling(card({ season: "x" }), "three", 60, []), 99);
  // A numeric-string season reads as that season, like resolvedAge's numeric-string age.
  assert.equal(attributeCeiling(card({ season: String(YEAR) }), "three", 60, ladder), 71);
});

test("awardGrowth: year type mismatch no longer silently drops the banked entry", () => {
  const stringEntry = awardGrowth({
    year: YEAR,
    growth: { p1: { year: String(YEAR), xp: 10, levels: 0, deltas: {} } },
    players: [card()], lines: [line()],
  });
  assert.equal(stringEntry.growth.p1.xp, 55); // banked 10 kept, not reset
  assert.equal(stringEntry.growth.p1.year, YEAR); // normalized on write-back

  const stringYear = awardGrowth({
    year: String(YEAR),
    growth: { p1: { year: YEAR, xp: 10, levels: 0, deltas: {} } },
    players: [card()], lines: [line()],
  });
  assert.equal(stringYear.growth.p1.xp, 55);
  assert.equal(stringYear.growth.p1.year, YEAR);

  // A genuinely different year is still dropped, as before.
  const otherYear = awardGrowth({
    year: YEAR,
    growth: { p1: { year: YEAR - 1, xp: 10, levels: 0, deltas: {} } },
    players: [card()], lines: [line()],
  });
  assert.equal(otherYear.growth.p1.xp, 45);
});

test("trainedAttributes returns a copy and FOCUS_ATTRIBUTES is frozen", () => {
  const first = trainedAttributes({ focus: "defense" });
  first.push("three");
  assert.deepEqual(trainedAttributes({ focus: "defense" }), ["defense", "steal", "block"]);
  const balanced = trainedAttributes(undefined);
  balanced.length = 0;
  assert.deepEqual(trainedAttributes(undefined), ["scoring", "pass", "defense"]);
  assert.ok(Object.isFrozen(FOCUS_ATTRIBUTES));
  assert.ok(Object.isFrozen(FOCUS_ATTRIBUTES.defense));
  assert.throws(() => FOCUS_ATTRIBUTES.defense.push("three"), TypeError);
});

test("resolvedAge: blank/boolean/array age falls back to the estimate, not 0/1", () => {
  for (const age of ["", " ", true, false, [], {}, null, undefined, NaN]) {
    assert.equal(resolvedAge({ age }), 26, `age=${JSON.stringify(age)}`); // estimateAge default
  }
});
