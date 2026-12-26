// B414: corrupt-input guards for shooterType + clutchRole + skillShopPurchase.
// Coerced ratings/aggression must not fabricate a shooter/handler/role, prototype
// keys must not fabricate a delivery mode or a purchasable skill, and a corrupt
// shelf/offer/career must refuse with an existing shape instead of throwing or
// charging gold for a fabricated inventory entry. Valid inputs are unchanged.
import test from "node:test";
import assert from "node:assert/strict";
import { isFloorShooter, isMidHandler, kickOutDamp } from "../js/engine/shooterType.js";
import { classifyClutchRole, deliveryOf } from "../js/engine/clutchRole.js";
import { buySkillOffer } from "../js/engine/skillShopPurchase.js";
import { SKILL_PACKS, listBuyableSkillPacks } from "../js/data/skills.js";

const skillId = listBuyableSkillPacks()[0].id;
const duoId = Object.values(SKILL_PACKS).find((s) => s.duo).id;
const careerWith = (offers, gold = 1000) => ({ kind: "career", gold, skillShop: offers, skillInventory: [] });
const boom = () => { throw new Error("boom"); };

test("anchor: valid shooter/handler/damp/role/delivery/purchase unchanged", () => {
  assert.equal(isFloorShooter({ threeTend: 50, three: 80 }), true);
  assert.equal(isFloorShooter({ threeTend: 10, three: 40, offenseStyle: "post" }), false);
  assert.equal(isFloorShooter({ orders: { action: "spot" } }), true);
  assert.equal(isFloorShooter(null), false);
  assert.equal(isMidHandler({ mid: 75 }), true);
  assert.equal(isMidHandler({ mid: 50, midTend: 40 }), false);
  assert.equal(kickOutDamp({ threeTend: 10 }), 0.18);
  assert.equal(kickOutDamp({ threeTend: 25 }), 0.45);
  assert.equal(kickOutDamp({ threeTend: 50 }), 1);
  assert.equal(kickOutDamp(null), 1);
  assert.equal(classifyClutchRole({ handle: 90, offDribble: 90 }), "creator");
  assert.equal(classifyClutchRole({ pass: 80 }, 0.22), "playmaker");
  assert.equal(classifyClutchRole(null), "role_player");
  assert.equal(deliveryOf("post"), "entry");
  const c = careerWith([{ id: skillId, name: "x", cost: 50 }]);
  assert.equal(buySkillOffer(c, skillId).ok, true);
  assert.equal(c.gold, 950);
  assert.deepEqual(c.skillInventory.map((x) => x.id), [skillId]);
  assert.equal(c.skillShop.length, 0);
});

test("shooterType: coerced ratings do not fabricate a shooter or handler", () => {
  for (const bad of ["42", true, [42], { valueOf: () => 42 }, { toString: () => "42" }]) {
    assert.equal(isFloorShooter({ threeTend: bad, three: 80 }), false, String(bad));
  }
  for (const bad of ["65", [65], { valueOf: () => 65 }]) {
    assert.equal(isFloorShooter({ threeTend: 50, three: bad }), false, String(bad));
  }
  assert.equal(isFloorShooter({ threeTend: Infinity, three: Infinity }), false);
  assert.equal(isFloorShooter({ threeTend: NaN, three: NaN }), false);
  for (const bad of ["70", [70], { valueOf: () => 70 }, Infinity]) {
    assert.equal(isMidHandler({ mid: bad }), false, String(bad));
    assert.equal(isMidHandler({ midTend: bad === Infinity ? Infinity : "55" }), false);
  }
  // a real style/order still counts even when the ratings are corrupt
  assert.equal(isFloorShooter({ threeTend: "x", offenseStyle: "spot" }), true);
  assert.equal(isMidHandler({ mid: "x", offenseStyle: "midiso" }), true);
});

test("shooterType: corrupt threeTend damps like a missing one; getters/non-records never throw", () => {
  for (const bad of ["10", false, [], [10], { valueOf: () => 10 }, NaN, Infinity, null]) {
    assert.equal(kickOutDamp({ threeTend: bad }), 1, String(bad));
  }
  assert.equal(kickOutDamp({ threeTend: "x", offenseStyle: "post" }), 0.18, "real post style still damps");
  for (const p of ["x", 42, true, [], [1, 2]]) {
    assert.equal(isFloorShooter(p), false);
    assert.equal(isMidHandler(p), false);
    assert.equal(kickOutDamp(p), 1);
  }
  const evil = { get threeTend() { boom(); }, get three() { boom(); }, get mid() { boom(); }, get offenseStyle() { boom(); }, get orders() { boom(); } };
  assert.equal(isFloorShooter(evil), false);
  assert.equal(isMidHandler(evil), false);
  assert.equal(kickOutDamp(evil), 1);
  assert.equal(isFloorShooter({ orders: { get action() { boom(); }, attack: "perimeter" } }), true, "one bad order field does not hide the other");
  assert.equal(isFloorShooter({ orders: "spot" }), false);
});

test("clutchRole: coerced ratings/aggression do not fabricate a role", () => {
  assert.equal(classifyClutchRole({ paint: "80", threeTend: "10" }), "role_player");
  assert.equal(classifyClutchRole({ paint: 90, threeTend: "10" }), "role_player", "corrupt tendency reads as the missing 30");
  assert.equal(classifyClutchRole({ handle: "80", offDribble: "80" }), "role_player");
  assert.equal(classifyClutchRole({ handle: Infinity, offDribble: Infinity }), "role_player");
  assert.equal(classifyClutchRole({ catchShoot: "75", threeTend: "35" }), "role_player");
  for (const bad of ["0.3", null, false, [], { valueOf: () => 0.3 }, NaN, Infinity, -1, 2]) {
    assert.equal(classifyClutchRole({ pass: 80 }, bad), "role_player", String(bad));
  }
  assert.equal(classifyClutchRole({ pass: "70" }, 0.22), "role_player");
  assert.equal(classifyClutchRole({ offenseStyle: "post", paint: "x" }), "post", "real style still counts");
});

