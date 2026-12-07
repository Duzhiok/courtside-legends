/**
 * B234 A: aim a week's training at a skill he does not have yet (js/reborn/aim.js).
 * Pins: the single definition of "what this skill still needs" (skillTree.aimAttributes) agrees with skillAccess; which skills can be aimed at and why the others cannot;
 * the price, the one-a-week slot, the three-rating cap; what the week then trains (the levels the plain focus would give, only pointed elsewhere, ceilings still binding);
 * old saves; the panel in both languages; a real played week.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { SPECIALIZE_COST, activeSpecialty, buyAimedSpecialization, buySpecialization, fragmentLedger, specialSlotBlocker, specialtyAttributes } from "../js/reborn/fragments.js";
import { AIM_MAX_ATTRIBUTES, aimBlocker, aimable, buyAim } from "../js/reborn/aim.js";
import { ACCESS, aimAttributes, skillAccess } from "../js/reborn/skillTree.js";
import { SKILL_TREE } from "../js/data/skillTree.js";
import { CUSTOM_ATTRIBUTES } from "../js/reborn/customPlayer.js";
import { buildPlayerCard } from "../js/reborn/identity.js";
import { chooseFocus, trainingPlan } from "../js/reborn/training.js";
import { rolloverSeason } from "../js/reborn/contract.js";
import { buildSeason, playGame } from "../js/reborn/season.js";
import { awardGrowth } from "../js/career/playerGrowth.js";
import { GROWTH_XP_PER_LEVEL } from "../js/career/balance.js";
import { createRebornFromChoice } from "../js/ui/reborn/creation.js";
import { newSpec } from "../js/ui/reborn/customBuilder.js";
import { aimClick, fragmentsPanelHtml, fragmentsReportLines } from "../js/ui/reborn/fragmentsView.js";

const ROWS = JSON.parse(readFileSync(new URL("../js/data/roster.json", import.meta.url), "utf8")).players;
const HEIGHT = { playmaker: 188, scorer: 193, defender: 200, rebounder: 205, allround: 198, sniper: 196, rimProtector: 210, inside: 208 };
const YEAR = 2001;
const cardOf = (reborn, year = YEAR) => buildPlayerCard(reborn.identity, ROWS, { growth: reborn.player.growth, season: year, extraSkills: [] });
const hero = (arch, k = 0, balance = 20) => {
  const spec = { ...newSpec({ archetype: arch, origin: "rookie", heightCm: HEIGHT[arch] }), name: `AIM-${arch}-${k}`, age: 20 };
  const r = createRebornFromChoice({ seed: `aimt-${arch}-${k}`, rows: ROWS, choice: { startYear: YEAR, destiny: "custom", spec } });
  r.player.fragments = { balance, history: [] };
  return r;
};
const withBalance = (reborn, balance) => ({ ...reborn, player: { ...reborn.player, fragments: { balance, history: [] } } });
const ARCHS = Object.keys(HEIGHT);
const everyone = () => ARCHS.map((arch) => hero(arch));

/** The first (hero, skill) in `state`, searched over every archetype and every tree node: a state is found, never assumed. */
function findState(state) {
  for (const reborn of everyone()) {
    const card = cardOf(reborn);
    for (const node of SKILL_TREE) if (skillAccess(reborn, card, node.id)?.state === state) return { reborn, card, skillId: node.id };
  }
  return null;
}

test("1. aimAttributes is the same question skillAccess asks: a FUTURE skill always has ratings to raise, they are real ratings, and an unknown id is null", () => {
  let future = 0;
  for (const reborn of everyone()) {
    const card = cardOf(reborn);
    for (const node of SKILL_TREE) {
      const raising = aimAttributes(card, node.id);
      assert.ok(Array.isArray(raising), node.id);
      for (const a of raising) assert.ok(CUSTOM_ATTRIBUTES.includes(a), `${node.id}: ${a} is a trainable rating`);
      if (skillAccess(reborn, card, node.id)?.state === ACCESS.FUTURE) { future += 1; assert.ok(raising.length > 0, `${node.id} is future so something must be raised`); }
    }
  }
  assert.ok(future >= 8, `the premise: real heroes have skills they can still reach (${future})`);
  assert.equal(aimAttributes(cardOf(hero("inside")), "no_such_skill"), null);
});

