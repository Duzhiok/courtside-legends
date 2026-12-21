// Academy D4: the facility detail panel shows the REAL Training Camp state (sessions made by the real startTraining, fixed clock), shares the base-wide
// slots instead of inventing per-camp capacity, shows only installed equipment's real effect, and settles nothing itself.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createMemoryStorage } from "./helpers/memoryStorage.js";

globalThis.localStorage = createMemoryStorage();

const camp = await import("../js/data/trainingCamp.js");
const rules = await import("../js/data/trainingRules.js");
const { PLAYERS } = await import("../js/data/players.js");
const { facilityDetail, facilityHtml, tickFacility } = await import("../js/ui/academyFacility.js");

const HOUR = 3600 * 1000;
const T0 = Date.UTC(2026, 10, 24, 22, 0);
const noSave = () => {};
const card = (id) => ({
  id, bref: id, season: 2000, name: `Player ${id}`, team: "DEN", pos: "SF", age: 27, heightCm: 201,
  ovr2k: 72, ratingSource: "anchor", skills: [], speed: 70, strength: 65, stamina: 70, block: 60,
  three: 70, mid: 62, paint: 62, pass: 65, iq: 65, rebound: 55, defense: 60, steal: 55, scoring: 65, clutch: 60,
  intangibles: { winningImpact: 70, ceiling: 60, systemAdapt: 60, composure: 55, chemistryMagnet: 55 },
});
const POOL = Array.from({ length: 8 }, (_, i) => card(`c${i}`));
const account = (owned) => ({ id: "acc-1", playerIds: POOL.map((p) => p.id), cardMods: {}, gold: 50000, ...(owned ? { academy: { equipment: owned } } : {}) });
const ALL = Object.keys(rules.EQUIPMENT);
const start = (acc, playerId, campId, attr, durationId = "fullDay", now = T0) => camp.startTraining(acc, { playerId, campId, attr, durationId }, { now, pool: POOL, save: noSave });
const detail = (acc, area, now = T0, lang = "zh") => facilityDetail(acc, area, { now, pool: POOL, lang });

test("1. an empty camp: no rows, the base's two slots free, nothing invented, a way to schedule", () => {
  const d = detail(account(), "shooting");
  assert.deepEqual(d.rows, []);
  assert.deepEqual(d.slots, { total: 2, used: 0, free: 2 });
  const html = facilityHtml(d, "zh");
  assert.match(html, /现在没人在这里训练/);
  assert.match(html, /data-fac-camp="shooting"/);
  assert.match(html, /全基地器材：还没有安装/);
  assert.doesNotMatch(html, /训练位 \+0/, "nothing installed: no effect numbers");
  assert.doesNotMatch(html, /data-fac-claim/);
});

test("2. one running session: who, what, progress, time left and the real reward (the session's own xp, previewGain's real rating gain)", () => {
  const acc = account();
  const s = start(acc, "c0", "shooting", "three");
  const half = T0 + 12 * HOUR;
  const row = detail(acc, "shooting", half).rows[0];
  assert.equal(row.sessionId, s.id);
  assert.equal(row.name, "Player c0");
  assert.equal(row.what, "三分");
  assert.equal(row.ready, false);
  assert.equal(row.progress, 0.5);
  assert.equal(row.leftMs, 12 * HOUR);
  const gain = camp.previewGain(acc, "c0", "three", s.xp, POOL);
  assert.ok(row.reward.includes(`+${rules.DURATIONS.fullDay.xp} 经验`), row.reward);
  assert.equal(/预计属性 \+(\d+)/.exec(row.reward)?.[1] ?? "0", String(gain), "the shown gain is the engine's, not an estimate of the panel's");
  const html = facilityHtml(detail(acc, "shooting", half), "zh");
  assert.match(html, /50% · 剩余 12h 00m/);
  assert.doesNotMatch(html, /data-fac-claim/, "a running session cannot be claimed");
});

test("3. the slots are base-wide: every camp panel shows the same 'used/total', never a capacity per camp", () => {
  const acc = account();
  start(acc, "c0", "shooting", "three");
  start(acc, "c1", "inside", "paint");
  const seen = ["shooting", "playmaking", "defense", "inside", "ready", "dorm"].map((a) => detail(acc, a).slots);
  for (const s of seen) assert.deepEqual(s, { total: 2, used: 2, free: 0 });
  const html = facilityHtml(detail(acc, "playmaking"), "zh");
  assert.match(html, /全基地训练位 2\/2（四个训练营共用，空闲 0）/);
  assert.match(html, /训练位已满/);
  assert.doesNotMatch(html, /data-fac-camp/, "no schedule button while every slot is busy");
  assert.match(facilityHtml(detail(acc, "playmaking", T0, "en"), "en"), /Base training slots 2\/2 \(shared by all four camps, 0 free\)/);
});

test("4. four people in one camp (full equipment) and several camps at once: each panel lists only its own camp", () => {
  const acc = account(ALL);
  assert.equal(camp.slotCount(acc), 4);
  start(acc, "c0", "inside", "paint");
  start(acc, "c1", "inside", "rebound");
  start(acc, "c2", "inside", "strength");
  start(acc, "c3", "shooting", "mid");
  const inside = detail(acc, "inside");
  assert.deepEqual(inside.rows.map((r) => r.name), ["Player c0", "Player c1", "Player c2"]);
  assert.deepEqual(detail(acc, "shooting").rows.map((r) => r.name), ["Player c3"]);
  assert.deepEqual(detail(acc, "defense").rows, []);
  assert.deepEqual(inside.slots, { total: 4, used: 4, free: 0 });
  // equipment shortens the session: the row's time left is the frozen session's, not a recomputation
  assert.equal(inside.rows[0].leftMs, 24 * HOUR * 0.8);
});

