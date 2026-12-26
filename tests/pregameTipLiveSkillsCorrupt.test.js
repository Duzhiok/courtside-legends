// B409: corrupt-input guards for pregameCard / firstRunTip / liveSkillsView.
// Corrupt input degrades to each module's existing empty/default rendering; valid
// input is byte-identical.
import assert from "node:assert/strict";
import test from "node:test";
import { pregameCardHtml } from "../js/ui/pregameCard.js";
import { PLAY_NOW_TIP_KEY, markTipSeen, resetTipSession, shouldShowTip } from "../js/ui/firstRunTip.js";
import { liveSkillsHtml, resultLine } from "../js/ui/liveSkillsView.js";
import { SKILL_PACKS } from "../js/data/skills.js";

const boom = () => { throw new Error("boom"); };
const SIG = Object.keys(SKILL_PACKS).find((id) => SKILL_PACKS[id].signature && SKILL_PACKS[id].kind === "offense");
const SIG_NAME = SKILL_PACKS[SIG].name;
const owner = (over = {}) => ({ playerId: "p1", name: "张三", nameEn: "Zhang San", moves: [SIG], ...over });
const status = (over = {}) => ({ left: 2, pending: null, owners: [owner()], ...over });
const memoryStorage = () => {
  const data = new Map();
  return {
    data,
    getItem: (k) => (data.has(String(k)) ? data.get(String(k)) : null),
    setItem: (k, v) => data.set(String(k), String(v)),
  };
};

test("anchor: valid card, tip and live-skills rendering are unchanged", () => {
  const goals = [{ id: "margin", n: 10 }, { id: "assists", n: 35 }];
  const zh = pregameCardHtml({ goals, lang: "zh" });
  assert.match(zh, /本场目标/);
  assert.match(zh, /赢下 10 分以上/);
  assert.match(zh, /全队 35 次助攻/);
  assert.equal((zh.match(/pg-pre-tag/g) || []).length, 1);
  assert.equal(pregameCardHtml({ goals: [] }), "");
  assert.equal(pregameCardHtml({}), "");
  assert.equal(pregameCardHtml(), "");

  resetTipSession();
  const storage = memoryStorage();
  assert.equal(shouldShowTip(storage, PLAY_NOW_TIP_KEY), true);
  markTipSeen(storage, PLAY_NOW_TIP_KEY);
  assert.equal(shouldShowTip(storage, PLAY_NOW_TIP_KEY), false);

  assert.match(liveSkillsHtml(status()), /data-state="ready"/);
  assert.match(liveSkillsHtml(status({ left: 0 })), /data-state="spent"/);
  assert.equal(liveSkillsHtml(null), "");
  assert.equal(liveSkillsHtml(status({ owners: [] })), "");
  assert.match(resultLine({ id: SIG, fired: true, auto: false }), new RegExp(`发动「${SIG_NAME}」（你的指令）`));
  assert.match(resultLine({ id: SIG, cancelled: true, reason: "subbed_out" }), /被换下了场.*不扣次数/);
});

test("pregameCardHtml: non-record input and non-array goals render no card", () => {
  for (const bad of [null, "x", 42, true, [], Symbol("s")]) {
    assert.equal(pregameCardHtml(bad), "", String(typeof bad));
  }
  for (const goals of ["ab", { length: 1 }, 42, true, null, Symbol("s")]) {
    assert.equal(pregameCardHtml({ goals }), "", `goals=${String(goals)}`);
  }
  assert.equal(pregameCardHtml({ get goals() { boom(); } }), "");
});

