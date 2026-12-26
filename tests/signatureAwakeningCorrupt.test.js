/**
 * B395: corrupt-input guards for js/career/player/signatureAwakening.js
 * (the B394-recorded evidence string-coercion residual plus the whole
 * evidence/awakening entry surface). Corrupt input must never throw, never
 * fabricate evidence, awakening, ability or a result; legal inputs stay
 * bit-identical.
 */
import test from "node:test";
import assert from "node:assert/strict";
import {
  createAwakeningState,
  normalizeAwakeningState,
  awakenedSkillIds,
  evidenceFromReport,
  progressFor,
  recordGame,
  skillSourceOf,
  studyableRules,
} from "../js/career/player/signatureAwakening.js";

const BIG = { skills: [], block: 72, rebound: 70, pass: 45, clutch: 50, speed: 60, stamina: 70, steal: 40, age: 22, heightCm: 208 };
const ev = (game, over = {}) => ({ game, season: 1997, min: 24, blk: 0, reb: 0, ast: 0, tov: 0, clutchMade: false, clutchGameWinner: false, ...over });
const bomb = (obj, key) => Object.defineProperty(obj, key, { enumerable: true, get() { throw new Error("boom"); } });

test("anchor: legal evidence and a legal awakening are bit-identical", () => {
  const report = { game: 7, year: 1997, won: true, score: { home: 102, away: 100 }, takeover: { attempted: true, made: true, points: 2 }, line: { min: 30, blk: 4, stl: 1, pf: 2, reb: 12, oreb: 3, ast: 5, tov: 1, created: { a: 14, m: 6 }, zones: { paint: { m: 5, a: 8, sm: 3, sa: 4 } } }, offense: [{ move: "setscreen", used: true, points: 2, turnover: false }] };
  const e = evidenceFromReport(report);
  assert.deepEqual([e.game, e.season, e.min, e.blk, e.reb, e.createdAtt, e.paintSelfMade, e.paintCatchMade, e.screens, e.screenScored, e.clutchMade, e.clutchGameWinner], [7, 1997, 30, 4, 12, 14, 3, 2, 1, 1, true, true]);
  let s = createAwakeningState(1997);
  let fired = [];
  for (const g of [1, 2, 3]) { const out = recordGame(s, { evidence: ev(g, { blk: 4 }), card: BIG }); s = out.state; fired = out.awakened; }
  assert.deepEqual(fired.map((f) => f.skillId), ["rim_protector"]);
  assert.deepEqual(awakenedSkillIds(s), ["rim_protector"]);
  assert.deepEqual(structuredClone(s), s);
});

test("evidence numbers never coerce: strings/Infinity/NaN/booleans/negatives are no evidence", () => {
  const e = evidenceFromReport({
    game: { toString: () => "7" }, year: "1997", won: true,
    score: { home: "102", away: 100 }, takeover: { attempted: true, made: true, points: 2 },
    line: { min: "30", blk: "4", stl: Infinity, pf: -1, reb: true, oreb: NaN, ast: "9", tov: -5, created: { a: "14", m: true }, zones: { paint: { m: "5", a: 8, sm: "3", sa: Infinity }, mid: "x", three: null } },
    offense: [
      { move: "setscreen", used: "false", points: 2, turnover: false },
      { move: "setscreen", used: true, points: "2", turnover: false },
      { move: "setscreen", used: true, points: 2, turnover: 0 },
      null, "setscreen", [],
    ],
    decided: { counts: { blk: true, reb: "2", paintSelfMade: "3" } },
  });
  assert.deepEqual([e.game, e.season, e.min, e.blk, e.stl, e.pf, e.reb, e.oreb, e.ast, e.tov], [null, null, 0, 0, 0, 0, 0, 0, 0, 0]);
  assert.deepEqual([e.createdAtt, e.createdMade, e.paintSelfMade, e.paintSelfAtt, e.paintCatchMade, e.midSelfMade, e.threeSelfMade], [0, 0, 0, 0, 0, 0, 0]);
  assert.deepEqual([e.screens, e.screenScored, e.clutchGameWinner], [2, 0, false], "only real used screens count, and corrupt points/turnover/score fabricate no scored screen or winner");
  assert.deepEqual([e.key.blk, e.key.paintSelfMade], [0, 0], "a corrupt decided count blocks the key view, never inflates it");
  // three such games awaken nothing
  let s = createAwakeningState(1997);
  for (const g of [1, 2, 3]) s = recordGame(s, { evidence: { ...e, game: g, season: 1997 }, card: BIG }).state;
  assert.deepEqual([s.awakened, s.ready, s.form.length], [[], [], 0]);
});

