/**
 * Skill tree + Build — S3 view (js/ui/reborn/skillTreeView.js): branch view, node states, cost, unlock button,
 * and the Build label on the identity card. HTML string assertions, same shape as loadout.test.js.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { buildLabelHtml, skillTreeClick, skillTreeHtml } from "../js/ui/reborn/skillTreeView.js";
import { unlock } from "../js/reborn/skillTree.js";
import { canRetainSkill, retentionGatesFor } from "../js/data/skills.js";
import { SKILL_TREE } from "../js/data/skillTree.js";
import { createAwakeningState } from "../js/career/player/signatureAwakening.js";

const ATHLETE = {
  skills: [], age: 22, heightCm: 211, speed: 80, stamina: 85, steal: 65, block: 80, strength: 88,
  paint: 72, mid: 68, three: 70, pass: 70, defense: 70, rebound: 72, handle: 70, offDribble: 70,
  intangibles: { motor: 75 },
};
const card = (over = {}) => ({ ...ATHLETE, skills: [], ...over });
const reborn = (balance = 0, extra = {}) => ({
  player: { seasonYear: 1997, fragments: { balance, history: [] }, awakening: createAwakeningState(1997), loadout: { equipped: [] }, ...extra },
});
const click = (skill) => ({ target: { closest: (sel) => (sel === "[data-unlock-tree]" ? { dataset: { unlockTree: skill } } : null) } });
const stateOf = (html, skill) => html.match(new RegExp(`data-skill="${skill}" data-state="(\\w+)"`))?.[1];

test("tree panel: six branches, head nodes available when affordable, chained nodes locked with their reason", () => {
  const html = skillTreeHtml({ reborn: reborn(2), card: card() });
  assert.match(html, /data-testid="skill-tree"/);
  for (const branch of ["paint", "mid", "three", "playmaking", "defense", "rebound"]) {
    assert.match(html, new RegExp(`data-branch="${branch}"`), `${branch} branch renders`);
  }
  assert.equal(stateOf(html, "bully_step"), "available", "T1 head, gate met, 2 fragments in hand");
  assert.equal(stateOf(html, "mountain_slam"), "locked", "T2 waits on its prerequisite");
  assert.match(html, /先解锁霸王步/, "the lock names its prerequisite");
  assert.match(html, /data-fragment-balance>2</, "the balance is on the panel");
  const poor = skillTreeHtml({ reborn: reborn(1), card: card() });
  assert.equal(stateOf(poor, "bully_step"), "locked", "1 fragment cannot buy a 2-fragment node");
  assert.match(poor, /需要 2 个碎片/);
  const weak = skillTreeHtml({ reborn: reborn(10), card: card({ three: 35 }) });
  assert.equal(stateOf(weak, "splash_spot"), "locked");
  assert.match(weak, /三分 35 \/ 45/, "the gate shows what he has against what it needs");
});

test("tree panel: an owned node reads owned, the panel shows the Build, and English renders", () => {
  const owned = unlock(reborn(10), card(), "bully_step");
  const html = skillTreeHtml({ reborn: owned, card: card() });
  assert.equal(stateOf(html, "bully_step"), "owned");
  assert.equal(stateOf(html, "mountain_slam"), "available", "owning T1 opens T2");
  assert.match(html, /禁区巨兽/, "the Build name is on the panel");
  const en = skillTreeHtml({ reborn: owned, card: card(), lang: "en" });
  assert.match(en, /Paint Beast/);
  assert.match(en, /Unlock \(−4 fragments\)/);
  assert.match(en, /Unlock Mountain Slam first/);
});

test("unlock click: buys the node and spends the fragments; a blocked or foreign click changes nothing", () => {
  const bought = skillTreeClick(click("bully_step"), reborn(6), card());
  assert.equal(bought.player.fragments.balance, 4);
  assert.deepEqual(bought.player.skillTree.unlocked.map((u) => u.skillId), ["bully_step"]);
  assert.equal(skillTreeClick(click("mountain_slam"), reborn(6), card()), null, "prerequisite unmet: no spend");
  assert.equal(skillTreeClick(click("bully_step"), reborn(1), card()), null, "short: no spend");
  assert.equal(skillTreeClick({ target: { closest: () => null } }, reborn(6), card()), null, "not a tree click");
});

test("Build label: empty until the first node is owned, then the derived name in both languages", () => {
  assert.equal(buildLabelHtml({ reborn: reborn(0), card: card() }), "");
  const owned = unlock(reborn(10), card(), "board_man");
  assert.match(buildLabelHtml({ reborn: owned, card: card() }), /篮板机器/);
  assert.match(buildLabelHtml({ reborn: owned, card: card(), lang: "en" }), /Rebounding Machine/);
});

// B200 second slice ("know before you learn"): the body / age a skill needs to be kept is on the row before any
// fragment goes in — the B201 glove case (steal 50 qualifies, speed 68 / athleticism 60 keeps it).
test("tree panel: retention requirements show before any fragment goes in, and a retain block names the failing gate", () => {
  const html = skillTreeHtml({ reborn: reborn(2), card: card() });
  const glove = html.match(/<li data-skill="glove"[^]*?<\/li>/)?.[0] || "";
  assert.match(glove, /data-testid="skill-retention"/, "glove carries its retention line");
  // B215 item 3: the Keep line is its own block row, not inline after the gate text (mobile squeeze).
  assert.match(glove, /<div class="skill-reason"><small data-testid="skill-retention">/, "retention sits on its own line");
  assert.match(glove, /留住：年龄 22 \/ ≤35，速度 80 \/ 68，运动能力 78 \/ 60/, "have / need for every glove gate");
  assert.equal(stateOf(html, "glove"), "available", "the line shows while the node is still buyable");
  const tear = html.match(/<li data-skill="teardrop"[^]*?<\/li>/)?.[0] || "";
  assert.doesNotMatch(tear, /skill-retention/, "a skill with no body gate shows no retention line");
  const slow = skillTreeHtml({ reborn: reborn(10), card: card({ speed: 47, steal: 65 }) });
  assert.equal(stateOf(slow, "glove"), "locked", "too slow to keep glove");
  assert.match(slow, /留不住：速度 47 \/ 68/, "the retain reason names the failing gate, not a vague sentence");
  const old = skillTreeHtml({ reborn: reborn(10), card: card({ age: 36 }) });
  assert.match(old, /留不住：年龄 36 \/ ≤35/, "the age limit is named the same way");
  const en = skillTreeHtml({ reborn: reborn(2), card: card(), lang: "en" });
  assert.match(en, /Keep: Age 22 \/ ≤35, Speed 80 \/ 68, Athleticism 78 \/ 60/);
});

// The display list must never disagree with the rule it displays: every gate met <=> canRetainSkill.
test("retentionGatesFor agrees with canRetainSkill on every tree node", () => {
  const cards = [
    card(),
    card({ speed: 47 }),
    card({ age: 36 }),
    card({ age: 40, speed: 40, stamina: 40, block: 40, strength: 40, intangibles: { motor: 40 } }),
    card({ bref: "jamesle01", age: 38 }),
  ];
  for (const node of SKILL_TREE) {
    for (const c of cards) {
      const gates = retentionGatesFor(c, node.id);
      assert.equal(gates.every((g) => g.met), canRetainSkill(c, node.id), `${node.id} age ${c.age} speed ${c.speed}`);
      for (const g of gates) assert.ok(g.have !== undefined && g.need !== undefined, `${node.id} ${g.key} has have/need`);
    }
  }
});
