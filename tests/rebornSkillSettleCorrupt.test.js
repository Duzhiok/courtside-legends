/**
 * B394: corrupt-input guards for js/reborn/skillSettle.js. A corrupt reborn /
 * report / study / options must never throw, never fabricate XP, awakening or
 * a settlement announcement, and never partially mutate the save; legal
 * inputs stay bit-identical.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { settleSkills } from "../js/reborn/skillSettle.js";
import { createAwakeningState } from "../js/career/player/signatureAwakening.js";

const CARD = { skills: ["dream_shake"], paint: 80, mid: 40, playPos: "C" };
const cardFor = () => ({ ...CARD });
const mk = () => ({
  player: {
    awakening: createAwakeningState(1997),
    loadout: { version: 1, equipped: ["dream_shake"], known: ["dream_shake"], stats: {}, xp: {}, settled: [] },
  },
});
const game = (over = {}) => ({
  gameId: "g1", year: 1997, game: 1,
  line: { min: 30, zones: { sig: { dream_shake: { u: 2, m: 1 } } } },
  ...over,
});
const REFUSAL = { awakened: [], levelUps: [] };
const bomb = (obj, key) => Object.defineProperty(obj, key, { enumerable: true, get() { throw new Error("boom"); } });

test("anchor: a legal game settles exactly as before, practice boost included", () => {
  const r = mk();
  assert.deepEqual(settleSkills(r, game(), cardFor), { awakened: [], levelUps: [], prepRefunded: [], prepReady: [] });
  assert.equal(r.player.loadout.xp.dream_shake, 5);
  const p = mk();
  settleSkills(p, game({ study: { skillId: "dream_shake", kind: "practice" } }), cardFor, { skillTree: false });
  assert.equal(p.player.loadout.xp.dream_shake, 8, "practice x1.5");
  assert.deepEqual(settleSkills(null, game(), cardFor), REFUSAL, "no run, no crash");
  const frozenRun = mk();
  Object.freeze(frozenRun); // only player is mutated; a frozen wrapper still settles
  settleSkills(frozenRun, game(), cardFor);
  assert.equal(frozenRun.player.loadout.xp.dream_shake, 5);
});

test("non-record reborn/player/report refuse without mutating or fabricating a settlement", () => {
  for (const bad of ["x", 42, true, []]) assert.deepEqual(settleSkills(bad, game(), cardFor), REFUSAL, String(bad));
  for (const player of [undefined, null, "x", 42, []]) {
    assert.deepEqual(settleSkills({ player }, game(), cardFor), REFUSAL, `player ${String(player)}`);
  }
  for (const report of ["y", 42, true, []]) {
    const r = mk();
    const before = structuredClone(r);
    assert.deepEqual(settleSkills(r, report, cardFor), REFUSAL, `report ${String(report)}`);
    assert.deepEqual(r, before, "a corrupt report settles nothing and touches nothing");
  }
  assert.deepEqual(settleSkills(bomb({}, "player"), game(), cardFor), REFUSAL, "throwing player getter");
});

test("corrupt options never enable the skill tree; null options are no options", () => {
  const r = mk();
  assert.deepEqual(settleSkills(r, game(), cardFor, null).prepRefunded, []);
  assert.equal(r.player.loadout.xp.dream_shake, 5, "null options still settle the game");
  for (const options of [{ skillTree: "false" }, { skillTree: 1 }, "skillTree", 42]) {
    const s = mk();
    const out = settleSkills(s, game(), cardFor, options);
    assert.deepEqual([out.prepRefunded, out.prepReady], [[], []], JSON.stringify(options));
    assert.equal(s.player.skillTree, undefined, "the tree ledger is never created by a corrupt flag");
  }
});

test("a corrupt study is no study: no boost, no relaxed awakening bar, no throw", () => {
  for (const study of [
    "practice", 42, [], { kind: "practice" }, { kind: "practice", skillId: 123 },
    { kind: "practice", skillId: "__proto__" }, { kind: "practice", skillId: { toString: () => "dream_shake" } },
    { kind: "learn", skillId: null }, { kind: "bogus", skillId: "dream_shake" },
  ]) {
    const r = mk();
    settleSkills(r, game({ study }), cardFor);
    assert.equal(r.player.loadout.xp.dream_shake, 5, `unboosted for ${JSON.stringify(study)}`);
  }
  const r = mk();
  settleSkills(r, bomb(game(), "study"), cardFor);
  assert.equal(r.player.loadout.xp.dream_shake, 5, "throwing study getter is no study");
});

test("throwing report getters are isolated per field, never a crash or fabricated XP", () => {
  const noId = mk();
  settleSkills(noId, bomb(game(), "gameId"), cardFor);
  assert.deepEqual(noId.player.loadout.xp, {}, "no readable game key: no XP, and nothing to double-settle");
  const noLine = mk();
  const out = settleSkills(noLine, bomb(game(), "line"), cardFor);
  assert.deepEqual(out.awakened, []);
  assert.deepEqual(noLine.player.loadout.xp, {}, "no readable line: no usage, no XP");
});

test("a missing/throwing/non-record card refuses before any mutation", () => {
  for (const badCardFor of [null, undefined, "card", () => { throw new Error("boom"); }, () => "nope", () => null, () => []]) {
    const r = mk();
    const before = structuredClone(r);
    assert.deepEqual(settleSkills(r, game(), badCardFor), REFUSAL);
    assert.deepEqual(r, before, "nothing settled, nothing touched");
  }
  // A card builder that only fails AFTER the awakening step falls back to the
  // first card instead of throwing mid-settlement with the save half-written.
  const r = mk();
  let calls = 0;
  const flaky = () => { calls += 1; if (calls > 1) throw new Error("boom"); return { ...CARD }; };
  const out = settleSkills(r, game(), flaky, { skillTree: true });
  assert.deepEqual(out.awakened, []);
  assert.equal(r.player.loadout.xp.dream_shake, 5, "the game still settles once");
});

test("an unwritable player refuses up front instead of throwing mid-settlement", () => {
  const frozen = mk();
  Object.freeze(frozen.player);
  assert.deepEqual(settleSkills(frozen, game(), cardFor), REFUSAL);
  const sealed = mk();
  delete sealed.player.awakening;
  Object.seal(sealed.player);
  assert.deepEqual(settleSkills(sealed, game(), cardFor), REFUSAL, "sealed with no awakening slot");
  const readonly = mk();
  Object.defineProperty(readonly.player, "loadout", { value: readonly.player.loadout, writable: false, enumerable: true });
  const before = structuredClone(readonly.player.awakening);
  assert.deepEqual(settleSkills(readonly, game(), cardFor), REFUSAL);
  assert.deepEqual(readonly.player.awakening, before, "no partial awakening write before the loadout write fails");
});