test("non-record report/line/offense and throwing getters are isolated per field", () => {
  const empty = evidenceFromReport({});
  for (const bad of [null, undefined, "x", 42, true, Object.assign([], { line: { min: 30, blk: 4 } })]) {
    assert.deepEqual(evidenceFromReport(bad), empty, String(bad));
  }
  for (const line of ["x", 42, Object.assign([], { min: 30, blk: 4 })]) {
    assert.equal(evidenceFromReport({ line }).min, 0, "array/string line is no line");
  }
  for (const offense of ["setscreen", 42, { 0: { move: "setscreen", used: true, points: 2 }, length: 1 }]) {
    assert.equal(evidenceFromReport({ line: { min: 30 }, offense }).screens, 0);
  }
  assert.equal(evidenceFromReport(bomb({ game: 3 }, "line")).game, 3, "throwing line getter keeps the rest");
  assert.equal(evidenceFromReport(bomb({ line: { min: 30, blk: 4 } }, "offense")).blk, 4);
  assert.equal(evidenceFromReport({ line: bomb({ min: 30 }, "blk") }).min, 30, "one bad field, the rest survives");
  assert.equal(evidenceFromReport(bomb({ line: { min: 30 } }, "decided")).min, 30);
  assert.equal(evidenceFromReport({ line: { min: 30, created: "14" } }).createdAtt, undefined, "corrupt created is unknown, not zero and not 14");
  assert.equal(evidenceFromReport({ line: { min: 30, zones: "paint" } }).paintSelfMade, undefined, "corrupt zones are unknown");
});

test("normalize drops corrupt ledger/form entries and stays cloneable", () => {
  const s = normalizeAwakeningState({
    season: "1997", clutchMakes: "3", clutchGameWinner: { toString: () => "7" },
    form: [null, "x", [], { game: 1, season: 1997, min: "30", blk: "4", clutchMade: "yes" }, ev(2, { blk: 4 })],
    awakened: [null, "rim_protector", { skillId: "__proto__" }, { skillId: "constructor" }, { skillId: 123 }, { skillId: "rim_protector", source: "awakened", game: 3, season: 1997, evidence: { qualifying: 3, keyGame: 3 }, extra: () => 1 }, bomb({}, "skillId")],
    ready: [null, 123, "glass_cleaner", { skillId: "toString" }, { skillId: "dime_dropper", evidence: { qualifying: "3", keyGame: {} } }],
  });
  assert.deepEqual([s.season, s.clutchMakes, s.clutchGameWinner], [null, 0, null]);
  assert.deepEqual(s.form.map((f) => [f.game, f.min, f.blk, f.clutchMade]), [[1, 0, 0, false], [2, 24, 4, false]]);
  assert.deepEqual(awakenedSkillIds(s), ["rim_protector"]);
  assert.deepEqual(s.ready, [{ skillId: "glass_cleaner", evidence: null }, { skillId: "dime_dropper", evidence: null }]);
  assert.deepEqual(structuredClone(s), s, "no uncloneable residue");
  for (const bad of [null, "x", 42, Object.assign([], { awakened: [{ skillId: "rim_protector" }] })]) {
    assert.deepEqual(awakenedSkillIds(bad), [], String(bad));
  }
  for (const n of [2.5, -1, Infinity, NaN, true]) assert.equal(normalizeAwakeningState({ clutchMakes: n }).clutchMakes, 0, String(n));
  assert.equal(normalizeAwakeningState({ clutchMakes: 3, clutchGameWinner: 7 }).clutchMakes, 3, "legal clutch ledger kept");
});

test("corrupt stored form/ledger never fabricates progress or an awakening", () => {
  const corrupt = {
    season: 1997, clutchMakes: 3, clutchGameWinner: { toString: () => "7" },
    form: [null, { game: 1, season: 1997, min: "30", blk: "4" }, { game: 2, season: 1997, min: Infinity, blk: Infinity }, { game: 3, season: 1997, min: 30, blk: "4", key: { blk: "4" } }],
    awakened: [null], ready: [null, { skillId: "__proto__" }],
  };
  const rows = progressFor(corrupt, BIG);
  const rim = rows.find((r) => r.skillId === "rim_protector");
  assert.deepEqual([rim.qualifying, rim.keyMet, rim.status], [0, false, "progress"]);
  assert.equal(rows.find((r) => r.skillId === "clutch_killer").keyMet, false, "object game-winner is no winner");
  const out = recordGame(corrupt, { evidence: ev(4, { blk: 0 }), card: BIG });
  assert.deepEqual(out.awakened, []);
  assert.deepEqual(out.state.ready, []);
});

