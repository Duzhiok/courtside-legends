/**
 * Task B: the skill-preparation lifecycle and the one-time mastery feedback. Pure rules (synthetic cards and saves), the tree panel's stage text and the banner.
 * What it must never do: announce twice, charge twice, lose a prepared fragment (slots full, a skill that came by play), or block anything (no dialogs, only lines).
 */
import test from "node:test";
import assert from "node:assert/strict";
import { TIER_COST } from "../js/data/skillTree.js";
import { prepare, unlock } from "../js/reborn/skillTree.js";
import { paidOf } from "../js/reborn/skillPrep.js";
import { fragmentLedger } from "../js/reborn/fragments.js";
import { createAwakeningState } from "../js/career/player/signatureAwakening.js";
import { settleSkills } from "../js/reborn/skillSettle.js";
import { collectReadyNotices, masterySourceOf, noticeStateOf, skillStage } from "../js/reborn/skillStage.js";
import { emptySkillNotes, hasSkillNotes, skillMasteryBannerHtml, stageText } from "../js/ui/reborn/skillStageView.js";
import { skillTreeHtml } from "../js/ui/reborn/skillTreeView.js";

const ATHLETE = { skills: [], age: 22, heightCm: 211, speed: 80, stamina: 85, steal: 65, block: 80, strength: 88, paint: 72, mid: 68, three: 70, pass: 70, defense: 70, rebound: 72, handle: 70, offDribble: 70, intangibles: { motor: 80 } };
const card = (over = {}) => ({ ...ATHLETE, skills: [], ...over });
const rookie = card({ steal: 32 }); // far from the glove's 50
const save = (balance = 0, extra = {}) => ({ player: { seasonYear: 1997, fragments: { balance, history: [] }, awakening: createAwakeningState(1997), loadout: { equipped: [] }, ...extra } });
const balanceOf = (r) => fragmentLedger(r).balance;
const stageOf = (r, c, id) => skillStage(r, c, id).stage;
const report = (n = 1) => ({ gameId: `g${n}`, year: 1997, game: n, line: { min: 20, pts: 6, reb: 2, ast: 2, blk: 0, tov: 1 }, takeover: null, score: { home: 90, away: 88 }, won: true });
const HAN = /[\u4e00-\u9fff]/;

test("1. the lifecycle, one stage at a time: none -> preparing -> waiting-ability -> ready -> owned", () => {
  let r = save(6);
  assert.equal(stageOf(r, rookie, "glove"), "none");
  r = prepare(r, rookie, "glove");
  assert.deepEqual([stageOf(r, rookie, "glove"), skillStage(r, rookie, "glove").paid, skillStage(r, rookie, "glove").cost], ["preparing", 1, TIER_COST[1]]);
  r = prepare(r, rookie, "glove");
  assert.equal(stageOf(r, rookie, "glove"), "waiting-ability", "the whole price is in, the steal rating (32 of 50) is not");
  const strong = card({ steal: 60 });
  assert.deepEqual([stageOf(r, strong, "glove"), skillStage(r, strong, "glove").left], ["ready", 0], "every condition met, nothing left to pay");
  const before = balanceOf(r);
  const taken = unlock(r, strong, "glove");
  assert.equal(balanceOf(taken), before, "taking a fully prepared skill costs nothing more");
  assert.equal(stageOf(taken, card({ steal: 60, skills: ["glove"] }), "glove"), "owned");
  assert.equal(masterySourceOf(taken, "glove"), "tree");
});

test("2. ability already there but not fully paid: ready, and the stage says what is left", () => {
  const r = prepare(save(5), card({ steal: 60 }), "glove");
  const s = skillStage(r, card({ steal: 60 }), "glove");
  assert.deepEqual([s.stage, s.paid, s.left], ["ready", 1, TIER_COST[1] - 1]);
});

test("3. waiting-prerequisite: the price is in, the earlier skill in the chain is not his yet", () => {
  let r = save(9);
  for (let i = 0; i < TIER_COST[2]; i += 1) r = prepare(r, rookie, "death_wrap");
  assert.equal(stageOf(r, card({ steal: 60 }), "death_wrap"), "waiting-prerequisite");
});

