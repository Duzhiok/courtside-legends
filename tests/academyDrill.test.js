// Academy AC5-B: the partner drill's data layer. No UI yet: these pin the rules the UI will sit on (time-linear price and value, no farming,
// both halves or nothing, exact units in Academy data and whole numbers in the ledger, no XP, no growth-budget use).
import test from "node:test";
import assert from "node:assert/strict";
import { createMemoryStorage } from "./helpers/memoryStorage.js";

globalThis.localStorage = createMemoryStorage();

const camp = await import("../js/data/trainingCamp.js");
const drill = await import("../js/data/academyDrill.js");
const relationshipsApi = await import("../js/career/careerRelationships.js");
const { relationshipsOf, personById } = relationshipsApi;

const HOUR = 3600 * 1000;
const T0 = Date.UTC(2026, 11, 21, 12, 0);
const noSave = () => {};

const card = (id, over = {}) => ({
  id, bref: id, season: 2000, name: id, team: "DEN", pos: "SF", age: 27, heightCm: 201, ovr2k: 72, ratingSource: "anchor", skills: [],
  speed: 70, strength: 65, stamina: 70, block: 60, three: 70, mid: 62, paint: 62, pass: 65, iq: 65, rebound: 55, defense: 60, steal: 55,
  scoring: 65, clutch: 60, intangibles: { winningImpact: 70, ceiling: 60, systemAdapt: 60, composure: 55, chemistryMagnet: 55 }, ...over,
});
const POOL = [...Array.from({ length: 8 }, (_, i) => card(`c${i}`)), card("c0-later", { bref: "c0", season: 2005 })];
const opts = (now, extra = {}) => ({ now, pool: POOL, save: noSave, ...extra });
const account = (gold = 5000, academy) => ({ id: "acc-d", playerIds: POOL.map((p) => p.id), cardMods: {}, gold, ...(academy ? { academy } : {}) });
const withBays = () => account(5000, { equipment: ["bay1", "bay2"] }); // 4 slots
const go = (acc, a, b, durationId, now) => drill.startDrill(acc, { aCardId: a, bCardId: b, durationId }, opts(now));
const claim = (acc, pairId, now) => drill.claimDrill(acc, pairId, opts(now));
const ledger = (acc) => relationshipsOf(acc).filter((r) => r.source === "academy");

test("1. price is linear in real time: any length costs the same per hour; the pair pays twice; nothing but gold and two slots is spent", () => {
  const acc = account();
  assert.deepEqual(["warmup", "regular", "fullDay", "intensive", "elite"].map((d) => drill.drillCost(acc, d)), [3, 10, 30, 90, 210]);
  const before = JSON.stringify(acc.cardMods);
  const { sessions } = go(acc, "c0", "c1", "fullDay", T0);
  assert.equal(acc.gold, 5000 - 60);
  assert.equal(sessions.length, 2);
  for (const s of sessions) {
    assert.equal(s.kind, "drill");
    assert.equal(s.xp, 0);
    assert.equal(s.skill, null);
    assert.equal(s.completesAt, T0 + 24 * HOUR);
  }
  assert.equal(JSON.stringify(acc.cardMods), before, "no growth record touched");
  assert.equal(camp.isInTraining(acc, "c0"), true, "the shared guard sees both cards as busy");
  assert.equal(camp.isInTraining(acc, "c1"), true);
});

test("2. equipment that shortens sessions shortens the drill and its price in step (value per gold unchanged)", () => {
  const acc = account(5000, { equipment: ["pace1", "pace2"] }); // -20% time
  const { sessions } = go(acc, "c0", "c1", "fullDay", T0);
  assert.equal(sessions[0].completesAt - T0, 24 * HOUR * 0.8);
  assert.equal(drill.drillCost(acc, "fullDay"), 24);
  assert.equal(5000 - acc.gold, 48);
});

test("3. refusals: same card, same person (another season), not owned, already training, not two free slots, broke, bad length", () => {
  const acc = account();
  const ask = (a, b, d = "fullDay") => () => go(acc, a, b, d, T0);
  assert.throws(ask("c0", "c0"), /两名不同/);
  assert.throws(ask("c0", "c0-later"), /同一个人/);
  assert.throws(ask("c0", "ghost"), /永久拥有/);
  assert.throws(ask("c0", "c1", "nope"), /时长无效/);
  camp.startTraining(acc, { playerId: "c2", campId: "shooting", attr: "three", durationId: "warmup" }, opts(T0));
  assert.throws(ask("c2", "c3"), /已经在训练/);
  assert.throws(ask("c0", "c1"), /两个空闲训练位/, "2 base slots, 1 busy: a drill needs 2 free");
  const poor = withBays();
  poor.gold = 59;
  assert.throws(() => go(poor, "c0", "c1", "fullDay", T0), /金币不足/);
  assert.equal(poor.gold, 59, "a refusal charges nothing");
});

