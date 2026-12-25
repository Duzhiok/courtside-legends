import test from "node:test";
import assert from "node:assert/strict";
import { COACHES, TACTICS } from "../js/data/coaches.js";
import { coachSystemFit, playerSystemFit } from "../js/coaching/coachSystemFit.js";
import { coachProfile, systemProficiency } from "../js/coaching/coachTacticalProfile.js";
import { ensureStarterCoach } from "../js/coaching/starterCoach.js";

// B370: fallback review of js/coaching/ (159 lines). B290/B291/B294 already
// guarded non-array players/preferred/needs, unresolvable ownership, and a
// throwing save. Remaining corrupt-input fabrication: prototype-key tactic
// lookups read as off-system (0.6) instead of unknown-neutral, string/Infinity
// buffs fabricated a philosophy lean, an undefined archetype "hit" undefined
// preferred/needs entries, a NaN player field surfaced as a NaN fit score,
// string systemAdapt / substring preferred fabricated player fit, and a
// frozen (or array) account threw / was granted a coach it cannot hold.
// Guards only: valid input is byte-identical, corrupt input falls back to the
// existing default/empty/reject shape and never fabricates a result.

const kerr = COACHES.find((c) => c.id === "kerr-2016-gsw");

test("anchor: valid coach/profile/fit/starter behaviour is unchanged", () => {
  const p = coachProfile(kerr);
  assert.equal(p.id, "kerr-2016-gsw");
  assert.deepEqual(p.preferredArchetypes, [...kerr.preferred]);
  assert.ok(p.nativeSystems.every((s) => typeof s === "string"));
  const fit = coachSystemFit(kerr, TACTICS.balanced, [{ archetype: kerr.preferred[0], pos: "PG" }]);
  assert.equal(fit.parts.find((x) => x.key === "preferred").detail, 1);
  assert.ok(Number.isFinite(fit.score));
  const a = { id: "acct-anchor", coachIds: [], coachId: null };
  const b = { id: "acct-anchor", coachIds: [], coachId: null };
  assert.equal(ensureStarterCoach(a).granted, ensureStarterCoach(b).granted);
  assert.ok(a.coachId);
});

test("systemProficiency: prototype-key tactic ids are unknown-neutral, not off-system", () => {
  for (const id of ["constructor", "__proto__", "toString", "no-such-tactic"]) {
    assert.equal(systemProficiency(kerr, id), 0.85, id);
  }
  // A corrupt specialTactics entry must not make an undefined tactic "native".
  const corrupt = { id: "x", specialTactics: ["constructor"] };
  assert.notEqual(systemProficiency(corrupt, undefined), 1);
  assert.deepEqual(coachProfile(corrupt).nativeSystems.filter((s) => typeof s !== "string"), []);
});

test("coachProfile: corrupt buffs/id/preferred entries fall back, never fabricate a lean", () => {
  for (const buffs of [{ offense: "20", defense: 5 }, { offense: Infinity, defense: 5 },
    { offense: true, defense: 5 }, { offense: NaN, defense: 5 }, "x", [20, 0]]) {
    assert.equal(coachProfile({ ...kerr, buffs }).philosophy, "balanced", JSON.stringify(buffs));
  }
  assert.equal(coachProfile({ ...kerr, buffs: { offense: 12, defense: 5 } }).philosophy, "offense");
  assert.equal(coachProfile({ id: { x: 1 } }).id, null);
  assert.deepEqual(coachProfile({ preferred: [42, null, "goat", undefined] }).preferredArchetypes, ["goat"]);
});

test("coachSystemFit: non-record players and undefined-archetype hits fabricate nothing", () => {
  const empty = coachSystemFit(kerr, TACTICS.balanced, ["x", 42, true, null]);
  assert.equal(empty.score, 0);
  assert.deepEqual(empty.parts, []);
  const r = coachSystemFit({ preferred: [undefined] }, { id: "balanced", needs: [null] },
    [{ archetype: undefined, pos: "PG" }]);
  assert.equal(r.parts.find((x) => x.key === "preferred").detail, 0);
  assert.equal(r.parts.find((x) => x.key === "needs").detail, 0);
});

test("coachSystemFit: a NaN player field never surfaces as a NaN score", () => {
  const r = coachSystemFit(kerr, TACTICS.grind, [{ archetype: "x", defense: NaN, pos: "PG" }]);
  assert.ok(Number.isFinite(r.score), String(r.score));
  assert.equal(r.score, 50); // lineupFit's neutral base, not a fabricated fit
});

test("playerSystemFit: string/Infinity adapt and substring preferred fabricate no fit", () => {
  const base = playerSystemFit({ archetype: "goat" }, { preferred: [] }, { needs: [] });
  for (const systemAdapt of ["100", Infinity, NaN, true]) {
    assert.equal(
      playerSystemFit({ archetype: "goat", intangibles: { systemAdapt } }, { preferred: [] }, { needs: [] }),
      base, String(systemAdapt));
  }
  assert.equal(
    playerSystemFit({ archetype: "goat" }, { preferred: "goatkeeper" }, { needs: "goatkeeper" }),
    base);
});

test("ensureStarterCoach: frozen/array accounts are rejected, never throw or fake a grant", () => {
  const frozen = Object.freeze({ id: "a", coachIds: [], coachId: null });
  assert.deepEqual(ensureStarterCoach(frozen), { account: frozen, granted: null });
  const frozenHeal = Object.freeze({ id: "a", coachIds: ["kerr-2016-gsw"], coachId: null });
  assert.equal(ensureStarterCoach(frozenHeal).granted, null);
  const arr = [];
  arr.id = "a";
  assert.equal(ensureStarterCoach(arr).granted, null);
  assert.equal(arr.coachId, undefined);
});
