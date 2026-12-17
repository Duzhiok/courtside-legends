// Academy D1: training equipment (owner ruling 2026-12-15). Equipment buys SPEED, never a higher ceiling:
// base 2 slots + at most 2 bays, sessions at most 20% shorter, and XP / price / growth budget / match strength untouched.
import test from "node:test";
import assert from "node:assert/strict";
import { createMemoryStorage } from "./helpers/memoryStorage.js";

globalThis.localStorage = createMemoryStorage();

const camp = await import("../js/data/trainingCamp.js");
const rules = await import("../js/data/trainingRules.js");
const equip = await import("../js/data/trainingEquipment.js");
const { equipmentHtml, slotsHtml } = await import("../js/ui/trainingView.js");
const { academyCounts } = await import("../js/engine/academy3d/academyActivities.js");

const HOUR = 3600 * 1000;
const T0 = Date.UTC(2026, 10, 24, 22, 0);
const noSave = () => {};
const card = (id) => ({
  id, bref: id, season: 2000, name: id, team: "DEN", pos: "SF", age: 27, heightCm: 201,
  ovr2k: 72, ratingSource: "anchor", skills: [], speed: 70, strength: 65, stamina: 70, block: 60,
  three: 70, mid: 62, paint: 62, pass: 65, iq: 65, rebound: 55, defense: 60, steal: 55, scoring: 65, clutch: 60,
  intangibles: { winningImpact: 70, ceiling: 60, systemAdapt: 60, composure: 55, chemistryMagnet: 55 },
});
const POOL = Array.from({ length: 8 }, (_, i) => card(`c${i}`));
const opts = (now, extra = {}) => ({ now, pool: POOL, save: noSave, ...extra });
const account = (gold = 20000, owned) => ({ id: "acc-1", playerIds: POOL.map((p) => p.id), cardMods: {}, gold, ...(owned ? { academy: { equipment: owned } } : {}) });
const shoot = (playerId, durationId = "fullDay") => ({ playerId, campId: "shooting", attr: "three", durationId });
const ALL = Object.keys(rules.EQUIPMENT);

test("no equipment: exactly the shipped numbers (2 slots, full duration), old saves without the field included", () => {
  const acc = account();
  assert.equal("academy" in acc, false);
  assert.deepEqual(equip.equipmentEffect(acc), { extraSlots: 0, timeCut: 0 });
  assert.equal(camp.slotCount(acc), 2);
  assert.equal(equip.sessionMs(acc, "fullDay"), 24 * HOUR);
  assert.equal(camp.startTraining(acc, shoot("c0"), opts(T0)).completesAt, T0 + 24 * HOUR);
  assert.deepEqual(equip.ownedEquipment({ academy: { equipment: "garbage" } }), []);
  assert.deepEqual(equip.ownedEquipment(null), []);
});

test("every item together lands exactly on the caps: 4 slots, 20% shorter", () => {
  const acc = account(0, ALL);
  assert.deepEqual(equip.equipmentEffect(acc), { extraSlots: rules.MAX_EXTRA_SLOTS, timeCut: rules.MAX_TIME_CUT });
  assert.equal(camp.slotCount(acc), 4);
  assert.equal(equip.sessionMs(acc, "fullDay"), 24 * HOUR * 0.8);
  assert.equal(equip.sessionMs(acc, "elite"), 7 * 24 * HOUR * 0.8);
});

test("a hand-edited or duplicated save buys nothing extra: repeats and unknown ids are ignored", () => {
  const forged = { academy: { equipment: [...ALL, ...ALL, "bay3", "pace9", "xpBoost", ...ALL] } };
  assert.deepEqual(equip.equipmentEffect(forged), { extraSlots: 2, timeCut: 0.2 });
  assert.deepEqual(equip.ownedEquipment(forged), ALL);
  // and the table itself can't hide an over-cap: every item combined stays within the unified caps
  const slots = ALL.filter((id) => rules.EQUIPMENT[id].kind === "slot").length;
  const cut = ALL.reduce((sum, id) => sum + (rules.EQUIPMENT[id].cut || 0), 0);
  assert.ok(slots <= rules.MAX_EXTRA_SLOTS && cut <= rules.MAX_TIME_CUT + 1e-9);
  assert.ok(ALL.every((id) => ["slot", "time"].includes(rules.EQUIPMENT[id].kind)), "only speed items exist in v1: no xp / discount kind");
});

test("buy: spends the price once, installs, and refuses repeat / missing prerequisite / broke / unknown without charging", () => {
  const acc = account(1000);
  let saves = 0;
  const save = () => { saves += 1; };
  assert.throws(() => equip.buyEquipment(acc, "bay2", { save }), /需要先拥有/); // needs bay1
  assert.throws(() => equip.buyEquipment(acc, "nope", { save }), /没有这件器材/);
  assert.equal(acc.gold, 1000);
  assert.equal(saves, 0);
  assert.deepEqual(equip.buyEquipment(acc, "bay1", { save }), { id: "bay1", price: rules.EQUIPMENT.bay1.price });
  assert.equal(acc.gold, 1000 - rules.EQUIPMENT.bay1.price);
  assert.equal(saves, 1);
  assert.throws(() => equip.buyEquipment(acc, "bay1", { save }), /已经拥有/); // repeat purchase
  assert.equal(acc.gold, 1000 - rules.EQUIPMENT.bay1.price, "a refused repeat costs nothing");
  assert.throws(() => equip.buyEquipment(acc, "bay2", { save }), /金币不足/); // owns bay1 but cannot pay for bay2
  assert.equal(saves, 1);
  assert.equal(camp.slotCount(acc), 3);
});

