/**
 * B389: corrupt-input guards for js/reborn/fragments.js (the B388 recorded
 * residual: fragmentLedger internals, plus the same-family audit of the
 * whole file). Valid inputs stay byte-identical; corrupt inputs fall back
 * to the existing default/empty/refusal shape and never fabricate
 * fragments, a balance, a skill or a result.
 */
import test from "node:test";
import assert from "node:assert/strict";
import {
  INTENSIVE_XP_MULTIPLIER,
  activeSpecialty,
  buyAimedSpecialization,
  buyIntensive,
  buyLegacyJersey,
  buySpecialization,
  buyUnlock,
  earnFromGame,
  fragmentLedger,
  intensiveBlocker,
  intensiveMultiplier,
  legacyBlocker,
  seasonResetFragments,
  specializableSkills,
  specializeBlocker,
  specialtyAttributes,
  unlockBlocker,
} from "../js/reborn/fragments.js";

const save = (fragments, extra = {}) => ({ player: { fragments, training: { week: 1 } }, ...extra });
const PROTO_KEYS = ["__proto__", "constructor", "toString", "hasOwnProperty", "valueOf"];
const boom = () => { throw new Error("boom"); };

test("anchor: valid ledger, earning, spending and readouts are unchanged", () => {
  const ledger = fragmentLedger(save({ balance: 9, intensiveWeek: 1, history: [{ gameId: "g0", earned: 2, reasons: ["standout", "duel-win"] }] }));
  assert.equal(ledger.balance, 9);
  assert.deepEqual(ledger.history, [{ gameId: "g0", earned: 2, reasons: ["standout", "duel-win"] }]);
  const earned = earnFromGame(ledger, { gameId: "g1", min: 30, gameScore: 40, role: "bench", rivalryWon: true });
  assert.equal(earned.earned, 2);
  assert.equal(earned.ledger.balance, 11);
  assert.equal(earnFromGame(earned.ledger, { gameId: "g1", rivalryWon: true }).ledger, earned.ledger, "a replay changes nothing");
  const bought = buyIntensive(save({ balance: 9, history: [] }), 1);
  assert.equal(fragmentLedger(bought).balance, 6);
  assert.equal(intensiveMultiplier(bought, 1), INTENSIVE_XP_MULTIPLIER);
  assert.deepEqual(specializableSkills({ skills: ["rainmaker"] }), [{ skillId: "rainmaker", family: "shooter", attributes: ["three"] }]);
  assert.equal(specializeBlocker(save({ balance: 9, history: [] }), 1, { skills: ["rainmaker"] }, "rainmaker"), null);
  const spec = buySpecialization(save({ balance: 9, history: [] }), 1, { skills: ["rainmaker"] }, "rainmaker");
  assert.equal(activeSpecialty(spec, 1), "rainmaker");
  assert.deepEqual(specialtyAttributes(spec, 1), ["three"]);
  assert.equal(unlockBlocker(save({ balance: 99, history: [] }), "title:reborn"), null);
  assert.equal(fragmentLedger(buyUnlock(save({ balance: 99, history: [] }), "title:reborn", 2026)).balance, 95);
  assert.equal(seasonResetFragments(save({ balance: 9, intensiveWeek: 1, history: [] })).intensiveWeek, null);
});

test("fragmentLedger: array impersonation and throwing getters never fabricate a balance", () => {
  const arrayPlayer = [];
  arrayPlayer.fragments = { balance: 9 };
  assert.equal(fragmentLedger({ player: arrayPlayer }).balance, 0);
  const arrayFragments = [];
  arrayFragments.balance = 9;
  arrayFragments.intensiveWeek = 1;
  assert.deepEqual(fragmentLedger(save(arrayFragments)), fragmentLedger({}));
  assert.equal(fragmentLedger({ get player() { boom(); } }).balance, 0);
  const mixed = fragmentLedger({ player: { fragments: { get balance() { boom(); }, intensiveWeek: 1, history: [] } } });
  assert.equal(mixed.balance, 0);
  assert.equal(mixed.intensiveWeek, 1, "one bad field does not poison the rest");
  for (const balance of ["9", true, 2.5, Infinity, NaN, -3, [9], { valueOf: () => 9 }]) {
    assert.equal(fragmentLedger(save({ balance })).balance, 0, String(balance));
  }
  for (const week of ["1", true, 1.5, Infinity, 0, -1]) {
    assert.equal(fragmentLedger(save({ balance: 1, intensiveWeek: week })).intensiveWeek, null, String(week));
  }
});