test("4. claim needs the drill to be finished, then pays out once: one ledger record tagged academy, both people recorded, strength matches the exact units", () => {
  const acc = account();
  const { pairId } = go(acc, "c0", "c1", "fullDay", T0);
  assert.throws(() => claim(acc, pairId, T0 + 23 * HOUR), /还没完成/);
  assert.equal(ledger(acc).length, 0, "nothing recorded before the claim");
  const r = claim(acc, pairId, T0 + 24 * HOUR);
  assert.equal(r.units, 1);
  assert.equal(r.strength, Math.floor(drill.strengthAt(1)));
  assert.equal(r.strength, 24);
  const rels = ledger(acc);
  assert.equal(rels.length, 1);
  assert.equal(rels[0].kind, "teammate");
  assert.equal(rels[0].strength, 24);
  assert.ok(personById(acc, "c0") && personById(acc, "c1"));
  assert.equal(camp.trainingState(acc).sessions.length, 0, "both halves are gone");
  assert.equal(camp.trainingState(acc).log.length, 0, "a drill leaves no XP log line");
  assert.throws(() => claim(acc, pairId, T0 + 25 * HOUR), /不存在/, "a second claim is refused, never counted");
  assert.equal(ledger(acc)[0].strength, 24);
  assert.equal(drill.pairInfo(acc, "c1", "c0", POOL).units, 1, "the pair is the same in either order");
});

test("5. NO FARMING: twelve 2-hour drills in a day are worth exactly one full-day drill, not twelve claims", () => {
  const farm = account();
  let t = T0;
  for (let i = 0; i < 12; i++) {
    const { pairId } = go(farm, "c0", "c1", "warmup", t);
    t += 2 * HOUR;
    claim(farm, pairId, t);
  }
  const once = account();
  claim(once, go(once, "c0", "c1", "fullDay", T0).pairId, T0 + 24 * HOUR);
  const f = drill.pairInfo(farm, "c0", "c1", POOL);
  const o = drill.pairInfo(once, "c0", "c1", POOL);
  assert.ok(Math.abs(f.units - 1) < 1e-9);
  assert.equal(f.strength, o.strength);
  assert.equal(ledger(farm)[0].strength, ledger(once)[0].strength);
  assert.ok(5000 - farm.gold > 5000 - once.gold, "and the farmer paid more for the same bond");
});

test("6. the ledger's rounding trap is closed: one 2-hour drill is worth 0.08 of a unit and moves the strength by nothing", () => {
  const acc = account();
  const { pairId } = go(acc, "c0", "c1", "warmup", T0);
  const r = claim(acc, pairId, T0 + 2 * HOUR);
  assert.equal(r.delta, 0, "a rounded +0.5 would have paid +1, a 12x bonus");
  assert.equal(ledger(acc)[0].strength, 20);
  assert.equal(ledger(acc)[0].history.length, 0, "no history line for a no-op");
  assert.ok(Math.abs(drill.pairInfo(acc, "c0", "c1", POOL).units - 1 / 12) < 1e-9, "the exact units are kept in Academy data");
});

test("7. units accumulate across drills and the bond grows with the curve: friends after 5 units, close after 16, never past 100", () => {
  const acc = withBays();
  let t = T0;
  const seen = [];
  for (let i = 0; i < 20; i++) {
    const { pairId } = go(acc, "c0", "c1", "fullDay", t);
    t += 24 * HOUR;
    seen.push(claim(acc, pairId, t));
  }
  assert.equal(seen[3].tier, "acquaintance");
  assert.equal(seen[4].tier, "friends");
  assert.equal(seen[14].tier, "friends");
  assert.equal(seen[15].tier, "close");
  assert.ok(seen.every((r, i) => i === 0 || r.strength >= seen[i - 1].strength));
  assert.ok(seen.at(-1).strength <= 100);
  assert.equal(ledger(acc).length, 1, "one relationship for the pair, however many drills");
  const gains = seen.map((r, i) => r.strength - (i ? seen[i - 1].strength : 20));
  assert.ok(gains[0] >= gains.at(-1), "each unit buys less as the bond grows");
});

