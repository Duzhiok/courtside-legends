// B417: corrupt-input guards for scheduleRepair + accountLevelOnline + playoffRounds. Corrupt input
// falls back to each module's existing empty/unchanged/null shape; nothing fabricates a schedule
// game, an XP total, or a round name.
import test from "node:test";
import assert from "node:assert/strict";
import { completeSchedule } from "../js/engine/scheduleRepair.js";
import { awardFriendMatchXp } from "../js/data/accountLevelOnline.js";
import { PLAYOFF_ROUND_NAMES } from "../js/data/playoffRounds.js";

const boom = () => { throw new Error("boom"); };
const fakeStore = (map) => ({
  getItem: (k) => (k in map ? map[k] : null),
  setItem: (k, v) => { map[k] = v; },
});

test("anchor: valid completion, XP award and round names are unchanged", () => {
  const days = [[{ homeId: "A", awayId: "B", played: false, result: null }]];
  const done = completeSchedule(days, ["A", "B", "C"], 2);
  const counts = {};
  for (const g of done.flat()) { counts[g.homeId] = (counts[g.homeId] || 0) + 1; counts[g.awayId] = (counts[g.awayId] || 0) + 1; }
  assert.deepEqual(counts, { A: 2, B: 2, C: 2 });
  assert.equal(days.length, 1, "input nights are not mutated");
  const map = { cls_guest_axp: JSON.stringify({ totalXp: 35, claimed: ["lv2"], once: { first: 1 } }) };
  assert.deepEqual(awardFriendMatchXp(fakeStore(map)), { gained: 20, totalXp: 55, owner: "guest" });
  assert.deepEqual(JSON.parse(map.cls_guest_axp), { totalXp: 55, claimed: ["lv2"], once: { first: 1 } });
  assert.deepEqual(PLAYOFF_ROUND_NAMES.map((r) => r.en),
    ["First round", "Conference semifinals", "Conference finals", "NBA Finals"]);
});

test("completeSchedule: corrupt days/teamIds/target never throw or fabricate games", () => {
  for (const junk of [null, undefined, "days", 82, {}]) {
    assert.deepEqual(completeSchedule(junk, ["A", "B"], 2), [], String(junk));
  }
  for (const junk of [null, undefined, "AB", 2, {}]) {
    assert.deepEqual(completeSchedule([], junk, 2), [], String(junk));
  }
  const days = [[{ homeId: "A", awayId: "B", played: false, result: null }]];
  for (const junk of [Infinity, -Infinity, NaN, "2", null, undefined, true, [2], { valueOf: () => 2 }]) {
    assert.deepEqual(completeSchedule(days, ["A", "B"], junk), days, String(junk));
  }
  // A fractional target floors: teams never play past the stated quota.
  assert.equal(completeSchedule([], ["A", "B"], 2.5).flat().length, 2);
});

test("completeSchedule: duplicate/non-string team ids never fabricate self or ghost games", () => {
  const dup = completeSchedule([], ["A", "A", "B"], 2);
  for (const g of dup.flat()) assert.notEqual(g.homeId, g.awayId);
  assert.equal(dup.flat().length, 2);
  for (const junk of [null, undefined, 7, true, {}, ["B"], Symbol("B")]) {
    const out = completeSchedule([], ["A", junk], 2);
    assert.deepEqual(out, [], String(typeof junk));
  }
  const throwing = ["A", "B"];
  Object.defineProperty(throwing, "1", { get: boom });
  assert.deepEqual(completeSchedule([], throwing, 2), []);
});

test("completeSchedule: corrupt nights/games are preserved untouched, never counted or rewired", () => {
  const corruptNight = "AB";
  const days = [null, corruptNight, [null, "game", { homeId: "A", awayId: "B", played: false, result: null }]];
  const out = completeSchedule(days, ["A", "B"], 2);
  assert.equal(out[0], null);
  assert.equal(out[1], corruptNight);
  assert.deepEqual(out[2].slice(0, 2), [null, "game"]);
  const counts = {};
  for (const night of out) if (Array.isArray(night)) for (const g of night) {
    if (g && typeof g === "object") { counts[g.homeId] = (counts[g.homeId] || 0) + 1; counts[g.awayId] = (counts[g.awayId] || 0) + 1; }
  }
  assert.deepEqual(counts, { A: 2, B: 2 });
  // A throwing getter on one game does not crash completion of the rest.
  const evil = [{ get homeId() { throw new Error("boom"); }, awayId: "A" },
    { homeId: "A", awayId: "B", played: false, result: null }];
  assert.doesNotThrow(() => completeSchedule([evil], ["A", "B"], 2));
});

test("completeSchedule: prototype-named ids in games never borrow Object.prototype", () => {
  // "toString" is not a team here: its game is neither counted nor taken back for rewiring.
  const days = [[{ homeId: "toString", awayId: "A", played: false, result: null }]];
  const out = completeSchedule(days, ["A", "B"], 1);
  assert.deepEqual(out[0], days[0], "the foreign game stays put");
  for (const g of out.slice(1).flat()) {
    assert.ok(["A", "B"].includes(g.homeId) && ["A", "B"].includes(g.awayId));
  }
  // But a team actually named like a prototype member still completes normally.
  const named = completeSchedule([], ["constructor", "__proto__"], 2);
  assert.equal(named.flat().length, 2);
  for (const g of named.flat()) assert.notEqual(g.homeId, g.awayId);
});

test("awardFriendMatchXp: corrupt totalXp/once never fabricate or null out the record", () => {
  for (const junk of ["100", [100], true, null, { valueOf: () => 100 }]) {
    const map = { cls_guest_axp: JSON.stringify({ totalXp: junk, claimed: [], once: {} }) };
    assert.deepEqual(awardFriendMatchXp(fakeStore(map)), { gained: 20, totalXp: 20, owner: "guest" }, String(junk));
  }
  // 1e999 parses to Infinity; writing it back would persist totalXp:null and erase the record.
  const inf = { cls_guest_axp: "{\"totalXp\":1e999,\"claimed\":[\"lv2\"],\"once\":[]}" };
  assert.deepEqual(awardFriendMatchXp(fakeStore(inf)), { gained: 20, totalXp: 20, owner: "guest" });
  assert.deepEqual(JSON.parse(inf.cls_guest_axp), { totalXp: 20, claimed: ["lv2"], once: {} });
});

test("awardFriendMatchXp: unavailable/failing storage reports null, never a fabricated gain", () => {
  for (const junk of ["storage", 42, true, {}, { getItem: boom, setItem: boom }]) {
    assert.equal(awardFriendMatchXp(junk), null, String(typeof junk));
  }
  const quota = { getItem: () => null, setItem: boom };
  assert.equal(awardFriendMatchXp(quota), null);
  const map = {
    cls_active_account: "acc-a",
    cls_accounts_v1: JSON.stringify({ version: 1, accounts: [{ id: "acc-a", axp: { totalXp: 5, claimed: [], once: {} } }] }),
  };
  const readOnly = { getItem: (k) => map[k] ?? null, setItem: boom };
  assert.equal(awardFriendMatchXp(readOnly), null, "account write failure is not reported as gained");
});

test("PLAYOFF_ROUND_NAMES: entries are deep-frozen shared data", () => {
  assert.ok(Object.isFrozen(PLAYOFF_ROUND_NAMES));
  for (const round of PLAYOFF_ROUND_NAMES) assert.ok(Object.isFrozen(round));
  assert.throws(() => { PLAYOFF_ROUND_NAMES[0].zh = "HACKED"; }, TypeError);
  assert.equal(PLAYOFF_ROUND_NAMES[0].zh, "首轮");
});