test("clutchRole: getters/non-records never throw; deliveryOf is own-key only", () => {
  for (const p of ["x", 42, true, []]) assert.equal(classifyClutchRole(p), "role_player");
  const evil = { get offenseStyle() { boom(); }, get paint() { boom(); }, get handle() { boom(); }, get pass() { boom(); }, get catchShoot() { boom(); } };
  assert.equal(classifyClutchRole(evil, 0.22), "role_player");
  for (const role of ["constructor", "__proto__", "toString", "hasOwnProperty", { toString: () => "post" }, ["post"], null, undefined, 42]) {
    assert.equal(deliveryOf(role), "off_ball", String(role));
  }
  assert.equal(deliveryOf("creator"), "on_ball");
  assert.equal(deliveryOf("role_player"), "off_ball");
});

test("skillShopPurchase: corrupt options/given offer degrade to the shelf, never fabricate", () => {
  for (const opts of [null, "x", 42, [], { get offer() { boom(); } }]) {
    const c = careerWith([{ id: skillId, name: "x", cost: 50 }]);
    assert.equal(buySkillOffer(c, skillId, opts).ok, true, "corrupt options read as no given offer");
    assert.equal(c.gold, 950);
  }
  for (const given of ["x", 42, true, []]) {
    const c = careerWith([]);
    const res = buySkillOffer(c, skillId, { offer: given });
    assert.equal(res.ok, false, String(given));
    assert.equal(res.reason, "not-on-shelf");
    assert.equal(c.gold, 1000);
    assert.equal(c.skillInventory.length, 0);
  }
});

test("skillShopPurchase: prototype/unknown/mismatched ids are not purchasable skills", () => {
  for (const id of ["constructor", "__proto__", "toString", "not_a_real_skill"]) {
    const c = careerWith([{ id, name: "x", cost: 10 }]);
    const res = buySkillOffer(c, id);
    assert.equal(res.ok, false, id);
    assert.equal(c.gold, 1000, id);
    assert.equal(c.skillInventory.length, 0, id);
  }
  // a given offer for a DIFFERENT skill (here a duo) cannot ride an innocent id
  const c = careerWith([]);
  const res = buySkillOffer(c, skillId, { offer: { id: duoId, name: "d", cost: 10 } });
  assert.equal(res.ok, false);
  assert.equal(c.gold, 1000);
  assert.equal(c.skillInventory.length, 0);
  for (const id of [42, null, undefined, "", { toString: () => skillId }, [skillId]]) {
    const c2 = careerWith([{ id: skillId, name: "x", cost: 10 }]);
    assert.equal(buySkillOffer(c2, id).ok, false, String(id));
    assert.equal(c2.gold, 1000);
  }
});

test("skillShopPurchase: corrupt shelf/career shapes refuse or skip, never throw", () => {
  for (const shop of ["abc", 42, { find: () => ({ id: skillId, cost: 1 }) }, true]) {
    const c = careerWith(shop);
    const res = buySkillOffer(c, skillId);
    assert.equal(res.ok, false);
    assert.equal(res.reason, "not-on-shelf");
    assert.equal(c.gold, 1000);
  }
  const mixed = careerWith([null, "x", 42, { get id() { boom(); } }, { id: skillId, name: "x", cost: 50 }]);
  assert.equal(buySkillOffer(mixed, skillId).ok, true, "corrupt shelf entries are skipped, the real offer still sells");
  assert.equal(mixed.skillShop.length, 4, "corrupt entries are kept, not silently deleted");
  for (const career of [null, "career", 42, [], { kind: "duel" }, { get kind() { boom(); } }]) {
    assert.deepEqual(buySkillOffer(career, skillId), { ok: false, reason: "no-career" });
  }
  const badGold = careerWith([{ id: skillId, cost: 50 }]);
  Object.defineProperty(badGold, "gold", { get: boom });
  assert.equal(buySkillOffer(badGold, skillId).reason, "bad-gold");
});

test("skillShopPurchase: throwing offer fields and frozen career never half-charge", () => {
  const c = careerWith([]);
  const evil = { id: skillId, cost: 50, get name() { boom(); }, get desc() { boom(); } };
  const res = buySkillOffer(c, skillId, { offer: evil });
  assert.equal(res.ok, true, "unreadable display fields degrade to missing, like a legacy offer");
  assert.equal(c.gold, 950);
  assert.equal(c.skillInventory[0].id, skillId);
  assert.equal(c.skillInventory[0].name, undefined);

  const frozen = Object.freeze(careerWith([{ id: skillId, name: "x", cost: 50 }]));
  const res2 = buySkillOffer(frozen, skillId);
  assert.equal(res2.ok, false);
  assert.equal(frozen.gold, 1000);
  assert.equal(frozen.skillInventory.length, 0);
  assert.equal(frozen.skillShop.length, 1);

  const frozenInv = careerWith([{ id: skillId, name: "x", cost: 50 }]);
  frozenInv.skillInventory = Object.freeze([]);
  const res3 = buySkillOffer(frozenInv, skillId);
  assert.equal(res3.ok, false);
  assert.equal(frozenInv.gold, 1000, "gold rolled back when the inventory push cannot land");
  assert.equal(frozenInv.skillShop.length, 1, "offer stays on the shelf");
});
