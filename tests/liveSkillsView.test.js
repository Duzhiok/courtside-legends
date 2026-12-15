// Task E: the signature row's HTML (js/ui/liveSkillsView.js) - pure, from the adapter's status.
import test from "node:test";
import assert from "node:assert/strict";
import { liveSkillsHtml, resultLine } from "../js/ui/liveSkillsView.js";
import { SKILL_PACKS } from "../js/data/skills.js";

const SIG = Object.keys(SKILL_PACKS).find((id) => SKILL_PACKS[id].signature && SKILL_PACKS[id].kind === "offense");
const owner = (over = {}) => ({ playerId: "p1", name: "张三", nameEn: "Zhang <b>San</b>", moves: [SIG], ...over });
const status = (over = {}) => ({ left: 2, pending: null, auto: true, owners: [owner()], ...over });
const states = (html) => [...html.matchAll(/data-state="(\w+)"/g)].map((m) => m[1]);

test("no owner on the floor and nothing pending: the whole row is empty (and so hidden)", () => {
  assert.equal(liveSkillsHtml(status({ owners: [] })), "");
  assert.equal(liveSkillsHtml(null), "");
});

test("a move is ready, pending, waiting behind another, or spent - and says so in words", () => {
  const ready = liveSkillsHtml(status());
  assert.deepEqual(states(ready), ["ready"]);
  assert.ok(!/disabled/.test(ready), "a ready button is clickable");
  assert.match(ready, /发动/);
  const pending = liveSkillsHtml(status({ pending: { playerId: "p1", id: SIG, auto: false } }));
  assert.deepEqual(states(pending), ["pending"]);
  assert.match(pending, /aria-pressed="true"/);
  assert.match(pending, /等待我方进攻/);
  const behind = liveSkillsHtml(status({ pending: { playerId: "p2", id: "x", auto: true }, owners: [owner(), owner({ playerId: "p3", moves: [SIG] })] }));
  assert.deepEqual(states(behind), ["wait", "wait"]);
  const spent = liveSkillsHtml(status({ left: 0 }));
  assert.deepEqual(states(spent), ["spent"]);
  assert.match(spent, /disabled/);
  assert.match(spent, /本场已用完/);
});

test("the budget is shown, in both languages, and a name cannot inject markup", () => {
  assert.match(liveSkillsHtml(status({ left: 1 })), /本场还剩 1\/2 次/);
  const en = liveSkillsHtml(status({ left: 1 }), "en");
  assert.match(en, /1\/2 uses left this game/);
  assert.match(en, /run it/);
  assert.ok(!en.includes("<b>San</b>"), "the player's name is escaped");
  assert.match(en, /Zhang &lt;b&gt;San&lt;\/b&gt;/);
  assert.match(liveSkillsHtml(status({ left: 0 }), "en"), /none left/);
});

test("the feed line tells what happened, and a cancelled move says nothing was spent", () => {
  const name = SKILL_PACKS[SIG].name;
  assert.match(resultLine({ id: SIG, fired: true, auto: false }), new RegExp(`发动「${name}」（你的指令）`));
  assert.match(resultLine({ id: SIG, fired: true, auto: true }), /自动代点/);
  assert.match(resultLine({ id: SIG, fired: false }), /没轮上.*不扣次数/);
  assert.match(resultLine({ id: SIG, fired: false, cancelled: true, reason: "subbed_out" }), /被换下了场.*不扣次数/);
  assert.match(resultLine({ id: SIG, fired: false, cancelled: true, reason: "period_ended" }, "en"), /the period ended, no use spent/);
  assert.match(resultLine({ id: SIG, fired: true, auto: true }, "en"), /autopilot/);
});