test("5. the claim spot lists exactly the finished sessions (any camp) with a claim button; running ones are not claimable", () => {
  const acc = account();
  const done = start(acc, "c0", "shooting", "three", "warmup");
  const running = start(acc, "c1", "defense", "defense", "fullDay");
  const later = T0 + 3 * HOUR;
  const d = detail(acc, "ready", later);
  assert.deepEqual(d.rows.map((r) => r.sessionId), [done.id]);
  const html = facilityHtml(d, "zh");
  assert.match(html, new RegExp(`data-fac-claim="${done.id}"`));
  assert.doesNotMatch(html, new RegExp(running.id));
  assert.match(html, /训练完成 · 奖励一直为你保留/);
  // the camp the finished session belongs to offers the same claim, and a camp with only a running session does not
  assert.match(facilityHtml(detail(acc, "shooting", later), "zh"), /data-fac-claim/);
  assert.doesNotMatch(facilityHtml(detail(acc, "defense", later), "zh"), /data-fac-claim/);
  assert.match(facilityHtml(detail(account(), "ready"), "zh"), /没有待领取的训练/);
});

test("6. equipment: only the installed items of the catalog, with the effect they really have; unknown ids and repeats are ignored", () => {
  const acc = account(["pace1", "bogus", "pace1", "bay1"]);
  const eq = detail(acc, "dorm").equipment;
  assert.deepEqual(eq.items.map((i) => i.id), ["bay1", "pace1"], "shop order, each once");
  assert.equal(eq.extraSlots, 1);
  assert.equal(eq.timeCut, 0.1);
  const html = facilityHtml(detail(acc, "inside"), "zh");
  assert.match(html, /录像分析室（训练时间 −10%）/);
  assert.match(html, /训练位 \+1\/2，训练时间 −10%\/20%/);
  assert.doesNotMatch(html, /恢复理疗室/, "an item that is not installed is not shown as having an effect");
  assert.doesNotMatch(html, /bogus/);
});

test("7. old saves (no academy field, no training field) and no tap yet: no throw, the shipped two slots, a plain hint", () => {
  const old = { id: "old", playerIds: POOL.map((p) => p.id), cardMods: {}, gold: 0 };
  for (const area of [null, "dorm", "ready", "shooting", "playmaking", "defense", "inside"]) {
    const d = detail(old, area);
    assert.equal(d.slots.total, 2);
    assert.ok(typeof facilityHtml(d, "zh") === "string");
    assert.ok(typeof facilityHtml(d, "en") === "string");
  }
  assert.match(facilityHtml(detail(old, null), "en"), /Tap a facility or a player/);
});

test("8. the dorm lists the real idle residents (the base draws at most 8); one who is training is not in it", () => {
  const synthetic = Array.from({ length: 10 }, (_, i) => card(`d${i}`));
  PLAYERS.push(...synthetic);
  try {
    const acc = { id: "real", playerIds: synthetic.map((c) => c.id), cardMods: {}, gold: 5000 };
    const before = facilityDetail(acc, "dorm", { now: T0 });
    assert.equal(before.idle.length, 8);
    assert.match(facilityHtml(before, "zh"), /基地里最多显示 8 名球员/);
    const first = before.idle[0];
    camp.startTraining(acc, { playerId: first.cardId, campId: "shooting", attr: "three", durationId: "warmup" }, { now: T0, save: noSave });
    const after = facilityDetail(acc, "dorm", { now: T0 });
    assert.ok(!after.idle.some((r) => r.cardId === first.cardId), "a trainee has left the dorm list");
    assert.equal(after.idle.length, 7, "the trainee is still one of the 8 people the base draws, now at his camp");
    const html = facilityHtml(after, "zh");
    assert.match(html, /data-fac-schedule="d/);
    assert.doesNotMatch(html, new RegExp(`data-fac-schedule="${first.cardId}"`));
    assert.match(facilityHtml(facilityDetail({ id: "e", playerIds: [], cardMods: {}, gold: 0 }, "dorm"), "en"), /The dorm is empty/);
  } finally {
    PLAYERS.splice(PLAYERS.length - synthetic.length, synthetic.length);
  }
});

test("9. the live tick moves only the countdown text of running sessions (no re-render, so a click is never lost)", () => {
  const acc = account();
  const s = start(acc, "c0", "shooting", "three");
  const el = { dataset: { facEta: s.id }, textContent: "" };
  const panel = { querySelectorAll: () => [el] };
  tickFacility(panel, acc, { now: T0 + 6 * HOUR, lang: "zh" });
  assert.equal(el.textContent, "25% · 剩余 18h 00m");
  tickFacility(panel, acc, { now: T0 + 6 * HOUR, lang: "en" });
  assert.equal(el.textContent, "25% · left 18h 00m");
  tickFacility(null, acc); // no panel yet: no throw
});

test("10. contract: the panel module has no way to start, claim, cancel, charge or save (its buttons only call the Training Center)", () => {
  const src = readFileSync(new URL("../js/ui/academyFacility.js", import.meta.url), "utf8");
  const imported = src.match(/import \{([^}]*)\} from "\.\.\/data\/trainingCamp\.js"/)[1].split(",").map((s) => s.trim());
  assert.deepEqual(imported.sort(), ["previewGain", "sessionProgress", "sessionStatus", "slotCount", "trainingState"]);
  assert.doesNotMatch(src, /saveAccount|claimTraining|startTraining|cancelTraining|buyEquipment|\.gold\b|localStorage/);
});
