/**
 * B204 Task 3: one answer to "can he have this skill?" — `skillAccess`. It adds no rule of its own; it asks the tree gate, the card's
 * retention rule and `canUnlock` a second time about the same card with every rating at its ceiling. So the tests pin the ANSWER
 * (seven states), and above all that it never disagrees with `canUnlock` about what can be bought today.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { SKILL_TREE } from "../js/data/skillTree.js";
import { ACCESS, PERMANENT_ACCESS, atCeilings, canUnlock, reachablePoints, skillAccess } from "../js/reborn/skillTree.js";
import { createAwakeningState } from "../js/career/player/signatureAwakening.js";

/** Strong enough to hold every node (same body as tests/skillTree.test.js). */
const ATHLETE = {
  skills: [], age: 22, heightCm: 211, speed: 80, stamina: 85, steal: 65, block: 80, strength: 88,
  paint: 72, mid: 68, three: 70, pass: 70, defense: 70, rebound: 72, handle: 70, offDribble: 70,
  intangibles: { motor: 75 },
};
const card = (over = {}) => ({ ...ATHLETE, ...over });
const reborn = (balance = 20) => ({ player: { seasonYear: 1997, fragments: { balance, history: [] }, awakening: createAwakeningState(1997), loadout: { equipped: [] } } });
const access = (c, id, balance) => skillAccess(reborn(balance), c, id);

test("an unknown id is null, an owned skill is owned", () => {
  assert.equal(access(card(), "not_a_skill"), null);
  assert.equal(access(card({ skills: ["teardrop"] }), "teardrop").state, ACCESS.OWNED);
});

test("a hero who meets every line today can buy it NOW; being short of fragments is a note, not a different state", () => {
  assert.deepEqual(access(card(), "bully_step").state, ACCESS.NOW);
  assert.equal(access(card(), "bully_step").reasons.length, 0);
  const broke = access(card(), "bully_step", 0);
  assert.equal(broke.state, ACCESS.NOW);
  assert.equal(broke.note, "short");
});

test("FUTURE: too slow today but his speed ceiling reaches the line, and the answer says by how much", () => {
  const slow = card({ speed: 55, stamina: 70, ceilings: { speed: 80, stamina: 85 } });
  assert.equal(canUnlock(reborn(), slow, "rim_rush"), "retain"); // what the screen used to say: just "no"
  const a = access(slow, "rim_rush");
  assert.equal(a.state, ACCESS.FUTURE);
  const speed = a.reasons.find((r) => r.key === "speed");
  assert.deepEqual([speed.have, speed.need], [55, 70]);
});

test("POTENTIAL: the same hero whose ceiling stops below the line will never get there", () => {
  const capped = card({ speed: 55, stamina: 70, ceilings: { speed: 60, stamina: 85 } });
  const a = access(capped, "rim_rush");
  assert.equal(a.state, ACCESS.POTENTIAL);
  assert.ok(PERMANENT_ACCESS.has(a.state));
  assert.ok(a.reasons.some((r) => r.key === "speed" && r.need === 70));
});

test("a rating with no ceiling on the card (a historical player) is capped at 99, the cap development itself uses", () => {
  const historical = card({ speed: 55, stamina: 70 });
  assert.equal(historical.ceilings, undefined);
  assert.equal(access(historical, "rim_rush").state, ACCESS.FUTURE);
  assert.equal(atCeilings(historical).speed, 99);
});

test("BODY: past the age limit no training helps, however high the ceilings", () => {
  const old = card({ age: 38, ceilings: { speed: 99, strength: 99, stamina: 99, block: 99 } });
  const a = access(old, "poster_slam");
  assert.equal(a.state, ACCESS.BODY);
  assert.ok(a.reasons.some((r) => r.key === "age"));
});

test("PREREQUISITE: able to hold it, but a link of the chain is missing: says which link, and what he will face after", () => {
  const a = access(card(), "mountain_slam");
  assert.equal(a.state, ACCESS.PREREQUISITE);
  assert.equal(a.missing, "bully_step");
  assert.equal(a.then, ACCESS.NOW);
  assert.equal(access(card({ skills: ["bully_step"] }), "mountain_slam").state, ACCESS.NOW);
});

test("a permanent state up the chain is the node's state too: nothing behind a link he can never hold is reachable", () => {
  // poster_slam needs mountain_slam (strength 84); this hero tops out at strength 70 although he meets poster_slam's own lines.
  const weak = card({ strength: 60, ceilings: { strength: 70 } });
  const a = access(weak, "poster_slam");
  assert.equal(a.state, ACCESS.POTENTIAL);
  assert.equal(a.via, "mountain_slam");
  assert.deepEqual(a.reasons[0], { key: "chain", skillId: "mountain_slam" });
  // the same chain for a hero who CAN grow into it is merely a prerequisite
  assert.equal(access(card({ strength: 60, ceilings: { strength: 90 } }), "poster_slam").state, ACCESS.PREREQUISITE);
});

test("a node that is permanent for him says so even while its prerequisite is also missing: no point sending him to train the first link", () => {
  // mountain_slam needs strength 84; he tops out at 70, and has not bought bully_step either: the honest answer is the permanent one.
  const a = access(card({ strength: 60, ceilings: { strength: 70 } }), "mountain_slam");
  assert.equal(a.state, ACCESS.POTENTIAL);
  assert.equal(a.missing, undefined);
  assert.ok(a.reasons.some((r) => r.key === "strength" && r.need === 84));
});