test("2. aimable lists only FUTURE skills, each with its ratings (at most three), the fewest to raise first; never an owned, buyable-now or unreachable one", () => {
  for (const reborn of everyone()) {
    const card = cardOf(reborn);
    const list = aimable(reborn, card);
    for (const { skillId, attributes } of list) {
      assert.equal(skillAccess(reborn, card, skillId).state, ACCESS.FUTURE, skillId);
      assert.ok(attributes.length >= 1 && attributes.length <= AIM_MAX_ATTRIBUTES, `${skillId}: ${attributes}`);
      assert.deepEqual(attributes, aimAttributes(card, skillId).slice(0, AIM_MAX_ATTRIBUTES), "the ratings are the shared definition's");
    }
    const sizes = list.map((a) => a.attributes.length);
    assert.deepEqual(sizes, [...sizes].sort((a, b) => a - b), "fewest ratings first");
    assert.equal(new Set(list.map((a) => a.skillId)).size, list.length, "no skill twice");
  }
  assert.ok(everyone().some((r) => aimable(r, cardOf(r)).length > 0), "the premise: somebody has something to aim at");
});

test("3. the blocker, reason by reason: no-focus, already, unknown, owned, now, prerequisite/potential/body/exclusive, short; null only when it can be bought", () => {
  const f = findState(ACCESS.FUTURE);
  assert.ok(f, "premise: a FUTURE case exists");
  const { reborn, card, skillId } = f;
  assert.equal(aimBlocker(reborn, 1, card, skillId), "no-focus");
  const focused = chooseFocus(reborn, "defense", 1);
  assert.equal(aimBlocker(focused, 1, card, skillId), null);
  assert.equal(aimBlocker({ ...focused, player: { ...focused.player, fragments: { balance: SPECIALIZE_COST - 1, history: [] } } }, 1, card, skillId), "short");
  assert.equal(aimBlocker(focused, 1, card, "no_such_skill"), "unknown");
  assert.equal(aimBlocker(buyAim(focused, 1, card, skillId), 1, card, skillId), "already", "one a week");
  for (const state of [ACCESS.NOW, ACCESS.PREREQUISITE, ACCESS.POTENTIAL, ACCESS.BODY, ACCESS.EXCLUSIVE, ACCESS.OWNED]) {
    const c = findState(state);
    if (!c) continue; // a state no archetype hits is not a test failure
    const r = chooseFocus(c.reborn, "defense", 1);
    assert.equal(aimBlocker(r, 1, c.card, c.skillId), state, `${state} is refused with its own name`);
  }
  assert.ok([ACCESS.NOW, ACCESS.POTENTIAL, ACCESS.PREREQUISITE].some((s) => findState(s)), "premise: at least one refused state was really exercised");
});

test("4. buyAim: exactly the specialisation's price, the week's slot taken, the skill and its ratings recorded, the input untouched, a blocked buy throws", () => {
  const { reborn, card, skillId } = findState(ACCESS.FUTURE);
  const focused = chooseFocus(reborn, "defense", 1);
  const bought = buyAim(focused, 1, card, skillId);
  const ledger = fragmentLedger(bought);
  assert.equal(ledger.balance, fragmentLedger(focused).balance - SPECIALIZE_COST);
  assert.equal(ledger.specialWeek, 1);
  assert.equal(ledger.specialSkill, skillId);
  assert.deepEqual(ledger.specialAttrs, aimAttributes(card, skillId).slice(0, AIM_MAX_ATTRIBUTES));
  assert.equal(fragmentLedger(focused).specialWeek, null, "input untouched");
  assert.throws(() => buyAim(bought, 1, card, skillId), /aim unavailable: already/);
  assert.throws(() => buyAim(reborn, 1, card, skillId), /aim unavailable: no-focus/);
  assert.equal(specialSlotBlocker(bought, 1), "already");
  assert.equal(specialSlotBlocker(bought, 2), "no-focus", "next week needs its own focus");
});

test("5. the low-level purchase refuses a malformed plan: none, four, not strings; and short, and an already spent week", () => {
  const focused = chooseFocus(hero("inside"), "defense", 1);
  for (const bad of [[], ["a", "b", "c", "d"], [1, 2], "mid", null, undefined]) assert.throws(() => buyAimedSpecialization(focused, 1, "x", bad), /one to three attributes/, JSON.stringify(bad));
  assert.throws(() => buyAimedSpecialization({ ...focused, player: { ...focused.player, fragments: { balance: 1, history: [] } } }, 1, "x", ["mid"]), /short/);
  const spent = buyAimedSpecialization(focused, 1, "x", ["mid"]);
  assert.throws(() => buyAimedSpecialization(spent, 1, "x", ["mid"]), /already/);
});

