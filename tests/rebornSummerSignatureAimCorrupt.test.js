/**
 * B386: corrupt-input guards for js/reborn/summerGain.js, signature.js and aim.js.
 * Valid inputs stay byte-identical; corrupt inputs fall back to the existing
 * default/empty/no-record shape and never fabricate a gain, a fired signature
 * or an aim state.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { summerBoostGain } from "../js/reborn/summerGain.js";
import { SIGNATURE_BUDGET, autoFires, signaturesLeft, signaturesOf } from "../js/reborn/signature.js";
import { aimBlocker, aimable, buyAim } from "../js/reborn/aim.js";
import { createRebornFromChoice } from "../js/ui/reborn/creation.js";
import { newSpec } from "../js/ui/reborn/customBuilder.js";

const ROWS = JSON.parse(readFileSync(new URL("../js/data/roster.json", import.meta.url), "utf8")).players;
const hero = () => {
  const r = createRebornFromChoice({ seed: "sb-20", rows: ROWS, choice: { startYear: 2001, destiny: "custom", spec: { ...newSpec({ archetype: "allround", origin: "rookie" }), name: "SB-20", age: 20 } } });
  r.player.fragments = { balance: 40 };
  r.player.seasonLog = Array.from({ length: 82 }, (_, g) => ({ year: r.player.seasonYear, game: g + 1, min: 28, pts: 14, reb: 5, ast: 3, stl: 1, blk: 0.5, gs: 10, ...((g + 1) % 4 === 0 ? { trained: true } : {}) }));
  return r;
};
const OPTS = { year: 2001, players: ROWS };
const focused = (balance = 9) => ({ player: { training: { week: 3 }, fragments: { balance } } });

test("anchor: valid gain, signature and aim reads are unchanged", () => {
  assert.deepEqual(summerBoostGain(hero(), OPTS), { points: 1, steps: 1 });
  const frozen = hero();
  Object.freeze(frozen);
  Object.freeze(frozen.player);
  assert.deepEqual(summerBoostGain(frozen, OPTS), { points: 1, steps: 1 });
  assert.equal(autoFires({ margin: 0.25, quarter: 2, left: 1 }), true);
  assert.equal(autoFires({ margin: 0.1, quarter: 2, left: 1 }), false);
  assert.equal(autoFires({ margin: 0.1, quarter: 4, left: 1 }), true);
  assert.equal(autoFires({ margin: 0.9, quarter: 1, left: 0 }), false);
  assert.equal(autoFires(), false);
  assert.deepEqual(signaturesOf({ skills: ["dream_shake", "glove", "dream_shake"] }), ["dream_shake"]);
  assert.equal(signaturesLeft({ activeSignatureUses: 1 }), SIGNATURE_BUDGET - 1);
  assert.equal(aimBlocker(focused(), 3, {}, "no_such_skill"), "unknown");
  assert.equal(aimBlocker(focused(), 4, {}, "no_such_skill"), "no-focus");
  assert.deepEqual(aimable(null, null), []);
});

test("autoFires: corrupt margin/quarter/left never fabricate a fired move", () => {
  assert.equal(autoFires(null), false);
  assert.equal(autoFires("fire"), false);
  assert.equal(autoFires(Object.assign([], { margin: 0.5, quarter: 1, left: 1 })), false, "an array is not the options record");
  for (const margin of ["0.5", true, Infinity, NaN, null, {}]) assert.equal(autoFires({ margin, quarter: 1, left: 1 }), false, `margin ${String(margin)}`);
  for (const left of ["2", true, Infinity, NaN, null]) assert.equal(autoFires({ margin: 0.5, quarter: 1, left }), false, `left ${String(left)}`);
  // A corrupt quarter must not borrow the late-game margin.
  for (const quarter of ["4", true, Infinity, NaN, null]) assert.equal(autoFires({ margin: 0.1, quarter, left: 1 }), false, `quarter ${String(quarter)}`);
  assert.equal(autoFires({ get margin() { throw new Error("boom"); }, quarter: 1, left: 1 }), false);
});

test("signaturesOf/signaturesLeft: non-record card/sim and throwing getters read as empty/fresh", () => {
  assert.deepEqual(signaturesOf(Object.assign([], { skills: ["dream_shake"] })), []);
  assert.deepEqual(signaturesOf({ get skills() { throw new Error("boom"); } }), []);
  const skills = ["dream_shake"];
  Object.defineProperty(skills, "1", { get() { throw new Error("boom"); } });
  skills.length = 2;
  assert.deepEqual(signaturesOf({ skills }), []);
  assert.equal(signaturesLeft(Object.assign([], { activeSignatureUses: 1 })), SIGNATURE_BUDGET);
  assert.equal(signaturesLeft({ get activeSignatureUses() { throw new Error("boom"); } }), SIGNATURE_BUDGET);
  assert.equal(signaturesLeft({ activeSignatureUses: true }), SIGNATURE_BUDGET);
});

test("summerBoostGain: non-record reborn/player and corrupt identity read as no summer, never throw", () => {
  assert.equal(summerBoostGain(Object.assign([], { player: {} }), OPTS), null);
  assert.equal(summerBoostGain({ player: [] }, OPTS), null);
  assert.equal(summerBoostGain({ player: "x" }, OPTS), null);
  assert.equal(summerBoostGain({ get player() { throw new Error("boom"); } }, OPTS), null);
  const noIdentity = hero();
  delete noIdentity.identity;
  assert.equal(summerBoostGain(noIdentity, OPTS), null);
  const badIdentity = hero();
  badIdentity.identity = "x";
  assert.equal(summerBoostGain(badIdentity, OPTS), null);
});

test("summerBoostGain: uncloneable state and corrupt options never throw or fabricate a gain", () => {
  const withFn = hero();
  withFn.player.fn = () => 1;
  assert.equal(summerBoostGain(withFn, OPTS), null);
  assert.deepEqual(summerBoostGain(hero(), null), summerBoostGain(hero(), {}));
  assert.deepEqual(summerBoostGain(hero(), "x"), summerBoostGain(hero(), {}));
  assert.deepEqual(summerBoostGain(hero(), { year: "2001", players: ROWS }), summerBoostGain(hero(), { players: ROWS }));
  assert.deepEqual(summerBoostGain(hero(), { year: 2001, players: "x" }), summerBoostGain(hero(), { year: 2001 }));
});

test("aim: prototype-key and non-string skill ids are unknown, never a fabricated state", () => {
  for (const id of ["__proto__", "constructor", "toString", "hasOwnProperty", 42, null, {}]) {
    assert.equal(aimBlocker(focused(), 3, {}, id), "unknown", String(id));
    assert.throws(() => buyAim(focused(), 3, {}, id), /aim unavailable: unknown/);
  }
  assert.equal(aimBlocker(focused(), 4, {}, "__proto__"), "no-focus", "the slot blocker still comes first");
});

test("aimable/aimBlocker: a card whose reads throw yields empty/unknown, never a throw", () => {
  const card = { get age() { throw new Error("boom"); } };
  assert.deepEqual(aimable(hero(), card), []);
  assert.equal(aimBlocker(focused(), 3, card, "bully_step"), "unknown");
});