test("REALISTIC: a rating with no ceiling is not 'future' for ever; what he can gain is the game's own budget to the skill's age limit", () => {
  // rim_rush: speed 70 (age limit 37, horizon 33). No ceilings on any of these cards, so only the budget decides.
  assert.equal(access(card({ age: 20, speed: 68, ceilings: undefined }), "rim_rush").state, ACCESS.FUTURE);
  assert.equal(access(card({ age: 20, speed: 33, ceilings: undefined }), "rim_rush").state, ACCESS.FUTURE, "a 20-year-old has years of budget: 37 points are within it");
  assert.equal(access(card({ age: 28, speed: 33, ceilings: undefined }), "rim_rush").state, ACCESS.POTENTIAL, "a 28-year-old has about 20 points left to the limit");
  assert.equal(access(card({ age: 31, speed: 50, ceilings: undefined }), "rim_rush").state, ACCESS.POTENTIAL);
  assert.equal(access(card({ age: 31, speed: 66, ceilings: undefined }), "rim_rush").state, ACCESS.FUTURE);
});

test("reachablePoints: the development budget to the age limit, all of it as if it went to the ratings he has to raise, split across them", () => {
  const young = card({ age: 20 });
  const one = reachablePoints(young, "rim_rush", ["speed"]);
  assert.ok(one > 100 && one < 200, `all of a 20-year-old's budget to one rating: ${one}`);
  assert.equal(reachablePoints(young, "rim_rush", ["speed", "strength"]), one / 2);
  assert.ok(reachablePoints(card({ age: 30 }), "rim_rush", ["speed"]) < 20, "a veteran has almost no budget left");
  assert.equal(reachablePoints(card({ age: 40 }), "rim_rush", ["speed"]), 0, "past the age limit nothing is left");
});

test("atCeilings with a gain stops at the gain, with `only` touches nothing else", () => {
  const c = card({ speed: 50, strength: 50, ceilings: { speed: 90, strength: 90 } });
  const g = atCeilings(c, { gain: 10, only: ["speed"] });
  assert.deepEqual([g.speed, g.strength], [60, 50]);
  assert.equal(atCeilings(c, { gain: 100 }).speed, 90, "never past the ceiling");
});

test("atCeilings only ever raises a rating, and leaves age and height alone", () => {
  const c = card({ speed: 90, strength: 50, age: 31, ceilings: { speed: 70, strength: 77 } });
  const g = atCeilings(c);
  assert.equal(g.speed, 90, "a rating above its ceiling is never pulled down");
  assert.equal(g.strength, 77);
  assert.deepEqual([g.age, g.heightCm], [31, 211]);
  assert.equal(c.strength, 50, "the input is not mutated");
});

test("the derived ratings a gate reads follow the raised ones: stepback (handle / off-dribble) is reachable for a hero whose three-point ceiling is high", () => {
  // stepback is gated on handle or off-dribble, neither trainable on its own; both come from ratings that are
  const c = card({ age: 20, three: 40, mid: 40, scoring: 40, pass: 40, speed: 60, handle: 40, offDribble: 40, ceilings: { three: 90, mid: 90, scoring: 90, pass: 90, speed: 80 } });
  assert.ok(atCeilings(c, { only: ["three", "mid"] }).offDribble > c.offDribble, "off-dribble follows three and mid");
  assert.notEqual(access(c, "stepback").state, ACCESS.POTENTIAL);
});

test("INVARIANT: it says NOW exactly when canUnlock lets the purchase through (prerequisites owned), on 400 random cards x every node", () => {
  let seed = 7;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  const pick = (lo, hi) => Math.round(lo + rnd() * (hi - lo));
  let now = 0;
  let future = 0;
  let permanent = 0;
  for (let i = 0; i < 400; i++) {
    const c = card({
      age: pick(19, 38), heightCm: pick(185, 220), speed: pick(35, 90), stamina: pick(40, 90), steal: pick(30, 80), block: pick(25, 90), strength: pick(35, 95),
      paint: pick(40, 90), mid: pick(40, 90), three: pick(35, 90), pass: pick(35, 90), rebound: pick(40, 90), handle: pick(40, 85), offDribble: pick(40, 85),
      intangibles: { motor: pick(40, 90) },
      ceilings: rnd() < 0.5 ? undefined : { speed: pick(50, 95), strength: pick(50, 99), stamina: pick(50, 95), block: pick(30, 95), steal: pick(40, 90), paint: pick(50, 99), mid: pick(50, 99), three: pick(50, 99), pass: pick(50, 99), rebound: pick(50, 99) },
    });
    for (const node of SKILL_TREE) {
      // own every earlier link so the prerequisite never decides; judge the node itself
      const ancestors = [];
      for (let up = node.requires; up; up = SKILL_TREE.find((n) => n.id === up)?.requires) ancestors.push(up);
      const c2 = { ...c, skills: ancestors };
      const a = skillAccess(reborn(99), c2, node.id);
      const blocker = canUnlock(reborn(99), c2, node.id);
      const buyable = blocker === null;
      assert.equal(a.state === ACCESS.NOW, buyable, `${node.id} i=${i}: access ${a.state} vs canUnlock ${blocker}`);
      if (!buyable && blocker !== "slots-full") assert.notEqual(a.state, ACCESS.NOW);
      now += a.state === ACCESS.NOW;
      future += a.state === ACCESS.FUTURE;
      permanent += PERMANENT_ACCESS.has(a.state);
    }
  }
  // the sample must exercise all three outcomes, or the invariant proves nothing
  assert.ok(now > 200 && future > 200 && permanent > 200, `now ${now}, future ${future}, permanent ${permanent}`);
});