test("pregameCardHtml: corrupt goal entries drop, never an empty promised row", () => {
  assert.equal(pregameCardHtml({ goals: [null, { id: "constructor", n: 5 }, "x", 42] }), "");
  const mixed = pregameCardHtml({ goals: [null, { id: "margin", n: 10 }, { id: "assists", n: 35 }] });
  assert.match(mixed, /赢下 10 分以上/);
  assert.match(mixed, /全队 35 次助攻/);
  assert.equal((mixed.match(/pg-pre-goal"/g) || []).length, 2);
  assert.equal((mixed.match(/pg-pre-tag/g) || []).length, 1, "tag rides the second real goal");
  const throwing = pregameCardHtml({ goals: [{ get id() { boom(); }, n: 1 }, { id: "margin", n: 10 }] });
  assert.match(throwing, /赢下 10 分以上/);
  assert.doesNotMatch(throwing, /<li class="pg-pre-goal"><\/li>/);
});

test("firstRunTip: only a non-empty string key identifies a tip", () => {
  resetTipSession();
  const storage = memoryStorage();
  for (const key of [42, null, undefined, "", true, {}, [], Symbol("k"), { toString: () => PLAY_NOW_TIP_KEY }]) {
    markTipSeen(storage, key);
    assert.equal(shouldShowTip(storage, key), false, `key=${String(key)}`);
  }
  assert.equal(storage.data.size, 0, "no coerced junk keys written to storage");
  assert.equal(shouldShowTip(storage, PLAY_NOW_TIP_KEY), true, "the real tip was never dismissed by a corrupt key");
  assert.equal(shouldShowTip(storage, "42"), true);
});

test("resultLine: non-record result or corrupt id tells no story", () => {
  for (const bad of [null, undefined, "x", 42, true, [], Symbol("s")]) {
    assert.equal(resultLine(bad), "", String(typeof bad));
  }
  for (const id of [undefined, null, 42, true, {}, [], Symbol("s"), "", "constructor", "toString", "__proto__", "hasOwnProperty"]) {
    assert.equal(resultLine({ id, fired: true, auto: true }), "", `id=${String(id)}`);
  }
  assert.equal(resultLine({ get id() { boom(); } }), "");
  // An unknown but real string id keeps the existing raw-id fallback.
  assert.match(resultLine({ id: "nope", fired: true, auto: true }), /发动「nope」（自动代点）/);
});

test("resultLine: only real booleans fire/cancel/auto; prototype reasons fabricate nothing", () => {
  for (const cancelled of ["false", 1, {}, []]) {
    assert.doesNotMatch(resultLine({ id: SIG, cancelled, reason: "subbed_out" }), /没有发动/);
  }
  for (const fired of ["false", 1, {}, []]) {
    assert.match(resultLine({ id: SIG, fired, auto: true }), /没轮上/);
  }
  assert.match(resultLine({ id: SIG, fired: true, auto: "false" }), /你的指令/);
  for (const reason of ["constructor", "toString", "__proto__", "bogus", 42, null, Symbol("s")]) {
    const line = resultLine({ id: SIG, cancelled: true, reason });
    assert.doesNotMatch(line, /function|\[object Object\]|Symbol/, `reason=${String(reason)}`);
    assert.match(line, /没有发动/);
  }
  assert.match(resultLine({ id: SIG, cancelled: true, get reason() { boom(); } }), /没有发动/);
});

test("liveSkillsHtml: corrupt status/owners/left render no panel", () => {
  for (const bad of [null, undefined, "x", 42, true, [], Symbol("s")]) {
    assert.equal(liveSkillsHtml(bad), "", String(typeof bad));
  }
  for (const owners of ["ab", { length: 1 }, 42, null, undefined, Symbol("s")]) {
    assert.equal(liveSkillsHtml(status({ owners })), "", `owners=${String(owners)}`);
  }
  assert.equal(liveSkillsHtml({ left: 1, pending: { playerId: "p1", id: SIG } }), "", "pending without owners");
  for (const left of ["1", true, null, NaN, Infinity, -1, 3, 99, 1.5, {}, [], Symbol("s")]) {
    assert.equal(liveSkillsHtml(status({ left })), "", `left=${String(left)}`);
  }
  assert.equal(liveSkillsHtml({ owners: [owner()], pending: null, get left() { boom(); } }), "");
  // A valid pending with no owners on the floor keeps the budget-only row.
  assert.match(liveSkillsHtml(status({ owners: [], pending: { playerId: "p1", id: SIG }, left: 1 })), /本场还剩 1\/2 次/);
});

test("liveSkillsHtml: corrupt owners/moves/pending drop per entry, names fall back", () => {
  const mixed = liveSkillsHtml(status({ owners: [null, "x", owner({ moves: "nope" }), owner()] }));
  assert.equal((mixed.match(/data-live-skill-id/g) || []).length, 1);
  for (const moves of [[null], [42], [Symbol("s")], ["constructor"], ["toString"], ["__proto__"], ["nope"], [{}]]) {
    assert.equal(liveSkillsHtml(status({ owners: [owner({ moves })] })), "", `moves=${moves.map(String).join(",")}`);
  }
  for (const playerId of [undefined, null, 42, "", {}, Symbol("s")]) {
    assert.equal(liveSkillsHtml(status({ owners: [owner({ playerId })] })), "", `playerId=${String(playerId)}`);
  }
  for (const pending of ["x", 42, true, [], { playerId: 42, id: SIG }, { playerId: "p1" }, { get playerId() { boom(); }, id: SIG }]) {
    assert.match(liveSkillsHtml(status({ pending })), /data-state="ready"/, `pending=${String(pending)}`);
  }
  const en = liveSkillsHtml(status({ owners: [owner({ nameEn: undefined })] }), "en");
  assert.match(en, /张三 ·/, "corrupt nameEn falls back to name");
  const zh = liveSkillsHtml(status({ owners: [owner({ name: 42 })] }));
  assert.match(zh, /Zhang San ·/, "corrupt name falls back to nameEn, never coerced");
  const throwing = liveSkillsHtml(status({ owners: [{ get playerId() { boom(); }, name: "x", moves: [SIG] }, owner()] }));
  assert.equal((throwing.match(/data-live-skill-id/g) || []).length, 1);
});