test("6. the readers: an aimed week trains the aimed ratings; a plain specialisation still trains its family; the week ends the aim; no focus means no aim", () => {
  const { reborn, card, skillId } = findState(ACCESS.FUTURE);
  const aimed = buyAim(chooseFocus(reborn, "defense", 1), 1, card, skillId);
  const attrs = fragmentLedger(aimed).specialAttrs;
  assert.equal(activeSpecialty(aimed, 1), skillId, "an aimed skill has no awakening family, and is still the week's specialty");
  assert.deepEqual(specialtyAttributes(aimed, 1), attrs);
  assert.deepEqual(trainingPlan(aimed, 1)[aimed.identity.bref], { focus: "defense", attributes: attrs });
  assert.equal(activeSpecialty(aimed, 2), null);
  assert.deepEqual(trainingPlan(aimed, 2)[aimed.identity.bref], { focus: "defense" });
  // a plain one is unchanged, and carries no aim
  const plain = buySpecialization(chooseFocus(withBalance(hero("inside"), 9), "defense", 1), 1, { skills: ["rainmaker"] }, "rainmaker");
  assert.equal(fragmentLedger(plain).specialAttrs, null);
  assert.deepEqual(specialtyAttributes(plain, 1), ["three"]);
  // a week whose focus was never chosen again (the training week differs) is no aim
  const stale = { ...aimed, player: { ...aimed.player, training: { focus: "defense", week: 0 } } };
  assert.equal(activeSpecialty(stale, 1), null);
});

test("7. a week of growth: the aimed ratings get the levels the plain focus would have given, nothing extra, and a rating at its ceiling takes none", () => {
  const player = { id: "p1", bref: "testpl01", season: 1997, age: 20, three: 60, mid: 60, scoring: 60, pass: 60, defense: 60, steal: 60, block: 60, rebound: 60, strength: 60 };
  const growth = { testpl01: { year: 1997, xp: GROWTH_XP_PER_LEVEL * 6, levels: 0, deltas: {} } };
  const run = (plan, who = player) => awardGrowth({ growth, plans: { testpl01: plan }, year: 1997, players: [who], lines: [{ id: "p1", min: 48, score: 40 }] });
  const plain = run({ focus: "defense" });
  const aimed = run({ focus: "defense", attributes: ["rebound", "strength"] });
  const levels = (out) => Object.values(out.growth.testpl01.deltas).reduce((a, b) => a + b, 0);
  assert.equal(levels(aimed), levels(plain), "the same number of levels: the aim moves them, it does not add");
  assert.ok(levels(aimed) >= 2, "the premise: more than one level was earned");
  assert.deepEqual(Object.keys(aimed.growth.testpl01.deltas).sort(), ["rebound", "strength"], "and all of them went to the aimed ratings");
  assert.ok(Object.keys(plain.growth.testpl01.deltas).every((a) => ["defense", "steal", "block"].includes(a)), "the plain focus never touches rebound or strength: the hole");
  const capped = run({ focus: "defense", attributes: ["rebound", "strength"] }, { ...player, ceilings: { rebound: 60, strength: 62 } });
  assert.ok((capped.growth.testpl01.deltas.rebound || 0) === 0, "rebound is at its ceiling");
  assert.ok((capped.growth.testpl01.deltas.strength || 0) <= 2, "strength stops at 62");
});

test("8. an old save, or a damaged ledger, reads no aim: missing, empty, wrong type are null; more than three are cut to three", () => {
  const base = hero("inside");
  for (const bad of [undefined, null, [], "mid", [1, 2], ["mid", 3], {}]) {
    const r = { ...base, player: { ...base.player, fragments: { balance: 5, specialWeek: 1, specialSkill: "x", specialAttrs: bad, history: [] } } };
    assert.equal(fragmentLedger(r).specialAttrs, null, JSON.stringify(bad));
  }
  const many = { ...base, player: { ...base.player, fragments: { balance: 5, specialAttrs: ["a", "b", "c", "d", "e"], history: [] } } };
  assert.deepEqual(fragmentLedger(many).specialAttrs, ["a", "b", "c"]);
});

test("9. the summer clears the aim like every weekly purchase", () => {
  const { reborn, card, skillId } = findState(ACCESS.FUTURE);
  const aimed = buyAim(chooseFocus(reborn, "defense", 1), 1, card, skillId);
  assert.ok(fragmentLedger(aimed).specialAttrs);
  const season = { ...buildSeason(aimed, ROWS), league: false };
  const next = rolloverSeason(aimed, { year: season.year, rows: ROWS });
  const ledger = fragmentLedger(next.reborn || next);
  assert.equal(ledger.specialAttrs, null);
  assert.equal(ledger.specialSkill, null);
  assert.equal(ledger.specialWeek, null);
});

