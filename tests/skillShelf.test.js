/**
 * B219 C: a free awakening is never lost to a full card. The 7-skill limit stays; a learned skill can be SHELVED (still mastered, off the card),
 * which frees the slot the waiting awakening needs. Pure rules, the awakening loop, the tree's prerequisite, and a real Reborn game.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { AWAKENING_RULES, normalizeAwakeningState, recordGame } from "../js/career/player/signatureAwakening.js";
import { SKILL_PACKS, canRetainSkill, isLearnableSkill, skillSlotsFull } from "../js/data/skills.js";
import { SKILL_TREE } from "../js/data/skillTree.js";
import { canUnlock, ownedTreeSkillIds } from "../js/reborn/skillTree.js";
import { effectiveExtras, learnedIds, shelfOf, shelvable, shelve, unshelve, unshelveBlocker, waitingForSlot } from "../js/reborn/skillShelf.js";
import { createRebornState } from "../js/reborn/identity.js";
import { buildSeason, playGame } from "../js/reborn/season.js";

const ROWS = JSON.parse(readFileSync(new URL("../js/data/roster.json", import.meta.url), "utf8")).players;
const ATHLETE = {
  skills: [], age: 22, heightCm: 211, speed: 80, stamina: 85, steal: 65, block: 80, strength: 88,
  paint: 72, mid: 68, three: 70, pass: 70, defense: 70, rebound: 72, handle: 70, offDribble: 70,
  intangibles: { motor: 75 },
};
const TARGET = AWAKENING_RULES.find((r) => r.abilityMet(ATHLETE) && isLearnableSkill(r.skillId) && canRetainSkill(ATHLETE, r.skillId)).skillId;
const SEVEN = Object.keys(SKILL_PACKS).filter((id) => id !== TARGET && isLearnableSkill(id) && canRetainSkill(ATHLETE, id)).slice(0, 7);
const fullCard = (skills = SEVEN) => ({ ...ATHLETE, skills });
const awakened = (ids, season = 1997) => ({ version: 1, season: 1997, form: [], ready: [], awakened: ids.map((skillId) => ({ skillId, source: "awakened", game: "g0", season, evidence: {} })) });
const hero = (over = {}) => ({ player: { seasonYear: 1997, fragments: { balance: 10, history: [] }, awakening: awakened([]), ...over } });
const EVIDENCE = { min: 30, game: "g1", season: 1997 };

test("0. the fixture is what the tests say it is: seven skills fill the card, the target is an awakening this body can hold", () => {
  assert.equal(SEVEN.length, 7);
  assert.ok(skillSlotsFull(fullCard()), "seven skills: full");
  assert.ok(!skillSlotsFull(fullCard(SEVEN.slice(0, 6))));
  assert.ok(TARGET && !SEVEN.includes(TARGET));
});

test("1. an old save has no shelf; a broken one reads as empty; only learned skills can be shelved, once, and the input is never touched", () => {
  assert.deepEqual(shelfOf({}), []);
  assert.deepEqual(shelfOf({ player: { skillShelf: { ids: "nope" } } }), []);
  assert.deepEqual(shelfOf({ player: { skillShelf: { ids: ["a", 7, null, "a"] } } }), ["a"]);
  const r = hero({ awakening: awakened([SEVEN[0]]), skillTree: { version: 1, unlocked: [{ skillId: SEVEN[1], source: "tree" }] } });
  const frozen = JSON.stringify(r);
  assert.deepEqual(learnedIds(r).sort(), [SEVEN[0], SEVEN[1]].sort());
  assert.equal(shelve(r, "innate_or_unknown"), r, "an innate or unknown skill is the card's own: nothing happens");
  const one = shelve(r, SEVEN[0]);
  assert.deepEqual(shelfOf(one), [SEVEN[0]]);
  assert.equal(shelve(one, SEVEN[0]), one, "shelving twice changes nothing");
  assert.deepEqual(shelfOf(shelve(one, SEVEN[1])), [SEVEN[0], SEVEN[1]]);
  assert.equal(JSON.stringify(r), frozen, "the input was not mutated");
});

test("2. with an empty shelf the card is built from exactly what it was built from before (awakened, then the tree's when the experiment is on)", () => {
  const r = hero({ awakening: awakened(["x1", "x2"]), skillTree: { version: 1, unlocked: [{ skillId: "t1", source: "tree" }] } });
  assert.deepEqual(effectiveExtras(r), ["x1", "x2"], "tree off: awakened only (the tree's purchases were never on the card)");
  assert.deepEqual(effectiveExtras(r, { tree: true }), ["x1", "x2", "t1"]);
  const shelved = shelve(shelve(r, "x2"), "t1");
  assert.deepEqual(effectiveExtras(shelved, { tree: true }), ["x1"], "what is on the shelf is off the card");
});

test("3. SHELVED IS STILL MASTERED: it counts as owned for a prerequisite, it cannot be bought a second time, and nothing is refunded", () => {
  const [t1] = SKILL_TREE.filter((n) => !n.requires);
  const child = SKILL_TREE.find((n) => n.requires === t1.id);
  const r = hero({ skillTree: { version: 1, unlocked: [{ skillId: t1.id, source: "tree" }] } });
  const shelved = shelve(r, t1.id);
  assert.ok(ownedTreeSkillIds(shelved, fullCard([])).includes(t1.id), "still owned");
  assert.equal(canUnlock(shelved, fullCard([]), t1.id), "owned", "not buyable twice");
  assert.notEqual(canUnlock(shelved, ATHLETE, child.id), "prerequisite", "a node built on the shelved one still has its prerequisite");
  assert.equal(shelved.player.fragments.balance, r.player.fragments.balance, "not refunded, not exchanged");
  // The case only the shelf itself can answer: awakened before the tree existed, so it is NOT in the tree's ledger, and once shelved it is off the card too.
  const old = shelve(hero({ awakening: awakened([t1.id]) }), t1.id);
  assert.deepEqual(old.player.skillTree, undefined, "fixture: nothing in the tree ledger");
  assert.ok(ownedTreeSkillIds(old, fullCard([])).includes(t1.id), "a shelved awakening is still owned");
  assert.notEqual(canUnlock(old, ATHLETE, child.id), "prerequisite", "and a prerequisite built on it holds");
});

test("4. waitingForSlot names a free awakening held back by NOTHING but the full card, and only that", () => {
  const ready = { ...awakened([]), ready: [{ skillId: TARGET, evidence: {} }] };
  const r = hero({ awakening: ready });
  assert.deepEqual(waitingForSlot(r, fullCard()), [TARGET]);
  assert.deepEqual(waitingForSlot(r, fullCard(SEVEN.slice(0, 6))), [], "a free slot: nothing is waiting");
  const weak = { ...fullCard(), paint: 10, mid: 10, three: 10, pass: 10, defense: 10, rebound: 10, handle: 10, offDribble: 10, steal: 10, block: 10, strength: 10, speed: 10 };
  assert.ok(!AWAKENING_RULES.find((x) => x.skillId === TARGET).abilityMet(weak), "fixture: this body lacks the rating");
  assert.deepEqual(waitingForSlot(r, weak), [], "a rating he lacks is not a slot problem: shelving something would not help it");
  assert.deepEqual(waitingForSlot(hero(), fullCard()), [], "nothing ready: nothing waiting");
});

test("5. THE POINT: a full card does not lose the awakening (it stays ready); shelving a skill lets it fire on the next game", () => {
  const ready = normalizeAwakeningState({ ...awakened([]), ready: [{ skillId: TARGET, evidence: { hit: 1 } }] });
  const held = recordGame(ready, { evidence: EVIDENCE, card: fullCard() });
  assert.deepEqual(held.awakened, [], "no slot: it does not fire");
  assert.deepEqual(held.state.ready.map((x) => x.skillId), [TARGET], "and it is NOT lost: it is still waiting");
  const freed = recordGame(held.state, { evidence: { ...EVIDENCE, game: "g2" }, card: fullCard(SEVEN.slice(0, 6)) });
  assert.deepEqual(freed.awakened.map((a) => a.skillId), [TARGET], "a slot opened (one skill shelved, so the card is built with six): it fires, the evidence kept");
  assert.deepEqual(freed.awakened[0].evidence, { hit: 1 });
});

test("6. the awakening counts slots WITHOUT the shelved awakened skills (they are mastered, not on the card)", () => {
  // Three awakened skills on the shelf (earned in an earlier season, so this season's awakening cap is not what stops it) + four on the card: the records alone say seven, the card has four.
  const state = normalizeAwakeningState({ ...awakened(SEVEN.slice(4, 7), 1990), ready: [{ skillId: TARGET, evidence: {} }] });
  const card = fullCard(SEVEN.slice(0, 4));
  const blind = recordGame(state, { evidence: EVIDENCE, card });
  assert.deepEqual(blind.awakened, [], "without being told about the shelf the records still fill the slots");
  const told = recordGame(state, { evidence: EVIDENCE, card, shelved: SEVEN.slice(4, 7) });
  assert.deepEqual(told.awakened.map((a) => a.skillId), [TARGET]);
});

test("7. bringing a shelved skill back needs a free slot and a body that still keeps it; an empty shelf is no shelf", () => {
  const r = shelve(hero({ awakening: awakened([SEVEN[0]]) }), SEVEN[0]);
  assert.equal(unshelveBlocker(r, fullCard(), SEVEN[0]), "slots-full");
  assert.throws(() => unshelve(r, fullCard(), SEVEN[0]), /slots-full/);
  assert.equal(unshelveBlocker(r, fullCard(SEVEN.slice(1, 7)), SEVEN[0]), null);
  const back = unshelve(r, fullCard(SEVEN.slice(1, 7)), SEVEN[0]);
  assert.deepEqual(shelfOf(back), []);
  assert.equal("skillShelf" in back.player, false, "nothing shelved: the save is as it was before");
  assert.equal(unshelve(back, fullCard(), SEVEN[0]), back, "not on the shelf: nothing happens");
  assert.deepEqual(shelvable(back, fullCard()), [SEVEN[0]], "learned and on the card: he could shelve it again");
});

const withMove = (seed, extra = {}) => {
  const r = createRebornState(seed, ROWS);
  return { ...r, player: { ...r.player, loadout: { version: 1, equipped: ["dream_shake"], known: ["dream_shake"], stats: {}, settled: [] }, awakening: awakened(["dream_shake"]), ...extra } };
};
const play = (reborn) => playGame(reborn, buildSeason(reborn, ROWS), ROWS, { participation: { getMode: () => "auto" } });

test("8. in a real Reborn game the shelved skill is off the card (no signature move); brought back, it is armed again", async () => {
  const on = await play(withMove("shelf-a"));
  assert.ok(on.report.signature, "control: an awakened, equipped dream_shake is in the game");
  const shelved = shelve(withMove("shelf-a"), "dream_shake");
  assert.deepEqual(effectiveExtras(shelved), []);
  const off = await play(shelved);
  assert.ok(!off.report.signature, "shelved: the card does not carry it, so there is no signature move to use");
  const back = await play(unshelve(shelved, fullCard([]), "dream_shake"));
  assert.ok(back.report.signature, "brought back: armed again");
});

// ---- the panel and its click --------------------------------------------------------------------------------------------------------------------------------
import { shelfClick, shelfHtml } from "../js/ui/reborn/shelfView.js";
const CJK = /[\u4e00-\u9fff\uff0c\uff1a\uff08\uff09\u3001\u3002\u300c\u300d]/;
const waitingHero = () => hero({ awakening: { ...awakened(SEVEN, 1990), ready: [{ skillId: TARGET, evidence: {} }] } });
const click = (reborn, card, attrs) => shelfClick({ target: { closest: () => ({ disabled: false, dataset: attrs }) } }, reborn, card);

test("9. the panel exists only when it matters: silent for an ordinary hero, a waiting awakening or a shelved skill brings it up", () => {
  assert.equal(shelfHtml({ reborn: hero(), card: fullCard(), lang: "en" }), "", "a full card and nothing waiting: nothing to say");
  const waiting = shelfHtml({ reborn: waitingHero(), card: fullCard(), lang: "en" });
  assert.match(waiting, /data-testid="shelf-waiting"/);
  assert.match(waiting, /7\/7/);
  assert.equal((waiting.match(/data-shelf="shelve"/g) || []).length, 7, "every learned skill on the card can be shelved");
  assert.ok(!CJK.test(waiting), "English is English");
  assert.ok(CJK.test(shelfHtml({ reborn: waitingHero(), card: fullCard(), lang: "zh" })), "and Chinese is Chinese");
  const shelved = shelve(hero({ awakening: awakened([SEVEN[0]]) }), SEVEN[0]);
  assert.match(shelfHtml({ reborn: shelved, card: fullCard(SEVEN.slice(1, 7)), lang: "en" }), /data-shelved="true"/);
});

test("10. a shelved skill cannot come back while the card is full: the button is disabled and says why", () => {
  const shelved = shelve(hero({ awakening: awakened([SEVEN[0]]) }), SEVEN[0]);
  const full = shelfHtml({ reborn: shelved, card: fullCard(SEVEN.slice(1, 7).concat(TARGET)), lang: "en" });
  assert.match(full, /data-shelf="unshelve"[^>]*disabled title="[^"]+"/);
  const free = shelfHtml({ reborn: shelved, card: fullCard(SEVEN.slice(1, 7)), lang: "en" });
  assert.doesNotMatch(free, /data-shelf="unshelve"[^>]*disabled/);
});

test("11. the click: shelve moves it to the shelf, bring-back needs the slot, anything else changes nothing", () => {
  const r = waitingHero();
  const one = click(r, fullCard(), { shelf: "shelve", skill: SEVEN[0] });
  assert.deepEqual(shelfOf(one), [SEVEN[0]]);
  assert.equal(click(one, fullCard(), { shelf: "unshelve", skill: SEVEN[0] }), null, "the card is full: nothing happens, and it does not throw");
  const back = click(one, fullCard(SEVEN.slice(1, 7)), { shelf: "unshelve", skill: SEVEN[0] });
  assert.deepEqual(shelfOf(back), []);
  assert.equal(shelfClick({ target: { closest: () => null } }, r, fullCard()), null, "a click elsewhere");
  assert.equal(click(r, fullCard(), { shelf: "shelve", skill: "not_learned" }), null, "an innate or unknown skill");
});

test("12. a skill name that is markup is escaped, not rendered", () => {
  const evil = "<img src=x onerror=alert(1)>";
  const html = shelfHtml({ reborn: hero({ awakening: { ...awakened([evil], 1990), ready: [] }, skillShelf: { version: 1, ids: [evil] } }), card: fullCard(SEVEN.slice(0, 6)), lang: "en" });
  assert.ok(!html.includes("<img"), "no raw tag from a skill id");
  assert.ok(html.includes("&lt;img"));
});
