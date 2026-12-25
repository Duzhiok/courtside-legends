import test from "node:test";
import assert from "node:assert/strict";
import {
  COACHES,
  TACTICS,
  applyCoachPhilosophy,
  availableTactics,
  coachTactics,
  isQualityCenter,
  isQualityPasser,
  rosterTacticUnlocks,
  tacticUnlockHint,
} from "../js/data/coaches.js";

// B371: B370 residual item 4 — js/data/coaches.js internal bare TACTICS
// lookups (prototype keys returned inherited values) and corrupt player
// field reads (non-array roster threw, string/Infinity numeric coercion
// fabricated tactic unlocks). Guards only: valid input is byte-identical,
// corrupt input falls back to the existing default/empty shape and never
// fabricates a coach/tactic/unlock.

const phil = COACHES.find((c) => c.id === "phil-1996-chi");
const passer = (name) => ({ name, pos: "PG", pass: 85, iq: 80, raw: { apg: 7 } });
const center = (name) => ({ name, pos: "C", rebound: 85, paint: 85, block: 75, strength: 85 });

test("anchor: valid coach/roster tactic behaviour is unchanged", () => {
  assert.deepEqual(coachTactics(phil).map((t) => t.id), ["triangle", "princeton", "flex"]);
  assert.deepEqual(coachTactics(null).map((t) => t.id), ["balanced"]);
  assert.deepEqual(coachTactics({ specialTactics: [] }).map((t) => t.id), ["balanced"]);
  const avail = availableTactics(phil, [passer("A"), passer("B")]).map((t) => t.id);
  assert.deepEqual(avail, ["balanced", "pack_paint", "triangle", "princeton", "flex", "motion", "pace_space"]);
  const unlocks = rosterTacticUnlocks([center("A"), center("B")]);
  assert.ok(unlocks.ids.includes("twin_towers") && unlocks.ids.includes("post_up"));
  assert.match(unlocks.reasons.twin_towers, /A \/ B/);
  assert.equal(isQualityPasser(passer("A")), true);
  assert.equal(isQualityCenter(center("A")), true);
  assert.equal(tacticUnlockHint("motion", [passer("A"), passer("B")]).includes("A / B"), true);
  assert.deepEqual(applyCoachPhilosophy(null, { tactics: ["triangle", "flex"] }).specialTactics, ["triangle", "flex"]);
});

test("coachTactics: prototype-key tactic ids are dropped, not inherited values", () => {
  for (const id of ["__proto__", "constructor", "toString", "hasOwnProperty"]) {
    assert.deepEqual(coachTactics({ specialTactics: [id] }), [], id);
  }
  assert.deepEqual(
    coachTactics({ specialTactics: ["constructor", "triangle", "__proto__"] }).map((t) => t.id),
    ["triangle"],
  );
  const avail = availableTactics({ specialTactics: ["constructor", "__proto__"] }, null);
  assert.deepEqual(avail.map((t) => t.id), ["balanced", "pack_paint"]);
  assert.ok(avail.every((t) => t === TACTICS[t.id]));
});

test("coachTactics: non-array specialTactics falls back to the balanced default", () => {
  assert.deepEqual(coachTactics({ specialTactics: "triangle" }).map((t) => t.id), ["balanced"]);
  assert.deepEqual(
    coachTactics({ specialTactics: { length: 2, 0: "triangle", 1: "flex" } }).map((t) => t.id),
    ["balanced"],
  );
  assert.deepEqual(coachTactics({ specialTactics: 42 }).map((t) => t.id), ["balanced"]);
  assert.deepEqual(coachTactics("phil").map((t) => t.id), ["balanced"]);
});

test("rosterTacticUnlocks/availableTactics: non-array roster is the empty shape, never throws", () => {
  for (const bad of [null, "abc", 42, true, { length: 2 }]) {
    assert.deepEqual(rosterTacticUnlocks(bad), { ids: [], reasons: {} }, String(bad));
  }
  assert.deepEqual(availableTactics(phil, "abc").map((t) => t.id), ["balanced", "pack_paint", "triangle", "princeton", "flex"]);
  assert.deepEqual(rosterTacticUnlocks([null, undefined, "x", 42, true, []]), { ids: [], reasons: {} });
});

test("quality reads: string/Infinity/NaN numerics do not fabricate passers or centers", () => {
  assert.equal(isQualityPasser({ pass: "90" }), false);
  assert.equal(isQualityPasser({ pass: Infinity }), false);
  assert.equal(isQualityPasser({ pass: NaN, iq: "90" }), false);
  assert.equal(isQualityPasser({ raw: { apg: "9" } }), false);
  assert.equal(isQualityPasser({ raw: { apg: Infinity } }), false);
  assert.equal(isQualityCenter({ pos: "C", rebound: "90" }), false);
  assert.equal(isQualityCenter({ pos: "C", rebound: Infinity }), false);
  assert.equal(isQualityCenter({ pos: "PF", rebound: "90", paint: "90" }), false);
  // Corrupt numerics fall back to the existing defaults, valid ones still count.
  assert.equal(isQualityPasser({ pass: "90", iq: 85 }), false); // pass defaults to 50
  assert.equal(isQualityCenter({ pos: "C", rebound: "90", paint: 80 }), true); // paint is real
});

test("rosterTacticUnlocks: corrupt numerics fabricate no unlocks", () => {
  assert.deepEqual(
    rosterTacticUnlocks([{ name: "A", pass: "90" }, { name: "B", pass: Infinity }]),
    { ids: [], reasons: {} },
  );
  assert.deepEqual(
    rosterTacticUnlocks([
      { name: "A", pos: "C", rebound: "90" },
      { name: "B", pos: "C", paint: "99" },
    ]),
    { ids: [], reasons: {} },
  );
  // Twin-towers rebound read: string rebound must not count toward the pair.
  const pair = rosterTacticUnlocks([
    { name: "A", pos: "C", rebound: "85", paint: 80, block: 10, strength: 10 },
    { name: "B", pos: "PF", rebound: "85", paint: 10, defense: 10, block: 10, strength: 10 },
  ]);
  assert.ok(!pair.ids.includes("twin_towers"));
  assert.ok(pair.ids.includes("post_up")); // A is a real center via paint
});

test("tacticUnlockHint: prototype-key tactic id returns the empty hint", () => {
  for (const id of ["__proto__", "constructor", "toString"]) {
    assert.equal(tacticUnlockHint(id, []), "", id);
  }
});

test("applyCoachPhilosophy: prototype-key tactics are not kept as a playbook", () => {
  assert.deepEqual(
    applyCoachPhilosophy(null, { tactics: ["__proto__", "constructor", "triangle"] }).specialTactics,
    ["triangle"],
  );
});