test("10. the panel: a button per reachable skill with its ratings, in both languages; the aimed week shows what it aims at; a hero with nothing to aim at sees no block; the click works and a blocked click is null", () => {
  const { reborn, card, skillId } = findState(ACCESS.FUTURE);
  const focused = chooseFocus(reborn, "defense", 1);
  const panel = (r, lang) => fragmentsPanelHtml({ reborn: r, week: 1, card, lang });
  const zh = panel(focused, "zh");
  const en = panel(focused, "en");
  assert.match(zh, /data-aim="/);
  assert.match(zh, /瞄准一个技能/);
  assert.match(en, /Aim at a skill/);
  assert.doesNotMatch(en.replace(/<[^>]+>/g, ""), /[\u4e00-\u9fff]/, "no Chinese in the English panel");
  assert.ok(aimable(focused, card).slice(0, 4).every((t) => zh.includes(`data-aim="${t.skillId}"`)), "the nearest four are listed");
  const aimed = buyAim(focused, 1, card, skillId);
  for (const lang of ["zh", "en"]) {
    const html = panel(aimed, lang);
    assert.match(html, new RegExp(`data-aim-on="${skillId}"`));
    assert.doesNotMatch(html, /data-aim="/, "no buttons once the week's aim is spent");
  }
  // a hero who ALSO owns a family skill: the plain specialisation block must not claim an aimed week as its own ("Specialising this week: X ()")
  const owner = { ...card, skills: [...(card.skills || []), "rainmaker"] };
  for (const lang of ["zh", "en"]) assert.doesNotMatch(fragmentsPanelHtml({ reborn: aimed, week: 1, card: owner, lang }), /data-specialty-on/, "the aimed week is aimHtml's, not the plain block's");
  const click = (r, id) => aimClick({ target: { closest: (sel) => (sel === "[data-aim]" ? { dataset: { aim: id } } : null) } }, r, 1, card);
  const after = click(focused, skillId);
  assert.equal(fragmentLedger(after).specialSkill, skillId);
  assert.equal(click(aimed, skillId), null, "a blocked click is null, never a throw");
  assert.equal(aimClick({ target: { closest: () => null } }, focused, 1, card), null);
  assert.equal(aimClick(null, focused, 1, card), null);
  // a card with nothing reachable: no block at all
  const empty = hero("inside");
  const none = { ...cardOf(empty), ...Object.fromEntries(CUSTOM_ATTRIBUTES.map((a) => [a, 1])), ceilings: Object.fromEntries(CUSTOM_ATTRIBUTES.map((a) => [a, 1])) };
  assert.equal(aimable(empty, none).length, 0, "premise: nothing is reachable with every ceiling at 1");
  assert.doesNotMatch(fragmentsPanelHtml({ reborn: chooseFocus(empty, "defense", 1), week: 1, card: none, lang: "en" }), /Aim at a skill/);
});

test("11. the post-game line names the aimed ratings, from the report, in both languages", () => {
  const report = { specialty: "block_artist", specialtyAttrs: ["rebound", "strength"] };
  const zh = fragmentsReportLines(report, "zh").join("|");
  const en = fragmentsReportLines(report, "en").join("|");
  assert.match(zh, /篮板、力量/);
  assert.match(en, /rebounding, strength/);
  assert.doesNotMatch(en, /[\u4e00-\u9fff]/);
});

test("12. a REAL played week: the aimed week's levels go to the aimed ratings (or none were earned), the report says what it aimed at, the same hero without the aim gets the focus's ratings", async () => {
  const { reborn: base, card, skillId } = findState(ACCESS.FUTURE);
  const attrs = aimAttributes(card, skillId).slice(0, AIM_MAX_ATTRIBUTES);
  const play = async (aim) => {
    let cur = chooseFocus(structuredClone(base), "defense", 1);
    if (aim) cur = buyAim(cur, 1, card, skillId);
    const season = { ...buildSeason(cur, ROWS), league: false };
    // banked XP worth three levels, so the four games really level something (the season's cap still applies)
    cur.player.growth = { ...(cur.player.growth || {}), [cur.identity.bref]: { year: season.year, xp: GROWTH_XP_PER_LEVEL * 3, levels: 0, deltas: {} } };
    let last = null;
    for (let i = 0; i < 4; i++) { const g = await playGame(cur, season, ROWS, { participation: { getMode: () => "auto" } }); cur = g.reborn; last = g.report; }
    return { cur, last };
  };
  const control = await play(false);
  const aimed = await play(true);
  assert.equal(control.last.specialty, null);
  assert.equal(aimed.last.specialty, skillId);
  assert.deepEqual(aimed.last.specialtyAttrs, attrs);
  const deltas = (r) => r.cur.player.growth?.[r.cur.identity.bref]?.deltas || {};
  for (const a of Object.keys(deltas(aimed))) assert.ok(attrs.includes(a), `an aimed week levelled ${a}, which is not what he aimed at (${attrs})`);
  for (const a of Object.keys(deltas(control))) assert.ok(["defense", "steal", "block"].includes(a), `the plain defense week levelled ${a}`);
  assert.ok(Object.values(deltas(aimed)).reduce((a, b) => a + b, 0) >= 1, "the premise: the aimed week really levelled something");
  assert.ok(Object.values(deltas(control)).reduce((a, b) => a + b, 0) >= 1, "and so did the control");
});
