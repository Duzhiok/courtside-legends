import test from "node:test";
import assert from "node:assert/strict";
import {
  ASSISTANTS,
  COACHES,
  TACTICS,
  applyCoachPhilosophy,
  asstName,
  availableTactics,
  coachDrawWeight,
  coachName,
  coachNote,
  coachSpecialty,
  coachSpecialtyLabel,
  coachStyle,
  coachTactics,
  composeStaff,
  ensureTeamStaff,
  isLegendCoach,
  isObscureStaff,
  isQualityCenter,
  isQualityPasser,
  isStarterCoach,
  orderTacticsDefaultFirst,
  rosterTacticUnlocks,
  tacticDesc,
  tacticName,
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

// B372: B371 residual — coaches.js remaining exports' corrupt-input surface
// (composeStaff buffs/autonomy/fame coercion, ensureTeamStaff /
// applyCoachPhilosophy slider Number() coercion, structuredClone throwing
// on getter/function values). Same rule: valid input byte-identical, corrupt
// input falls back to the existing default/empty/refusal shape.

const asst = ASSISTANTS[0]; // asst-kerr-young: buffs 3/0/2/1, fame 40, autonomy 15, spark 20
const throwGetter = (obj, key) =>
  Object.defineProperty(obj, key, { enumerable: true, get() { throw new Error("boom"); } });

test("anchor: valid composeStaff/applyCoachPhilosophy/ensureTeamStaff unchanged", () => {
  const s = composeStaff(phil, asst);
  assert.deepEqual(s.buffs, { offense: 11, defense: 6, morale: 12, stamina: 5 });
  assert.equal(s.fame, 95);
  assert.equal(s.playerAutonomy, 37.75);
  assert.equal(s.sparkPotential, 58);
  assert.equal(s.note, "三角为核；高球商阵容吃满｜助教：助教·科尔（早期）（空间与投射细节）");
  assert.equal(s.assistant.id, "asst-kerr-young");
  const solo = composeStaff(phil, null);
  assert.deepEqual(solo.buffs, { offense: 8, defense: 6, morale: 10, stamina: 4 });
  assert.equal(solo.playerAutonomy, 25);
  assert.equal("assistant" in solo, false);
  assert.equal(composeStaff(null, asst), null);
  const p = applyCoachPhilosophy(phil, { offense: 0, defense: 18, morale: 7, stamina: -3, styleName: "X", note: "N", tactics: ["flex"] });
  assert.deepEqual(p.buffs, { offense: 0, defense: 18, morale: 7, stamina: -3 });
  assert.equal(p.style, "X");
  assert.equal(p.note, "N");
  assert.deepEqual(p.specialTactics, ["flex"]);
  assert.deepEqual(applyCoachPhilosophy(phil, {}).buffs, { offense: 8, defense: 6, morale: 10, stamina: 4 });
  const team = { coach: phil, assistant: asst };
  assert.deepEqual(ensureTeamStaff(team), { coach: phil, assistant: asst, rolledCoach: false, rolledAsst: false });
  const fresh = {};
  const rolled = ensureTeamStaff(fresh, { preferStarter: true });
  assert.ok(COACHES.some((c) => c.id === rolled.coach.id));
  assert.ok(ASSISTANTS.some((a) => a.id === rolled.assistant.id));
  assert.equal(rolled.rolledCoach, true);
  assert.equal(rolled.rolledAsst, true);
});

test("composeStaff: string/Infinity/NaN buffs, autonomy, spark, fame do not coerce", () => {
  const s = composeStaff(
    { ...phil, buffs: { offense: "10", defense: Infinity, morale: NaN, stamina: true }, fame: "90", playerAutonomy: "80", sparkPotential: Infinity },
    { ...asst, buffs: { offense: 3, defense: "4", morale: 2, stamina: 1 }, fame: "40", playerAutonomy: "15", sparkPotential: NaN },
  );
  assert.deepEqual(s.buffs, { offense: 3, defense: 0, morale: 2, stamina: 1 });
  assert.equal(s.fame, 45); // (50 + 0) / 1.1 rounded — corrupt fame reads as the 50/0 defaults
  assert.equal(s.playerAutonomy, 63); // fameToAutonomy(50), corrupt assistant adds 0
  assert.equal(s.sparkPotential, 73); // fameToSpark(50), corrupt assistant adds 0
});

test("composeStaff: corrupt solo coach fields fall back, valid ones untouched", () => {
  const solo = composeStaff({ ...phil, buffs: { offense: "10", defense: 6, morale: 10, stamina: 4 }, fame: "90", playerAutonomy: Infinity, sparkPotential: "40" }, null);
  assert.deepEqual(solo.buffs, { offense: 0, defense: 6, morale: 10, stamina: 4 });
  assert.equal(solo.fame, 50);
  assert.equal(solo.playerAutonomy, 63); // fameToAutonomy(50)
  assert.equal(solo.sparkPotential, 73); // fameToSpark(50) = round(70-17.5+20)=73 (72.5 rounds up)
});

test("composeStaff: uncloneable/non-record coach is null, corrupt assistant is dropped", () => {
  assert.equal(composeStaff({ ...phil, fn: () => 1 }, asst), null);
  assert.equal(composeStaff(throwGetter({ id: "x" }, "buffs"), asst), null);
  for (const bad of ["phil", 42, true, [phil]]) assert.equal(composeStaff(bad, asst), null, String(bad));
  for (const badAsst of ["helper", 42, { ...asst, fn: () => 1 }, throwGetter({ id: "a" }, "buffs")]) {
    const s = composeStaff(phil, badAsst);
    assert.equal(s.id, phil.id);
    assert.equal("assistant" in s, false);
    assert.deepEqual(s.buffs, { offense: 8, defense: 6, morale: 10, stamina: 4 });
  }
  const named = composeStaff(phil, { ...asst, name: 42, note: null, role: 42 });
  assert.equal(named.note, "三角为核；高球商阵容吃满｜助教：（）");
});

test("applyCoachPhilosophy: sliders only accept finite numbers, else coach/default buffs", () => {
  const p = applyCoachPhilosophy(phil, { offense: "18", defense: true, morale: Infinity, stamina: NaN });
  assert.deepEqual(p.buffs, { offense: 8, defense: 6, morale: 10, stamina: 4 });
  assert.deepEqual(applyCoachPhilosophy(phil, { offense: [12], defense: "", morale: null, stamina: undefined }).buffs,
    { offense: 8, defense: 6, morale: 10, stamina: 4 });
  for (const bad of [null, "x", 42, true]) {
    assert.deepEqual(applyCoachPhilosophy(phil, bad).buffs, { offense: 8, defense: 6, morale: 10, stamina: 4 }, String(bad));
  }
  assert.deepEqual(applyCoachPhilosophy({ id: "x" }, {}).buffs, { offense: 5, defense: 5, morale: 5, stamina: 3 });
  assert.deepEqual(applyCoachPhilosophy({ id: "x", buffs: "nope" }, { offense: 9 }).buffs,
    { offense: 9, defense: 5, morale: 5, stamina: 3 });
  assert.deepEqual(applyCoachPhilosophy(phil, throwGetter({}, "offense")).buffs,
    { offense: 8, defense: 6, morale: 10, stamina: 4 });
  const styled = applyCoachPhilosophy(phil, { styleName: 42, note: { toString() { throw new Error("boom"); } } });
  assert.equal(styled.style, "禅师");
  assert.equal(styled.note, "三角为核；高球商阵容吃满");
});

test("applyCoachPhilosophy: uncloneable/non-record coach falls back to the custom default", () => {
  for (const bad of [{ ...phil, fn: () => 1 }, throwGetter({ id: "x" }, "buffs"), "phil", 42, true]) {
    const p = applyCoachPhilosophy(bad, {});
    assert.equal(p.id, "custom-coach", String(bad));
    assert.deepEqual(p.buffs, { offense: 5, defense: 5, morale: 5, stamina: 3 });
    assert.deepEqual(p.specialTactics, ["balanced"]);
  }
  const corruptTactics = applyCoachPhilosophy({ ...phil, specialTactics: "triangle" }, {});
  assert.deepEqual(corruptTactics.specialTactics, ["balanced"]);
  assert.deepEqual(corruptTactics.philosophy.tactics, ["balanced"]);
});

test("ensureTeamStaff: corrupt team/opts/frozen never throws, no fabricated staff", () => {
  const empty = { coach: null, assistant: null, rolledCoach: false, rolledAsst: false };
  for (const bad of [null, undefined, "team", 42, true, []]) {
    assert.deepEqual(ensureTeamStaff(bad), empty, String(bad));
  }
  for (const badOpts of [null, "x", 42, { excludeIds: 42 }, { excludeIds: "abc" }, throwGetter({}, "excludeIds")]) {
    const team = {};
    const r = ensureTeamStaff(team, badOpts);
    assert.ok(COACHES.some((c) => c.id === r.coach.id), String(badOpts));
    assert.ok(ASSISTANTS.some((a) => a.id === r.assistant.id), String(badOpts));
  }
  assert.deepEqual(ensureTeamStaff(Object.freeze({})), empty);
  const frozenFull = Object.freeze({ coach: phil, assistant: asst });
  assert.deepEqual(ensureTeamStaff(frozenFull), { coach: phil, assistant: asst, rolledCoach: false, rolledAsst: false });
  const getterTeam = throwGetter({}, "coach");
  const gr = ensureTeamStaff(getterTeam);
  assert.equal(gr.coach, null);
  assert.equal(gr.rolledCoach, false);
});

// B373: B372 recorded residuals — isStarterCoach/isLegendCoach/
// coachDrawWeight/isObscureStaff fame/autonomy coercion, label-function
// corrupt pass-through, orderTacticsDefaultFirst non-iterable checked.
test("anchor: valid starter/legend/weight/obscure/label/order behaviour is unchanged", () => {
  const starter = COACHES.find((c) => c.starterPool);
  assert.equal(isStarterCoach(starter), true);
  assert.equal(isLegendCoach(starter), false);
  assert.equal(isStarterCoach({ fame: 20 }), true);
  assert.equal(isStarterCoach({ fame: 50, hiddenTier: "bench" }), true);
  assert.equal(isStarterCoach({ fame: 50 }), false);
  assert.equal(isLegendCoach({ fame: 90 }), true);
  assert.equal(isLegendCoach({ fame: 50, hiddenTier: "hof" }), true);
  assert.equal(isLegendCoach({ fame: 50 }), false);
  assert.equal(coachDrawWeight({ fame: 99 }), 1);
  assert.equal(coachDrawWeight({ fame: 50 }), 40);
  assert.equal(coachDrawWeight({ fame: 10 }), 120);
  assert.equal(coachDrawWeight({}), 40);
  assert.equal(isObscureStaff({ fame: 20, playerAutonomy: 10 }), true);
  assert.equal(isObscureStaff({ fame: 90, playerAutonomy: 80 }), true);
  assert.equal(isObscureStaff({ fame: 90, playerAutonomy: 10 }), false);
  assert.equal(isObscureStaff(null), true);
  assert.equal(coachName(phil), phil.name);
  assert.equal(coachName(phil, "en"), phil.nameEn || phil.name);
  assert.equal(coachName(null), "");
  assert.deepEqual(orderTacticsDefaultFirst(["balanced", "motion"], "motion"), ["motion", "balanced"]);
  assert.deepEqual(orderTacticsDefaultFirst(["balanced", "motion"], null), ["balanced", "motion"]);
});

test("isStarterCoach/isLegendCoach: corrupt fame/starterPool never fabricates a pool", () => {
  for (const bad of [{ fame: "20" }, { fame: true }, { fame: [] }, { fame: -Infinity }, { starterPool: "false", fame: 90 }, "coach", 42, []]) {
    assert.equal(isStarterCoach(bad), false, JSON.stringify(bad));
  }
  for (const bad of [{ fame: "90" }, { fame: Infinity }, { fame: [90] }, "coach", 42, []]) {
    assert.equal(isLegendCoach(bad), false, JSON.stringify(bad));
  }
  // Corrupt starterPool must not block a real legend either.
  assert.equal(isLegendCoach({ starterPool: "false", fame: 90 }), true);
  assert.equal(isStarterCoach({ fame: "20", hiddenTier: 42 }), false);
});

test("coachDrawWeight/isObscureStaff: corrupt fame/autonomy falls back to the existing 50 default", () => {
  for (const bad of [null, undefined, "coach", 42, [], { fame: "95" }, { fame: Infinity }, { fame: NaN }, { fame: true }]) {
    assert.equal(coachDrawWeight(bad), 40, String(bad));
  }
  assert.equal(isObscureStaff({ fame: "20", playerAutonomy: 10 }), false);
  assert.equal(isObscureStaff({ fame: 90, playerAutonomy: "80" }), false);
  assert.equal(isObscureStaff({ fame: Infinity, playerAutonomy: NaN }), false);
  for (const bad of ["coach", 42, true, []]) assert.equal(isObscureStaff(bad), true, String(bad));
});

test("label functions: only strings pass, corrupt fields read as empty/fallback", () => {
  assert.equal(coachName({ name: 42 }), "");
  assert.equal(coachName("str"), "");
  assert.equal(coachName({ name: "甲", nameEn: 42 }, "en"), "甲");
  assert.equal(coachName({ name: 42, nameEn: "A" }, "en"), "A");
  assert.equal(coachStyle({ style: { toString() { throw new Error("boom"); } } }), "");
  assert.equal(coachSpecialty({ specialty: ["x"] }), "");
  assert.equal(coachNote({ note: true }), "");
  assert.equal(asstName({ name: 42 }), "");
  assert.equal(tacticName({ name: 42 }), "");
  assert.equal(tacticDesc({ desc: 42, descEn: "D" }, "en"), "D");
  // Corrupt specialty falls through to the existing tactic-names label.
  assert.equal(coachSpecialtyLabel({ specialty: 42, specialtyEn: 42 }), coachSpecialtyLabel({}));
  assert.equal(coachSpecialtyLabel({ specialty: "三分", specialtyEn: 42 }, "en"), "三分");
});

test("orderTacticsDefaultFirst: non-array checked reads as empty, never throws or splits strings", () => {
  for (const bad of [42, null, "abc", {}, true]) {
    assert.deepEqual(orderTacticsDefaultFirst(bad, "b"), [], String(bad));
  }
  assert.deepEqual(orderTacticsDefaultFirst(undefined, "b"), []);
});