test("card ratings never coerce into an ability gate", () => {
  for (const card of [
    { ...BIG, rebound: "70", pass: "75", clutch: Infinity, steal: "70", defense: "70", strength: "70" },
    { ...BIG, rebound: true, pass: null },
    bomb({ ...BIG }, "rebound"),
    "card", [], null,
  ]) {
    const rows = progressFor(createAwakeningState(1997), card);
    for (const id of ["glass_cleaner", "dime_dropper", "clutch_killer", "thief", "lockdown", "board_man", "screen_master"]) {
      assert.equal(rows.find((r) => r.skillId === id).abilityMet, false, `${id} for ${String(card)}`);
    }
  }
  const zone = progressFor(createAwakeningState(1997), { skills: [], paint: "80", mid: Infinity, three: "70", handle: "70", playPos: ["C"] });
  for (const id of ["dream_shake", "fadeaway", "stepback", "splash_spot"]) {
    assert.equal(zone.find((r) => r.skillId === id).abilityMet, false, id);
  }
  assert.ok(!progressFor(createAwakeningState(1997), { ...BIG, rebound: { toString: () => "70" } }).find((r) => r.skillId === "glass_cleaner").abilityLabel.includes("70"), "label never stringifies a corrupt rating");
});

test("recordGame corrupt options/evidence/card/canAwaken/shelved refuse safely", () => {
  const s0 = createAwakeningState(1997);
  for (const opts of [null, "x", 42, [], { evidence: null }, { evidence: "x" }, { evidence: [] }, { evidence: ev(1, { min: "30", blk: "4" }), card: BIG }]) {
    const out = recordGame(s0, opts);
    assert.deepEqual([out.awakened, out.state.form.length, out.state.ready], [[], 0, []], JSON.stringify(opts));
  }
  // corrupt canAwaken / shelved / card.skills: no throw, no fabricated fire
  let s = s0;
  for (const g of [1, 2]) s = recordGame(s, { evidence: ev(g, { blk: 4 }), card: BIG }).state;
  const out = recordGame(s, { evidence: ev(3, { blk: 4 }), card: { ...BIG, skills: "rim_protector" }, canAwaken: "yes", shelved: 42 });
  assert.deepEqual(out.awakened, [], "a corrupt canAwaken is not permission");
  const out2 = recordGame(s, { evidence: ev(3, { blk: 4 }), card: BIG, canAwaken: () => { throw new Error("boom"); }, shelved: "rim_protector" });
  assert.deepEqual(out2.awakened, [], "a throwing canAwaken grants nothing");
  const frozen = Object.freeze({ ...createAwakeningState(1997), form: Object.freeze([]), awakened: Object.freeze([]), ready: Object.freeze([]) });
  assert.equal(recordGame(frozen, { evidence: ev(1, { blk: 4 }), card: BIG }).state.form.length, 1, "frozen state still records");
});

test("skillSourceOf / studyableRules corrupt lists never throw or fabricate", () => {
  assert.deepEqual(skillSourceOf({ skills: "rim_protector", purchasedSkills: "x" }, null), { innate: [], awakened: [], purchased: [] });
  assert.deepEqual(skillSourceOf(null, { awakened: [null, { skillId: "__proto__" }] }), { innate: [], awakened: [], purchased: [] });
  assert.deepEqual(
    skillSourceOf({ skills: ["rim_protector", 123, null, "glass_cleaner"], purchasedSkills: ["glass_cleaner"] }, { awakened: [{ skillId: "rim_protector" }] }),
    { innate: [], awakened: ["rim_protector"], purchased: ["glass_cleaner"] },
  );
  assert.deepEqual(studyableRules(null, null, null), []);
  assert.deepEqual(studyableRules(null, { ...BIG, skills: "x" }, { shelved: 42 }).map((r) => r.skillId).includes("rim_protector"), true, "corrupt shelved/skills do not block a legal study");
  assert.deepEqual(studyableRules(null, { ...BIG, rebound: "70" }, { shelved: "glass_cleaner" }).map((r) => r.skillId).includes("glass_cleaner"), false);
});
