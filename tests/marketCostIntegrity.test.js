// B259 (B258 finding 1): a corrupted/imported save can persist a shelf or
// scout offer whose cost is negative or non-numeric, or a gold balance that
// is not a finite number. `gold < cost` is then false for every comparison,
// so the purchase went through: negative cost minted coins, non-numeric
// cost/gold turned the balance into NaN and bricked the run's economy.
// Normal generation always writes a finite positive cost, so refusing
// anything else changes no legitimate price.
import test from "node:test";
import assert from "node:assert/strict";
import { buySkillOffer } from "../js/engine/skillShopPurchase.js";
import { chargeScoutPack } from "../js/engine/careerEconomy.js";
import { listBuyableSkillPacks } from "../js/data/skills.js";

const skillId = listBuyableSkillPacks()[0].id;
const careerWith = (gold, cost) => ({
  kind: "career",
  gold,
  skillShop: [{ id: skillId, name: "x", cost }],
  skillInventory: [],
});

test("buySkillOffer: a negative persisted cost cannot mint gold", () => {
  const career = careerWith(100, -50);
  const res = buySkillOffer(career, skillId);
  assert.equal(res.ok, false);
  assert.equal(career.gold, 100);
  assert.equal(career.skillInventory.length, 0);
  assert.equal(career.skillShop.length, 1, "offer stays on the shelf, nothing silently removed");
});

test("buySkillOffer: a non-numeric persisted cost cannot brick gold to NaN", () => {
  for (const cost of ["abc", {}, [], Infinity]) {
    const career = careerWith(100000, cost);
    const res = buySkillOffer(career, skillId);
    assert.equal(res.ok, false, String(cost));
    assert.equal(career.gold, 100000, String(cost));
    assert.equal(career.skillInventory.length, 0, String(cost));
  }
});

test("buySkillOffer: a non-finite gold balance cannot buy", () => {
  for (const gold of ["abc", Infinity, {}]) {
    const career = careerWith(gold, 50);
    const res = buySkillOffer(career, skillId);
    assert.equal(res.ok, false, String(gold));
    assert.deepEqual(career.gold, gold, "balance untouched, not overwritten");
    assert.equal(career.skillInventory.length, 0, String(gold));
  }
});

test("buySkillOffer: missing/zero cost keeps the legacy default price, normal buy unchanged", () => {
  for (const cost of [undefined, null, 0, NaN]) {
    const career = careerWith(1000, cost);
    const res = buySkillOffer(career, skillId);
    assert.equal(res.ok, true, String(cost));
    assert.equal(res.cost, 99, String(cost));
    assert.equal(career.gold, 901, String(cost));
  }
  const career = careerWith(1000, 50);
  assert.equal(buySkillOffer(career, skillId).ok, true);
  assert.equal(career.gold, 950);
});

test("chargeScoutPack: a negative persisted cost cannot mint gold (career or duel)", () => {
  const career = { kind: "career", gold: 100, scoutOffer: { cost: -80, bought: false } };
  assert.equal(chargeScoutPack(career).ok, false);
  assert.equal(career.gold, 100);
  assert.equal(career.scoutOffer.bought, false);
  assert.equal(career.scoutActive === true, false);

  const duel = { kind: "duel", goldA: 100, goldB: 100, scoutOffer: { cost: -80, bought: false } };
  assert.equal(chargeScoutPack(duel, "A").ok, false);
  assert.equal(duel.goldA, 100);
  assert.equal(duel.goldB, 100);
  assert.equal(duel.scoutOffer.bought, false);
});

test("chargeScoutPack: non-numeric cost or non-finite gold cannot brick the balance", () => {
  for (const cost of ["abc", {}, Infinity]) {
    const c = { kind: "career", gold: 100000, scoutOffer: { cost, bought: false } };
    assert.equal(chargeScoutPack(c).ok, false, String(cost));
    assert.equal(c.gold, 100000, String(cost));
    assert.equal(c.scoutOffer.bought, false, String(cost));
  }
  for (const gold of [NaN, "abc", Infinity]) {
    const c = { kind: "career", gold, scoutOffer: { cost: 80, bought: false } };
    assert.equal(chargeScoutPack(c).ok, false, String(gold));
    assert.equal(c.scoutOffer.bought, false, String(gold));
  }
  const duel = { kind: "duel", goldA: NaN, goldB: 900, scoutOffer: { cost: 80, bought: false } };
  assert.equal(chargeScoutPack(duel, "A").ok, false);
  assert.equal(duel.goldB, 900);
});

test("chargeScoutPack: missing/zero cost keeps the legacy floor price, normal charge unchanged", () => {
  for (const cost of [undefined, null, 0, NaN]) {
    const c = { kind: "career", gold: 500, scoutOffer: { cost, bought: false } };
    const res = chargeScoutPack(c);
    assert.equal(res.ok, true, String(cost));
    assert.equal(c.gold, 500 - res.cost, String(cost));
    assert.ok(res.cost > 0, String(cost));
  }
  const c = { kind: "career", gold: 500, scoutOffer: { cost: 80, bought: false } };
  assert.deepEqual(chargeScoutPack(c), { ok: true, cost: 80, buyer: null });
  assert.equal(c.gold, 420);
});