test("fragmentLedger: history entries are typed records, isolated per entry, capped", () => {
  const ledger = fragmentLedger(save({
    balance: 3,
    history: [
      { gameId: "g1", earned: 1, reasons: ["standout"] },
      ["g2"],
      { gameId: "g3", earned: "99", reasons: "standout" },
      { gameId: 123, earned: 2, reasons: [] },
      { get gameId() { boom(); } },
      { gameId: "g4", earned: 2, reasons: ["rivalry-win", 123, "bogus", null] },
    ],
  }));
  assert.deepEqual(ledger.history, [
    { gameId: "g1", earned: 1, reasons: ["standout"] },
    { gameId: "g3", earned: 0, reasons: [] },
    { gameId: "g4", earned: 2, reasons: ["rivalry-win"] },
  ]);
  const many = Array.from({ length: 40 }, (_, i) => ({ gameId: `g${i}`, earned: 1, reasons: ["standout"] }));
  assert.equal(fragmentLedger(save({ balance: 1, history: many })).history.length, 12);
  assert.equal(fragmentLedger(save({ balance: 1, history: "g1" })).history.length, 0);
});

test("fragmentLedger: specialAttrs refuses prototype keys/duplicates; empty skill names read as none", () => {
  for (const attrs of [["__proto__"], ["constructor"], ["pass", "pass"], "pass", [123], []]) {
    assert.equal(fragmentLedger(save({ balance: 1, specialAttrs: attrs })).specialAttrs, null, JSON.stringify(attrs));
  }
  assert.deepEqual(fragmentLedger(save({ balance: 1, specialAttrs: ["pass", "iq"] })).specialAttrs, ["pass", "iq"]);
  assert.equal(fragmentLedger(save({ balance: 1, specialSkill: "", studySkill: "" })).specialSkill, null);
  assert.equal(fragmentLedger(save({ balance: 1, specialSkill: "", studySkill: "" })).studySkill, null);
});

test("earnFromGame: corrupt ledger/evidence never fabricates fragments or throws", () => {
  for (const ledger of [null, undefined, [], "x", { balance: 5 }, { balance: 5, history: "g" }]) {
    const out = earnFromGame(ledger, { gameId: "g", rivalryWon: true });
    assert.equal(out.earned, 1);
    assert.equal(out.ledger.balance, Number.isInteger(ledger?.balance) ? ledger.balance + 1 : 1);
    assert.deepEqual(out.ledger.history, [{ gameId: "g", earned: 1, reasons: ["rivalry-win"] }]);
  }
  for (const balance of ["5", Infinity, NaN, 1.5, -5, true]) {
    assert.equal(earnFromGame({ balance, history: [] }, { gameId: "g", rivalryWon: true }).ledger.balance, 1, String(balance));
  }
  for (const gameId of [123, true, null, "", { toString: () => "g1" }, ["g1"]]) {
    assert.equal(earnFromGame({ balance: 0, history: [] }, { gameId, rivalryWon: true }).earned, 0, String(gameId));
  }
  for (const evidence of [null, [], "x", 42, { gameId: "g", get rivalryWon() { boom(); } }]) {
    assert.equal(earnFromGame({ balance: 0, history: [] }, evidence).earned, 0);
  }
  // Coerced evidence is not evidence: strings/Infinity/truthy values pay nothing.
  assert.equal(earnFromGame({ balance: 0, history: [] }, { gameId: "g", min: "18", gameScore: "99", role: "bench" }).earned, 0);
  assert.equal(earnFromGame({ balance: 0, history: [] }, { gameId: "g", min: Infinity, gameScore: Infinity, role: "bench" }).earned, 0);
  assert.equal(earnFromGame({ balance: 0, history: [] }, { gameId: "g", min: 18, gameScore: Infinity, role: "bench" }).earned, 0);
  for (const flag of ["yes", 1, {}, []]) {
    assert.equal(earnFromGame({ balance: 0, history: [] }, { gameId: "g", rivalryWon: flag, duelWon: flag }).earned, 0);
  }
  assert.equal(earnFromGame({ balance: 1, get history() { boom(); } }, { gameId: "g", rivalryWon: true }).ledger.balance, 2);
  assert.equal(earnFromGame({ balance: 1, history: [], get extra() { boom(); } }, { gameId: "g", rivalryWon: true }).ledger.balance, 2);
  const dup = earnFromGame({ balance: 0, history: [{ get gameId() { boom(); } }, { gameId: "g", earned: 1, reasons: ["standout"] }] }, { gameId: "g", rivalryWon: true });
  assert.equal(dup.earned, 0, "a throwing history entry does not hide a real duplicate");
});