test("4. waiting-slot: everything is met but the card holds the most skills; the fragments stay, nothing is lost", () => {
  const full = card({ steal: 60, skills: ["a", "b", "c", "d", "e", "f", "g"] });
  let r = save(6);
  r = prepare(prepare(r, rookie, "glove"), rookie, "glove");
  const spent = balanceOf(r);
  assert.equal(stageOf(r, full, "glove"), "waiting-slot");
  assert.throws(() => unlock(r, full, "glove"), /slots-full/, "it is not taken over an existing skill");
  assert.equal(paidOf(r, "glove"), TIER_COST[1], "the preparation is still there");
  assert.equal(balanceOf(r), spent, "and nothing was charged or refunded");
  assert.equal(stageOf(r, card({ steal: 60 }), "glove"), "ready", "a free slot later and it is simply takeable, no second payment");
});

test("5. blocked: a body line he cannot keep takes no fragments and has no stage line", () => {
  const old = card({ age: 41, steal: 60 });
  assert.equal(stageOf(save(5), old, "glove"), "blocked");
  assert.equal(stageText(skillStage(save(5), old, "glove"), "zh"), "");
});

test("6. the ready notice is said once: settle announces it, the second settle and a JSON round-trip (a refresh) do not", () => {
  const r = prepare(prepare(save(3), rookie, "glove"), rookie, "glove");
  const strong = () => card({ steal: 60 });
  const first = settleSkills(r, report(1), strong, { skillTree: true });
  assert.deepEqual(first.prepReady.map((n) => [n.skillId, n.left]), [["glove", 0]]);
  assert.deepEqual(noticeStateOf(r).ready, ["glove"]);
  assert.deepEqual(settleSkills(r, report(2), strong, { skillTree: true }).prepReady, [], "not again");
  const reloaded = JSON.parse(JSON.stringify(r));
  assert.deepEqual(settleSkills(reloaded, report(3), strong, { skillTree: true }).prepReady, [], "not after a refresh either");
  assert.deepEqual(settleSkills(prepare(prepare(save(3), rookie, "glove"), rookie, "glove"), report(1), strong, { skillTree: false }).prepReady, [], "tree off: nothing");
});

test("7. a skill that slips out of reach is forgotten, so it is announced again when it comes back; an unprepared skill never is", () => {
  const r = prepare(prepare(save(3), rookie, "glove"), rookie, "glove");
  assert.equal(collectReadyNotices(r, card({ steal: 60 })).length, 1);
  assert.equal(collectReadyNotices(r, card({ steal: 60 })).length, 0);
  assert.equal(collectReadyNotices(r, rookie).length, 0, "out of reach");
  assert.deepEqual(noticeStateOf(r).ready, []);
  assert.equal(collectReadyNotices(r, card({ steal: 60 })).length, 1, "back in reach: announced again");
  assert.equal(collectReadyNotices(save(3), card({ steal: 60 })).length, 0, "nothing prepared, nothing to announce");
});

test("8. a bad or missing notice ledger reads as empty (old saves)", () => {
  for (const bad of [undefined, null, 7, { ready: "x" }, { ready: [1, null] }]) {
    assert.deepEqual(noticeStateOf({ player: { skillNotice: bad } }).ready, []);
  }
  assert.deepEqual(noticeStateOf(null).ready, []);
});

test("9. a skill that came by play gives the preparation back once, and the banner says so with the road it came by", () => {
  const r = prepare(prepare(save(3), rookie, "glove"), rookie, "glove");
  r.player.skillTree = { version: 1, unlocked: [{ skillId: "glove", source: "evidence", season: 1997, game: 1 }] };
  const out = settleSkills(r, report(1), () => card({ skills: ["glove"] }), { skillTree: true });
  assert.deepEqual(out.prepRefunded, [{ skillId: "glove", paid: 2 }]);
  const html = skillMasteryBannerHtml({ notes: { ...emptySkillNotes(), refunded: out.prepRefunded }, reborn: r, lang: "zh" });
  assert.match(html, /研习碎片退回/);
  assert.match(html, /比赛证据觉醒/);
  assert.match(html, /2 个/);
});

