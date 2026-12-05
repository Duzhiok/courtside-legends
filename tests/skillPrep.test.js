/**
 * B185: skill preparation - fragments put into a tree skill the hero cannot learn yet. Pure rules (synthetic cards and saves) plus the tree panel's text.
 * What it must never do: sell a skill, give an engine effect, charge twice, or eat the fragments when the skill comes by play first.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { SKILL_TREE_BY_ID, TIER_COST } from "../js/data/skillTree.js";
import { canUnlock, ownedTreeSkillIds, prepare, prepareBlocker, recordEvidenceUnlock, sweepPrep, treeSkillIds, unlock } from "../js/reborn/skillTree.js";
import { paidOf, prepStateOf, preparedList, refundPrep } from "../js/reborn/skillPrep.js";
import { fragmentLedger } from "../js/reborn/fragments.js";
import { createAwakeningState } from "../js/career/player/signatureAwakening.js";
import { settleSkills } from "../js/reborn/skillSettle.js";
import { skillTreeClick, skillTreeHtml } from "../js/ui/reborn/skillTreeView.js";
import { canRetainSkill } from "../js/data/skills.js";

const ATHLETE = { skills: [], age: 22, heightCm: 211, speed: 80, stamina: 85, steal: 65, block: 80, strength: 88, paint: 72, mid: 68, three: 70, pass: 70, defense: 70, rebound: 72, handle: 70, offDribble: 70, intangibles: { motor: 75 } };
const card = (over = {}) => ({ ...ATHLETE, skills: [], ...over });
const rookie = card({ steal: 32 }); // far from the glove's 50
const save = (balance = 0, extra = {}) => ({ player: { seasonYear: 1997, fragments: { balance, history: [] }, awakening: createAwakeningState(1997), loadout: { equipped: [] }, ...extra } });
const balanceOf = (r) => fragmentLedger(r).balance;

test("1. one fragment at a time, to the price and no further; the input save is untouched", () => {
  const start = save(5);
  const a = prepare(start, rookie, "glove");
  assert.equal(balanceOf(a), 4);
  assert.equal(paidOf(a, "glove"), 1);
  assert.equal(balanceOf(start), 5, "the input is not mutated");
  assert.equal(paidOf(start, "glove"), 0);
  const b = prepare(a, rookie, "glove");
  assert.equal(paidOf(b, "glove"), TIER_COST[1]);
  assert.equal(prepareBlocker(b, rookie, "glove"), "full", "a fully prepared skill takes nothing more");
  assert.throws(() => prepare(b, rookie, "glove"), /full/);
});

test("2. blocked: unknown skill, one he owns, no fragments, a Tier-3 without an interface", () => {
  assert.equal(prepareBlocker(save(5), rookie, "not_a_skill"), "unknown");
  assert.equal(prepareBlocker(save(5), card({ skills: ["glove"] }), "glove"), "owned", "the card owning it by any road");
  assert.equal(prepareBlocker(save(0), rookie, "glove"), "short");
  assert.throws(() => prepare(save(0), rookie, "glove"), /short/);
  assert.equal(prepareBlocker(save(5), rookie, "death_wrap"), null, "a Tier-2 behind an unowned prerequisite can still be prepared: that is the point");
});

test("3. preparing sells nothing: the gate still blocks the unlock, and the engine sees no skill", () => {
  let r = save(5);
  r = prepare(prepare(r, rookie, "glove"), rookie, "glove");
  assert.equal(canUnlock(r, rookie, "glove"), "gate", "fully prepared and rated 32 against 50: not his");
  assert.throws(() => unlock(r, rookie, "glove"), /gate/);
  assert.deepEqual(treeSkillIds(r), [], "nothing is in the tree ledger");
  assert.deepEqual(ownedTreeSkillIds(r, rookie), [], "and nothing is on the card the engine reads");
});

test("4. what was prepared counts toward the price: the unlock charges the rest, once, and clears the entry", () => {
  const price = TIER_COST[2]; // death_wrap, after a glove he owns
  const strong = card({ steal: 65, skills: ["glove"] });
  const r0 = save(price);
  const direct = unlock(r0, strong, "death_wrap");
  assert.equal(balanceOf(direct), 0, "without preparation: the whole price");
  let r = save(price);
  r = prepare(prepare(r, rookie, "death_wrap"), rookie, "death_wrap"); // 2 of 4 while he is far away
  assert.equal(balanceOf(r), price - 2);
  const done = unlock(r, strong, "death_wrap");
  assert.equal(balanceOf(done), 0, "2 prepared + 2 at the unlock = the price, not the price twice");
  assert.equal(paidOf(done, "death_wrap"), 0, "the entry is consumed");
  assert.equal(done.player.skillTree.unlocked.at(-1).source, "tree");
  const full = save(price);
  let p = full;
  for (let i = 0; i < price; i++) p = prepare(p, rookie, "death_wrap");
  assert.equal(balanceOf(p), 0);
  assert.equal(balanceOf(unlock(p, strong, "death_wrap")), 0, "fully prepared: the unlock is free");
  // the price check reads what is LEFT: 1 prepared of 4 leaves 3, and 2 fragments in hand are short of it; with 3 in hand it goes through
  assert.equal(canUnlock(prepare(save(3), rookie, "death_wrap"), strong, "death_wrap"), "short");
  assert.equal(canUnlock(prepare(save(4), rookie, "death_wrap"), strong, "death_wrap"), null);
});

test("5. the skill comes by play first: the fragments come back, in full, once", () => {
  let r = save(0);
  r.player.fragments = { balance: 4, history: [] };
  r = prepare(prepare(prepare(r, rookie, "glove"), rookie, "glove"), rookie, "death_wrap");
  assert.equal(balanceOf(r), 1);
  const rec = recordEvidenceUnlock(r, "glove", { game: 7, season: 1997 });
  assert.ok(rec, "the awakening is recorded");
  assert.equal(balanceOf(r), 3, "the 2 prepared for the glove are back");
  assert.equal(paidOf(r, "glove"), 0);
  assert.equal(paidOf(r, "death_wrap"), 1, "the other target is not touched");
  assert.equal(recordEvidenceUnlock(r, "glove", { game: 8 }), null, "recording it again does nothing");
  assert.equal(balanceOf(r), 3, "and refunds nothing a second time");
  assert.equal(refundPrep(r, "glove"), 0, "idempotent");
});

test("6. a mentor teaching it (the free road) refunds as well; the sweep gives back anything already on the card, once", () => {
  let r = save(2);
  r = prepare(prepare(r, rookie, "glove"), rookie, "glove");
  assert.equal(balanceOf(r), 0);
  const taught = unlock(r, card({ steal: 70 }), "glove", { via: "mentor" });
  assert.equal(balanceOf(taught), 2, "taught for free, the preparation is returned");
  assert.equal(paidOf(taught, "glove"), 0);
  const swept = structuredClone(r);
  const back = sweepPrep(swept, card({ skills: ["glove"] }));
  assert.deepEqual(back, [{ skillId: "glove", paid: 2 }]);
  assert.equal(balanceOf(swept), 2);
  assert.deepEqual(sweepPrep(swept, card({ skills: ["glove"] })), [], "the second sweep owes nothing");
  assert.deepEqual(sweepPrep(r, rookie), [], "a skill he does not own is not swept");
  assert.equal(balanceOf(r), 0);
});

test("7. settleSkills sweeps after every game when the tree is on, and says what it gave back; with the tree off it does nothing", () => {
  const report = { gameId: "g1", year: 1997, game: 1, line: { min: 20, pts: 6, reb: 2, ast: 2, blk: 0, tov: 1 }, takeover: null, score: { home: 90, away: 88 }, won: true };
  const mk = () => { let r = save(2); r = prepare(prepare(r, rookie, "glove"), rookie, "glove"); return r; };
  const owner = () => card({ skills: ["glove"] });
  const on = mk();
  assert.deepEqual(settleSkills(on, report, owner, { skillTree: true }).prepRefunded, [{ skillId: "glove", paid: 2 }]);
  assert.equal(balanceOf(on), 2);
  assert.deepEqual(settleSkills(on, { ...report, gameId: "g2" }, owner, { skillTree: true }).prepRefunded, [], "once");
  const off = mk();
  assert.deepEqual(settleSkills(off, report, owner, { skillTree: false }).prepRefunded, []);
  assert.equal(paidOf(off, "glove"), 2, "experiment off: untouched");
});

test("8. kept per skill: changing target loses nothing; an old save and a bad ledger read safely", () => {
  let r = save(6);
  r = prepare(r, rookie, "glove");
  r = prepare(r, rookie, "splash_spot");
  r = prepare(r, rookie, "glove");
  assert.deepEqual(preparedList(r).map((p) => [p.skillId, p.paid]).sort(), [["glove", 2], ["splash_spot", 1]]);
  assert.equal(balanceOf(r), 3);
  assert.deepEqual(prepStateOf({ player: {} }).byId, {}, "an old save has none");
  assert.deepEqual(prepStateOf(null).byId, {});
  const dirty = { player: { skillPrep: { byId: { glove: { paid: 99 }, splash_spot: { paid: -3 }, nope: { paid: 2 }, stepback: { paid: 1.5 }, death_wrap: { paid: 2 } } } } };
  assert.deepEqual(prepStateOf(dirty).byId, { glove: { paid: TIER_COST[SKILL_TREE_BY_ID.glove.tier] }, death_wrap: { paid: 2 } }, "clamped to the price; unknown ids, negatives and fractions dropped");
});

test("9. the panel: a locked skill shows its preparation and an invest button, in both languages; owned or unaffordable ones do not", () => {
  const r = save(3);
  const zh = skillTreeHtml({ reborn: r, card: rookie, lang: "zh" });
  const en = skillTreeHtml({ reborn: r, card: rookie, lang: "en" });
  assert.match(zh, /data-prep-tree="glove"/);
  assert.match(zh, /研习 0 \/ 2/);
  assert.match(zh, /投入 1 碎片/);
  assert.match(en, /Prep 0 \/ 2/);
  assert.match(en, /Invest 1 fragment/);
  assert.doesNotMatch(en, /[\u3000-\u303f\u3400-\u9fff\uff00-\uffef]/, "no Chinese in the English panel");
  const empty = skillTreeHtml({ reborn: save(0), card: rookie, lang: "en" });
  assert.doesNotMatch(empty, /data-prep-tree/, "no fragments, no invest buttons");
  const prepped = prepare(prepare(r, rookie, "glove"), rookie, "glove");
  const full = skillTreeHtml({ reborn: prepped, card: rookie, lang: "en" });
  assert.match(full, /Prep 2 \/ 2/);
  assert.match(full, /Fully prepared\. Still missing: Needs steals 32 \/ 50/, "the real gap, named");
  assert.match(full, /Unlock \(fully prepared\)/);
  const owned = skillTreeHtml({ reborn: r, card: card({ skills: ["glove"] }), lang: "en" });
  assert.doesNotMatch(owned, /data-prep-tree="glove"/);
});

test("10. the click: an invest click returns the next save, an unlock click is unchanged, anything else is null", () => {
  const ev = (sel, id) => ({ target: { closest: (s) => (s === sel ? { dataset: sel === "[data-prep-tree]" ? { prepTree: id } : { unlockTree: id } } : null) } });
  const r = save(3);
  const next = skillTreeClick(ev("[data-prep-tree]", "glove"), r, rookie);
  assert.equal(paidOf(next, "glove"), 1);
  assert.equal(balanceOf(next), 2);
  assert.equal(skillTreeClick(ev("[data-prep-tree]", "glove"), save(0), rookie), null, "blocked: null, not a throw");
  const strong = card({ steal: 65 });
  assert.deepEqual(treeSkillIds(skillTreeClick(ev("[data-unlock-tree]", "glove"), save(2), strong)), ["glove"]);
  assert.equal(skillTreeClick({ target: { closest: () => null } }, r, rookie), null);
});

test("11. a move his ceilings can never reach takes no fragments, and the panel names the real blocker (not always the rating)", () => {
  // every rating gate is met; the body is not, and its ceilings stop far below what the move needs
  const frail = card({ speed: 30, strength: 30, stamina: 30, block: 30, steal: 70, paint: 80, mid: 80, three: 80, ceilings: { speed: 40, strength: 40, stamina: 40, block: 40 } });
  const node = Object.values(SKILL_TREE_BY_ID).find((n) => n.tier === 1 && !canRetainSkill(frail, n.id));
  assert.ok(node, "the fixture finds a move the frail body cannot keep");
  assert.equal(prepareBlocker(save(5), frail, node.id), "potential");
  assert.throws(() => prepare(save(5), frail, node.id), /potential/);
  assert.doesNotMatch(skillTreeHtml({ reborn: save(5), card: frail, lang: "en" }), new RegExp(`data-prep-tree="${node.id}"`), "no invest button on it");
  // fully prepared earlier, body gone since: the line says what is missing - the body, named gate by gate, not "the rating"
  const prepared = save(5, { skillPrep: { version: 1, byId: { [node.id]: { paid: TIER_COST[node.tier] } } } });
  const html = skillTreeHtml({ reborn: prepared, card: frail, lang: "en" });
  const row = html.match(new RegExp(`<li data-skill="${node.id}".*?</li>`))[0];
  assert.match(row, /Fully prepared\. Still missing: Can&#39;t keep it: Speed 30 \/ 48, Strength 30 \/ 72/, "the real blocker, named gate by gate (B200 second slice)");
  assert.doesNotMatch(row, /Can&#39;t keep this move at your age and athleticism/, "the vague sentence is gone");
  assert.doesNotMatch(row, /waiting on the rating/);
});

test("11b. the same frail body WITHOUT ceilings that stop it is a young man who can grow into the move: preparation is allowed (B204 Task 3)", () => {
  const young = card({ speed: 30, strength: 30, stamina: 30, block: 30, steal: 70, paint: 80, mid: 80, three: 80 });
  const node = Object.values(SKILL_TREE_BY_ID).find((n) => n.tier === 1 && !canRetainSkill(young, n.id));
  assert.ok(node);
  assert.equal(prepareBlocker(save(5), young, node.id), null, "his ceilings reach it: that is what preparing is for");
  assert.equal(paidOf(prepare(save(5), young, node.id), node.id), 1);
  assert.match(skillTreeHtml({ reborn: save(5), card: young, lang: "en" }), new RegExp(`data-prep-tree="${node.id}"`), "the invest button is there");
  // a veteran with the same body has no development budget left to grow with (not over the move's age limit, just out of road): refused
  assert.equal(prepareBlocker(save(5), { ...young, age: 34 }, node.id), "potential");
});

test("12. nothing behind a link his body can never keep takes fragments either (the chain is dead until that link is possible)", () => {
  const frail = card({ speed: 30, strength: 30, stamina: 30, block: 30, steal: 70, paint: 80, mid: 80, three: 80, ceilings: { speed: 40, strength: 40, stamina: 40, block: 40 } });
  const tail = Object.values(SKILL_TREE_BY_ID).find((n) => n.requires && !canRetainSkill(frail, n.requires) && canRetainSkill(frail, n.id));
  assert.ok(tail, "the fixture finds a retainable move whose prerequisite the frail body cannot keep");
  assert.equal(prepareBlocker(save(5), frail, tail.id), "chain");
  assert.throws(() => prepare(save(5), frail, tail.id), /chain/);
  assert.doesNotMatch(skillTreeHtml({ reborn: save(5), card: frail, lang: "en" }), new RegExp(`data-prep-tree="${tail.id}"`));
  // the same move, with the prerequisite already his: the chain is not dead, so it takes fragments
  assert.equal(prepareBlocker(save(5), { ...frail, skills: [tail.requires] }, tail.id), null);
});

test("13. the tree says where each node stands for this hero: within reach later, out of reach, ruled out by age, or a closed road (B204 Task 3)", () => {
  const frailCeil = { speed: 40, strength: 40, stamina: 40, block: 40 };
  const frail = card({ speed: 30, strength: 30, stamina: 30, block: 30, steal: 70, paint: 80, mid: 80, three: 80 });
  const row = (c, id, lang = "en") => skillTreeHtml({ reborn: save(5), card: c, lang }).match(new RegExp(`<li data-skill="${id}".*?</li>`))[0];
  const t1 = Object.values(SKILL_TREE_BY_ID).find((n) => n.tier === 1 && !canRetainSkill(frail, n.id)).id;
  // a young man the budget can carry: within reach later, and the invest button is there
  const future = row(frail, t1);
  assert.match(future, /data-access="future"/);
  assert.match(future, /data-testid="skill-access"[^>]*>Within reach later/);
  assert.match(future, /data-prep-tree=/);
  // the same body whose ceilings stop short: out of reach, no button, and it says so
  const potential = row({ ...frail, ceilings: frailCeil }, t1);
  assert.match(potential, /data-access="potential"/);
  assert.match(potential, /Out of reach: with your ceilings and the years left/);
  assert.doesNotMatch(potential, /data-prep-tree=/);
  // too old for the move: his body, named by the number
  const old = row(card({ age: 38, ceilings: { speed: 99, strength: 99, stamina: 99, block: 99 } }), "poster_slam");
  assert.match(old, /data-access="body"/);
  assert.match(old, /Your body rules it out: Age 38 \/ ≤33/);
  // a node behind a link he can never hold: the road is closed, naming the link
  const closed = { ...frail, ceilings: frailCeil };
  const tail = Object.values(SKILL_TREE_BY_ID).find((n) => n.requires && !canRetainSkill(closed, n.requires) && canRetainSkill(closed, n.id));
  assert.ok(tail, "the fixture finds a move that is fine on its own whose prerequisite he can never hold");
  const chain = row(closed, tail.id);
  assert.match(chain, /out of your reach: this road is closed/);
  assert.doesNotMatch(chain, /first<\/small>/, "and it is not also told to unlock that link first: that advice is moot");
  assert.doesNotMatch(potential, /first<\/small>/, "nor a node he can never hold, whatever sits in front of it");
  assert.match(future, /Within reach later/, "while one he can still reach keeps its ordinary blocker line");
  // Chinese reads as Chinese, and an owned or buyable node carries no access line
  assert.match(row({ ...frail, ceilings: frailCeil }, t1, "zh"), /潜力不足：以你的成长上限和剩余年份/);
  assert.doesNotMatch(skillTreeHtml({ reborn: save(5), card: card(), lang: "en" }).match(/<li data-skill="bully_step".*?<\/li>/)[0], /skill-access/);
});