test("week/training corruption: blockers and multipliers only honour a real week and record", () => {
  const stringWeeks = { player: { fragments: { balance: 9, intensiveWeek: "1", history: [] }, training: { week: "1" } } };
  assert.equal(intensiveBlocker(stringWeeks, "1"), "no-focus");
  assert.equal(intensiveMultiplier(stringWeeks, "1"), 1);
  const arrayTraining = [];
  arrayTraining.week = 1;
  assert.equal(intensiveBlocker({ player: { fragments: { balance: 9, history: [] }, training: arrayTraining } }, 1), "no-focus");
  const throwing = { player: { fragments: { balance: 9, intensiveWeek: 1, history: [] }, get training() { boom(); } } };
  assert.equal(intensiveBlocker(throwing, 1), "no-focus");
  assert.equal(intensiveMultiplier(throwing, 1), 1);
  assert.equal(intensiveBlocker(save({ balance: 9, history: [] }), 1.5), "no-focus");
});

test("specialisation: corrupt card/skill/attributes never spend or steer growth", () => {
  assert.deepEqual(specializableSkills({ skills: { 0: "rainmaker", length: 1 } }), []);
  assert.deepEqual(specializableSkills({ get skills() { boom(); } }), []);
  assert.deepEqual(specializableSkills({ skills: [...PROTO_KEYS, 123, null, { toString: () => "rainmaker" }] }), []);
  const arrayCard = [];
  arrayCard.skills = ["rainmaker"];
  assert.deepEqual(specializableSkills(arrayCard), []);
  for (const id of [...PROTO_KEYS, "", 123, { toString: () => "rainmaker" }]) {
    assert.throws(() => buyAimedSpecialization(save({ balance: 9, history: [] }), 1, id, ["pass"]), /specialisation unavailable: unknown/, String(id));
  }
  for (const attrs of [["__proto__"], ["constructor"], ["pass", "pass"], "pass", [123]]) {
    assert.throws(() => buyAimedSpecialization(save({ balance: 9, history: [] }), 1, "rainmaker", attrs), /one to three attributes/, JSON.stringify(attrs));
  }
  const aimed = buyAimedSpecialization(save({ balance: 9, history: [] }), 1, "rainmaker", ["pass"]);
  assert.equal(activeSpecialty(aimed, 1), "rainmaker");
  for (const skillId of PROTO_KEYS) {
    const corrupt = save({ balance: 1, specialWeek: 1, specialSkill: skillId, specialAttrs: ["pass"], history: [] });
    assert.equal(activeSpecialty(corrupt, 1), null, skillId);
    assert.equal(specialtyAttributes(corrupt, 1), null, skillId);
  }
});

test("buy paths: uncloneable saves refuse with the existing unavailable shape, frozen saves still work", () => {
  const uncloneable = { ...save({ balance: 99, history: [] }), fn: () => 1 };
  assert.throws(() => buyIntensive(uncloneable, 1), /intensive training unavailable: unknown/);
  assert.throws(() => buySpecialization(uncloneable, 1, { skills: ["rainmaker"] }, "rainmaker"), /specialisation unavailable: unknown/);
  assert.throws(() => buyAimedSpecialization(uncloneable, 1, "rainmaker", ["pass"]), /specialisation unavailable: unknown/);
  assert.throws(() => buyUnlock(uncloneable, "title:reborn"), /honour unavailable: unknown/);
  const frozen = Object.freeze(save({ balance: 9, history: [] }));
  assert.equal(fragmentLedger(buyIntensive(frozen, 1)).balance, 6);
});

test("legacy/unlock blockers: prototype ids, corrupt identity and throwing getters refuse safely", () => {
  for (const id of [...PROTO_KEYS, 123, null, { toString: () => "title:reborn" }]) {
    assert.equal(unlockBlocker(save({ balance: 99, history: [] }), id), "unknown", String(id));
  }
  assert.equal(unlockBlocker({ player: { fragments: { balance: 99, history: [] }, get awakening() { boom(); } } }, "title:awakened"), "not-earned");
  assert.equal(unlockBlocker({ get player() { boom(); } }, "title:reborn"), "already", "an unreadable honours list cannot prove it is not held");
  for (const bref of [123, true, { toString: () => "jamesle01" }, ""]) {
    assert.equal(legacyBlocker({ player: { fragments: { balance: 99, history: [] } }, identity: { bref } }, 2026), "no-season", String(bref));
  }
  assert.equal(legacyBlocker({ player: { fragments: { balance: 99, history: [] } }, get identity() { boom(); } }, 2026), "no-season");
  assert.throws(() => buyLegacyJersey(save({ balance: 99, history: [] }), 2026, null), /legacy jersey unavailable:/);
});
