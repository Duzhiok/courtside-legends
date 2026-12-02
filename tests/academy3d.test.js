import test from "node:test";
import assert from "node:assert/strict";
import { createMemoryStorage } from "./helpers/memoryStorage.js";

globalThis.localStorage = createMemoryStorage();

const { installRealCards, realCards } = await import("./helpers/realGame.js");
const { overall } = await import("../js/data/players.js");
const { bestAttr, startTraining, trainingState, slotCount } = await import("../js/data/trainingCamp.js");
const A = await import("../js/engine/academy3d/academyActivities.js");
const { visibleLabels, pixelRatioFor, shouldRender } = await import("../js/engine/academy3d/academyScene.js");

const STARS = ["curryst01", "jordami01", "jamesle01", "duncati01", "onealsh01", "bryanko01", "johnsma02", "birdla01", "olajuha01", "garneke01"];
installRealCards(...STARS);
const peak = (bref) => realCards(bref).sort((a, b) => overall(b) - overall(a))[0];
const acct = (extra = {}) => ({ id: "acc-a3d", playerIds: STARS.map((b) => peak(b).id), cardMods: {}, gold: 5000, ...extra });
const noSave = { save: () => {} };

test("lookKey: a training session is drawn as its camp; unknown activities fall back to idle", () => {
  assert.equal(A.lookKey({ activity: "train", camp: "defense" }), "defense");
  assert.equal(A.lookKey({ activity: "train", camp: "nope" }), "shooting");
  assert.equal(A.lookKey({ activity: "sleep" }), "sleep");
  assert.equal(A.lookKey({ activity: "party" }), "idle");
  for (const k of [...A.ACTIVITIES.filter((a) => a !== "train"), ...A.CAMPS]) assert.ok(A.ACTIVITY_LOOK[k] && A.SPOTS[k], k);
});

test("layoutResidents: deterministic spots, one per resident, overflow steps aside instead of stacking", () => {
  const rs = Array.from({ length: 5 }, (_, i) => ({ cardId: `c${i}`, activity: "rest" }));
  const a = A.layoutResidents(rs);
  const b = A.layoutResidents(rs);
  assert.deepEqual(a.map((p) => p.spot), b.map((p) => p.spot));
  const keys = new Set(a.map((p) => `${p.spot.x.toFixed(2)},${p.spot.z.toFixed(2)}`));
  assert.equal(keys.size, 5);
  assert.ok(a.every((p) => p.look.room === "dorm"));
  assert.equal(A.layoutResidents([{ cardId: "t", activity: "train", camp: "inside" }])[0].look.room, "training");
});

test("activityLine / timeLeft: only real facts — camp + real time left, or the plain activity", () => {
  const now = 1_000_000;
  assert.equal(A.timeLeft(now + (3 * 3600 + 24 * 60) * 1000, now), "3:24");
  assert.equal(A.timeLeft(now + 95_000, now), "1:35");
  assert.equal(A.timeLeft(now - 5, now), "0:00");
  assert.equal(A.timeLeft(undefined, now), "");
  assert.equal(A.activityLine({ activity: "train", camp: "shooting", endsAt: now + 3600e3 }, now), "投篮训练 · 剩 1:00");
  assert.equal(A.activityLine({ activity: "train", camp: "defense", endsAt: now + 60e3 }, now, "en"), "Defense · 1:00 left");
  assert.equal(A.activityLine({ activity: "ready" }, now), "训练完成 · 待领取");
  assert.equal(A.activityLine({ activity: "rest" }, now, "en"), "Resting");
});

test("labelName: short names whole, long ones by surname", () => {
  assert.equal(A.labelName("Tim Duncan"), "Tim Duncan");
  assert.equal(A.labelName("Shai Gilgeous-Alexander"), "Gilgeous-Alexander");
  assert.equal(A.labelName("Giannis Antetokounmpo"), "Antetokounmpo");
  assert.equal(A.labelName("Gary Payton II Long"), "Long");
});

test("residentsFromAccount: real sessions drive train / ready with the real camp and end time; everyone else is idle (free to schedule)", () => {
  const a = acct();
  const now = Date.now();
  const go = (i, campId, durationId, at) => startTraining(a, { playerId: a.playerIds[i], campId, attr: bestAttr(a, a.playerIds[i], campId), durationId }, { now: at, ...noSave });
  go(0, "shooting", "regular", now);
  go(1, "defense", "warmup", now - 3 * 3600e3);
  const rs = A.residentsFromAccount(a, now);
  const t = rs.find((r) => r.cardId === a.playerIds[0]);
  const d = rs.find((r) => r.cardId === a.playerIds[1]);
  assert.equal(t.activity, "train");
  assert.equal(t.camp, "shooting");
  assert.equal(t.endsAt, now + 8 * 3600e3);
  assert.equal(d.activity, "ready");
  assert.equal(rs.length, 8, "at most 8 drawn");
  assert.equal(rs.filter((r) => r.activity === "idle").length, 6);
  assert.ok(rs.every((r) => ["train", "ready", "idle"].includes(r.activity)), "only real states: nobody sleeps or rests without a record");
  assert.equal(t.sessionId, trainingState(a).sessions.find((s) => s.playerId === t.cardId).id);
  const c = A.academyCounts(a, now);
  assert.deepEqual(c, { training: 1, ready: 1, idle: STARS.length - 2, slots: slotCount(), freeSlots: slotCount() - 2 });
  assert.deepEqual(A.academyCounts(null), { training: 0, ready: 0, idle: 0, slots: 0, freeSlots: 0 });
  assert.equal(new Set(rs.map((r) => r.personId)).size, rs.length, "one card per person");
  assert.ok(rs.every((r) => r.heightCm > 150), "real heights for the figures");
  assert.deepEqual(A.residentsFromAccount(null), []);
});

test("visibleLabels: the more important label wins an overlap; separate labels all show", () => {
  const items = [
    { id: "rest", x: 100, y: 100, w: 80, h: 24, priority: 1 },
    { id: "train", x: 110, y: 104, w: 80, h: 24, priority: 3 },
    { id: "far", x: 400, y: 100, w: 80, h: 24, priority: 0 },
  ];
  assert.deepEqual([...visibleLabels(items)].sort(), ["far", "train"]);
});

test("pixelRatioFor / shouldRender: phones cap at 1.5x, desktops at 2x; no drawing while hidden or scrolled away", () => {
  assert.equal(pixelRatioFor(390, 3), 1.5);
  assert.equal(pixelRatioFor(1280, 3), 2);
  assert.equal(pixelRatioFor(1280, 1), 1);
  assert.equal(pixelRatioFor(390, undefined), 1);
  assert.equal(shouldRender(), true);
  assert.equal(shouldRender({ hidden: true }), false);
  assert.equal(shouldRender({ inView: false }), false);
});

test("idle spots: three on the sofa sitting, the rest standing about the rug, all distinct, all in the dorm", () => {
  const rs = Array.from({ length: 8 }, (_, i) => ({ cardId: `i${i}`, activity: "idle" }));
  const placed = A.layoutResidents(rs);
  assert.equal(placed.filter((p) => !p.spot.hold).length, 3);
  assert.ok(placed.slice(3).every((p) => p.spot.hold === "idle"));
  assert.equal(new Set(placed.map((p) => `${p.spot.x},${p.spot.z}`)).size, 8);
  assert.ok(placed.every((p) => p.spot.x < 0));
  assert.equal(A.activityLine({ activity: "idle" }, 0), "空闲 · 可安排训练");
});
