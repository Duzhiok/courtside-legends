/**
 * Signature Awakening progress panel — English ability labels.
 * Regression (B146 follow-up ①, 2026-11-25): awakeningProgressHtml rendered
 * the raw Chinese abilityLabel (盖帽/篮板/传球/关键球) in both languages,
 * while progressFor already computed abilityLabelEn (Block/Rebound/Pass/
 * Clutch) with no consumer. The English panel must show the English labels
 * and no Chinese ability text; the Chinese panel must keep the Chinese ones.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { createAwakeningState } from "../js/career/player/signatureAwakening.js";
import { awakeningProgressHtml } from "../js/ui/awakeningView.js";

/** Bench big, mirroring the BIG fixture in signatureAwakening.test.js. */
const BIG = {
  id: "big1",
  bref: "big01",
  skills: [],
  block: 72,
  rebound: 70,
  pass: 45,
  clutch: 50,
  speed: 60,
  stamina: 70,
  steal: 40,
  age: 22,
  heightCm: 208,
};

const EN_LABELS = ["Block 72 / 68", "Rebound 70 / 60", "Pass 45 / 60", "Clutch 50 / 55"];
const ZH_LABELS = ["盖帽 72 / 68", "篮板 70 / 60", "传球 45 / 60", "关键球 50 / 55"];

test("awakening progress panel shows English ability labels in English mode", () => {
  const html = awakeningProgressHtml({
    awakening: createAwakeningState(1997),
    card: BIG,
    lang: "en",
  });
  for (const label of EN_LABELS) assert.ok(html.includes(label), `en panel must show ${label}`);
  for (const label of ZH_LABELS) assert.ok(!html.includes(label), `en panel must not show ${label}`);
  assert.ok(!html.includes("天赋达标") && !html.includes("天赋未达标"), "en panel must not show Chinese ability status");
});

test("awakening progress panel keeps Chinese ability labels in Chinese mode", () => {
  const html = awakeningProgressHtml({
    awakening: createAwakeningState(1997),
    card: BIG,
    lang: "zh",
  });
  for (const label of ZH_LABELS) assert.ok(html.includes(label), `zh panel must show ${label}`);
  for (const label of EN_LABELS) assert.ok(!html.includes(label), `zh panel must not show ${label}`);
});

test("'Skills held' names every skill in English in English mode (a pack carries only the Chinese name)", () => {
  const card = { ...BIG, skills: ["glove", "iron_lungs", "dream_shake"] }; // an awakened move is merged onto the card
  const state = { ...createAwakeningState(1997), awakened: [{ skillId: "dream_shake", source: "awakened", game: 1, season: 1997, evidence: {} }] };
  const en = awakeningProgressHtml({ awakening: state, card, lang: "en" });
  const held = en.slice(en.indexOf("Skills held"));
  assert.match(held, /Dream Shake/, "the awakened move is named in English");
  assert.ok(!/[\u4e00-\u9fff]/.test(held), `no Chinese in the English held list: ${held.replace(/<[^>]+>/g, " ").slice(0, 160)}`);
  assert.match(awakeningProgressHtml({ awakening: state, card, lang: "zh" }), /梦幻脚步/);
});

test("a rule whose own stat is over its line but whose athletic gate is not names the gate that blocks it (a 218cm centre: Steal 65 / 62, Speed 47 / 66)", async () => {
  const { progressFor, createAwakeningState } = await import("../js/career/player/signatureAwakening.js");
  const { unmetAthleticGates } = await import("../js/data/skills.js");
  const slow = { id: "c", bref: "x01", team: "BOS", age: 20, heightCm: 218, speed: 47, stamina: 60, steal: 65, block: 76, defense: 65, rebound: 59, strength: 74, pass: 59 };
  const gates = unmetAthleticGates(slow, "thief");
  assert.ok(gates.some((g) => g.key === "speed" && g.have === 47 && g.need === 66), JSON.stringify(gates));
  const row = progressFor(createAwakeningState(1996), slow).find((p) => p.ruleId === "thief");
  assert.equal(row.abilityMet, false);
  assert.match(row.abilityLabelEn, /Steal 65 \/ 62.* · Speed 47 \/ 66/);
  assert.match(row.abilityLabel, /抢断 65 \/ 62.* · 速度 47 \/ 66/);
  const quick = { ...slow, speed: 80, stamina: 80 };
  assert.deepEqual(unmetAthleticGates(quick, "thief"), [], "a fast player is not blocked");
  assert.doesNotMatch(progressFor(createAwakeningState(1996), quick).find((p) => p.ruleId === "thief").abilityLabelEn, / · /);
  assert.deepEqual(unmetAthleticGates(slow, "no_such_skill"), []);
});

test("the gate note never shows a rounded-up number that looks met (53.6 is 53 / 54) and never repeats the block stat the rule's own label has", async () => {
  const { progressFor, createAwakeningState } = await import("../js/career/player/signatureAwakening.js");
  const { unmetAthleticGates } = await import("../js/data/skills.js");
  const big = { id: "c", bref: "x02", team: "BOS", age: 20, heightCm: 218, speed: 47, stamina: 60, steal: 40, block: 76, defense: 65, rebound: 59, strength: 74, pass: 59 };
  for (const g of unmetAthleticGates(big, "block_artist")) assert.ok(g.have < g.need, `${g.key} ${g.have}/${g.need} must read as not met`);
  const label = progressFor(createAwakeningState(1996), big).find((p) => p.ruleId === "block_artist").abilityLabelEn;
  assert.equal(label.match(/Block/g).length, 1, label);
});