test("10. the banner: a taken skill shows its name, its real effect, its source and what the preparation covered; empty notes show nothing", () => {
  assert.equal(skillMasteryBannerHtml({ notes: emptySkillNotes(), lang: "zh" }), "");
  assert.equal(hasSkillNotes(emptySkillNotes()), false);
  const notes = { ...emptySkillNotes(), mastered: [{ skillId: "glove", source: "tree", paid: 2 }] };
  const zh = skillMasteryBannerHtml({ notes, lang: "zh" });
  assert.match(zh, /data-testid="skill-mastered"/);
  assert.match(zh, /碎片解锁/);
  assert.match(zh, /已掌握新技能/);
  assert.match(zh, /获取来源：碎片解锁/);
  assert.match(zh, /研习抵扣：2 枚预研习碎片已计入价格/);
  const order = ["skill-mastery-kicker", "skill-mastery-name", "skill-mastery-desc", "skill-mastery-source", "skill-mastery-credit"].map((c) => zh.indexOf(c));
  assert.deepEqual(order, [...order].sort((a, b) => a - b), "result, name, description, source, then the credit");
  assert.ok(order.every((x) => x > 0));
  const noPrep = skillMasteryBannerHtml({ notes: { ...emptySkillNotes(), mastered: [{ skillId: "glove", source: "evidence", paid: 0 }] }, lang: "zh" });
  assert.doesNotMatch(noPrep, /skill-mastery-credit/, "no preparation, no credit line");
  assert.doesNotMatch(zh, /undefined|NaN/);
  const en = skillMasteryBannerHtml({ notes, lang: "en" });
  assert.match(en, /unlocked with fragments/);
  assert.match(en, /New skill mastered/);
  assert.match(en, /Preparation credit: 2 prepared fragments counted toward the price/);
  assert.doesNotMatch(en.replace(/<[^>]*>/g, "").replace(/Glove|glove/gi, ""), HAN, "no Chinese in the English banner (the skill name aside)");
});

test("11. the banner covers every note kind, in both languages, with nothing left undefined", () => {
  const notes = { mastered: [{ skillId: "glove", source: "mentor", paid: 0 }], refunded: [{ skillId: "glove", paid: 1 }], ready: [{ skillId: "glove", left: 0 }, { skillId: "glove", left: 1 }], completed: [{ skillId: "glove", ready: true }, { skillId: "glove", ready: false }] };
  for (const lang of ["zh", "en"]) {
    const html = skillMasteryBannerHtml({ notes, reborn: save(0), lang });
    for (const id of ["skill-mastered", "skill-refunded", "skill-ready", "skill-prep-completed"]) assert.match(html, new RegExp(`data-testid="${id}"`));
    assert.doesNotMatch(html, /undefined|NaN|\[object/);
  }
  assert.match(skillMasteryBannerHtml({ notes, lang: "zh" }), /导师传承/);
});

test("12. the tree panel names the stage under the skill, and the owned skill's source; English has no Chinese in those lines", () => {
  let r = save(6);
  r = prepare(r, rookie, "glove");
  const mid = skillTreeHtml({ reborn: r, card: rookie, lang: "zh" });
  assert.match(mid, /data-stage="preparing"/);
  assert.match(mid, /研习中 1 \/ 2/);
  r = prepare(r, rookie, "glove");
  assert.match(skillTreeHtml({ reborn: r, card: rookie, lang: "zh" }), /data-stage="waiting-ability"[^>]*>碎片已付清，等待能力达标/);
  const ready = skillTreeHtml({ reborn: r, card: card({ steal: 60 }), lang: "zh" });
  assert.match(ready, /data-stage="ready"[^>]*>条件已齐，可直接掌握，无需再付碎片/);
  const taken = unlock(r, card({ steal: 60 }), "glove");
  const owned = skillTreeHtml({ reborn: taken, card: card({ steal: 60, skills: ["glove"] }), lang: "zh" });
  assert.match(owned, /data-testid="skill-source">来源：碎片解锁/);
  const en = skillTreeHtml({ reborn: r, card: card({ steal: 60 }), lang: "en" });
  const line = en.match(/data-stage="ready"[^>]*>([^<]*)</)[1];
  assert.equal(line, "All set: take it now, nothing more to pay");
  assert.doesNotMatch(line, HAN);
});

test("13. stageText: nothing to say for none / blocked, a line for every other stage, both languages", () => {
  for (const lang of ["zh", "en"]) {
    assert.equal(stageText({ stage: "none" }, lang), "");
    assert.equal(stageText({ stage: "blocked" }, lang), "");
    for (const stage of ["preparing", "waiting-ability", "waiting-prerequisite", "waiting-slot", "ready", "owned"]) {
      const t = stageText({ stage, paid: 1, cost: 2, left: 1 }, lang, { source: "tree" });
      assert.ok(t.length > 3 && !/undefined|NaN/.test(t), `${stage}/${lang}`);
      if (lang === "en") assert.doesNotMatch(t, HAN);
    }
  }
});