test("slots: a third camp only starts with a bay, and the fifth never starts", () => {
  const plain = account();
  camp.startTraining(plain, shoot("c0"), opts(T0));
  camp.startTraining(plain, shoot("c1"), opts(T0));
  assert.throws(() => camp.startTraining(plain, shoot("c2"), opts(T0)), /训练位已满/);

  const full = account(20000, ALL);
  for (let i = 0; i < 4; i += 1) camp.startTraining(full, shoot(`c${i}`), opts(T0));
  assert.throws(() => camp.startTraining(full, shoot("c4"), opts(T0)), /训练位已满/);
  assert.equal(camp.trainingState(full).sessions.length, 4);
});

test("a running session is frozen: buying afterwards does not move its end time; the next session gets the faster time", () => {
  const acc = account();
  const first = camp.startTraining(acc, shoot("c0"), opts(T0));
  equip.buyEquipment(acc, "pace1", { save: noSave });
  equip.buyEquipment(acc, "pace2", { save: noSave });
  assert.equal(camp.trainingState(acc).sessions[0].completesAt, first.completesAt);
  assert.equal(first.completesAt, T0 + 24 * HOUR);
  const second = camp.startTraining(acc, shoot("c1"), opts(T0));
  assert.equal(second.completesAt, T0 + 24 * HOUR * 0.8);
  assert.equal(camp.sessionStatus(second, T0 + 20 * HOUR), "ready");
  assert.equal(camp.sessionStatus(first, T0 + 20 * HOUR), "active");
});

test("equipment changes ONLY time: same price, same XP, same growth as without it, and no card or ceiling moves", () => {
  const bare = account(5000);
  const geared = account(5000, ALL);
  const a = camp.startTraining(bare, shoot("c0"), opts(T0));
  const b = camp.startTraining(geared, shoot("c0"), opts(T0));
  assert.equal(b.cost, a.cost);
  assert.equal(b.xp, a.xp);
  assert.equal(b.skillChance, a.skillChance);
  assert.equal(b.seed, a.seed, "the roll is seeded from the choice, not from the equipment");
  assert.equal(geared.gold, bare.gold, "same gold spent");
  const done = T0 + 24 * HOUR;
  const ra = camp.claimTraining(bare, a.id, opts(done));
  const rb = camp.claimTraining(geared, b.id, opts(done));
  assert.deepEqual({ ...rb, claimedAt: 0 }, { ...ra, claimedAt: 0 });
  assert.deepEqual(geared.cardMods, bare.cardMods);
  assert.deepEqual(camp.trainingInfo(geared, "c0", POOL).budget, camp.trainingInfo(bare, "c0", POOL).budget);
});

test("save round trip: owned equipment survives JSON, so slots and time are restored; ownership is not retroactive to a bare account", () => {
  const acc = account(5000);
  equip.buyEquipment(acc, "bay1", { save: noSave });
  equip.buyEquipment(acc, "pace1", { save: noSave });
  const restored = JSON.parse(JSON.stringify(acc));
  assert.equal(camp.slotCount(restored), 3);
  assert.equal(equip.sessionMs(restored, "regular"), Math.round(8 * HOUR * 0.9));
  assert.deepEqual(equip.ownedEquipment(restored), ["bay1", "pace1"]);
  assert.equal(camp.slotCount(account()), 2);
});

test("equipment does not touch equipment-free shop data: buying never lowers a duration price or raises xp", () => {
  const before = JSON.stringify(rules.DURATIONS);
  const acc = account(20000);
  for (const id of ALL) equip.buyEquipment(acc, id, { save: noSave });
  assert.equal(JSON.stringify(rules.DURATIONS), before);
});

test("screen: the shop lists what you own and why a buy is refused; the slot row grows with bays; the academy header counts them", () => {
  const ctx = { now: T0, pool: POOL, lang: "en" };
  const broke = account(100);
  const html = equipmentHtml(broke, ctx);
  assert.match(html, /Extra training bay I/);
  assert.match(html, /Not enough gold/);
  assert.match(html, /Needs &quot;Extra training bay I&quot; first/);
  assert.match(html, /slots \+0\/2, time -0%\/20%/);

  const rich = account(20000, ["bay1"]);
  const shop = equipmentHtml(rich, ctx);
  assert.match(shop, /Installed/);
  assert.equal((slotsHtml(rich, ctx).match(/tc-slot empty/g) || []).length, 3);
  assert.equal(academyCounts(rich, T0).slots, 3);
  assert.equal(academyCounts(account(), T0).slots, 2);
});

test("the caps bind where the effect is read: a future table edit with a third bay / 40% of time cuts is still clamped", () => {
  rules.EQUIPMENT.bay3 = { kind: "slot", price: 1, needs: "bay2" };
  rules.EQUIPMENT.pace3 = { kind: "time", cut: 0.3, price: 1 };
  try {
    const acc = { academy: { equipment: [...ALL, "bay3", "pace3"] } };
    assert.deepEqual(equip.ownedEquipment(acc), [...ALL, "bay3", "pace3"], "fixture: the extra items really are owned");
    assert.deepEqual(equip.equipmentEffect(acc), { extraSlots: rules.MAX_EXTRA_SLOTS, timeCut: rules.MAX_TIME_CUT });
    assert.equal(equip.slotsFor(acc), 4);
    assert.equal(equip.sessionMs(acc, "fullDay"), 24 * HOUR * 0.8);
  } finally {
    delete rules.EQUIPMENT.bay3;
    delete rules.EQUIPMENT.pace3;
  }
});