test("8. a drill is the SAME strength curve for everyone: strengthAt is pure, starts at 20 and is monotone", () => {
  assert.equal(drill.strengthAt(0), 20);
  assert.equal(drill.strengthAt(-3), 20);
  assert.equal(drill.strengthAt(Number.NaN), 20);
  let prev = 0;
  for (let u = 0; u <= 60; u += 0.5) { const s = drill.strengthAt(u); assert.ok(s >= prev && s <= 100); prev = s; }
  assert.ok(drill.strengthAt(5) >= 40 && drill.strengthAt(4) < 40);
  assert.ok(drill.strengthAt(16) >= 70 && drill.strengthAt(15) < 70);
});

test("9. cancel: both halves refunded by progress through the camp's own ladder, nothing recorded; a finished drill must be claimed", () => {
  const acc = account();
  const { pairId } = go(acc, "c0", "c1", "fullDay", T0);
  const r = drill.cancelDrill(acc, pairId, opts(T0 + 1 * HOUR)); // <5% in: full refund
  assert.equal(r.refund, 60);
  assert.equal(acc.gold, 5000);
  assert.equal(camp.trainingState(acc).sessions.length, 0);
  assert.equal(ledger(acc).length, 0);
  const late = account();
  const d = go(late, "c0", "c1", "fullDay", T0);
  assert.equal(drill.cancelDrill(late, d.pairId, opts(T0 + 13 * HOUR)).refund, 0, "past half: nothing back, like a camp");
  const done = account();
  const e = go(done, "c0", "c1", "warmup", T0);
  assert.throws(() => drill.cancelDrill(done, e.pairId, opts(T0 + 3 * HOUR)), /只能领取/);
  assert.throws(() => drill.cancelDrill(done, "dr-0-x-y", opts(T0)), /不存在/);
});

test("10. half a drill can never be claimed or cancelled through the camp's own door (it would orphan its partner)", () => {
  const acc = account();
  const { sessions } = go(acc, "c0", "c1", "warmup", T0);
  assert.throws(() => camp.claimTraining(acc, sessions[0].id, opts(T0 + 3 * HOUR)), /搭档练习/);
  assert.throws(() => camp.cancelTraining(acc, sessions[0].id, opts(T0 + HOUR)), /搭档练习/);
  assert.equal(camp.trainingState(acc).sessions.length, 2, "both halves still there");
  assert.equal(acc.gold, 5000 - 6, "and no refund was handed out");
});

test("11. isolation and old saves: no card growth, no Career/Reborn record, and an account with no academy field works", () => {
  const acc = account();
  const old = { id: "old", playerIds: ["c0", "c1"], gold: 500 }; // no cardMods, no academy, no training
  assert.doesNotThrow(() => drill.pairInfo(old, "c0", "c1", POOL));
  claim(acc, go(acc, "c0", "c1", "fullDay", T0).pairId, T0 + 24 * HOUR);
  assert.deepEqual(acc.cardMods, {}, "no attribute, XP or skill progress");
  const all = relationshipsOf(acc);
  assert.ok(all.every((r) => r.source === "academy" && r.kind === "teammate"));
  assert.ok(all.every((r) => r.aId !== "reborn-self" && r.bId !== "reborn-self"));
  assert.ok(acc.academy.pairs["c0::c1"].claims === 1);
  assert.deepEqual(Object.keys(acc.academy), ["pairs"], "only Academy's own record was added");
  const eq = account(5000, { equipment: ["bay1"] });
  claim(eq, go(eq, "c0", "c1", "warmup", T0).pairId, T0 + 2 * HOUR);
  assert.deepEqual(eq.academy.equipment, ["bay1"], "owned equipment survives the write");
});

test("12. a relationship someone else owns is never overwritten: Academy keeps its own units and leaves the other record alone", () => {
  const { addRelationship } = relationshipsApi;
  const acc = account();
  addRelationship(acc, { aId: "c0", bId: "c1", kind: "teammate", strength: 90, source: "someone-else" });
  const r = claim(acc, go(acc, "c0", "c1", "fullDay", T0).pairId, T0 + 24 * HOUR);
  const rel = relationshipsOf(acc).find((x) => x.kind === "teammate");
  assert.equal(rel.strength, 90, "the other writer's strength is untouched");
  assert.equal(rel.source, "someone-else");
  assert.equal(r.delta, 0);
  assert.equal(drill.pairInfo(acc, "c0", "c1", POOL).units, 1, "Academy's own count still advances");
});
