/**
 * B234 B: a bigger summer for fragments (js/reborn/summerBoost.js).
 * Pins: the price by age, who may buy and why not, that the ledger holds it and the rollover clears it, that the summer the player is shown (seasonDevelopment) is the one
 * the boost changes and the rollover applies, that it never passes a ceiling, old/garbage ledgers, the panel in both languages and the click.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { SUMMER_BOOST, buySummerBoost, summerBoostBlocker, summerBoostBonus, summerBoostPrice } from "../js/reborn/summerBoost.js";
import { fragmentLedger } from "../js/reborn/fragments.js";
import { BOOST_SOURCE_CAP, MULTIPLIER_CAP, combineGrowthBoosts, developOffseason } from "../js/reborn/development.js";
import { buildPlayerCard } from "../js/reborn/identity.js";
import { rolloverSeason, seasonDevelopment } from "../js/reborn/contract.js";
import { CUSTOM_ATTRIBUTES } from "../js/reborn/customPlayer.js";
import { createRebornFromChoice } from "../js/ui/reborn/creation.js";
import { newSpec } from "../js/ui/reborn/customBuilder.js";
import { fragmentsPanelHtml, summerClick } from "../js/ui/reborn/fragmentsView.js";

const ROWS = JSON.parse(readFileSync(new URL("../js/data/roster.json", import.meta.url), "utf8")).players;
const YEAR = 2001;
const hero = (age = 20, balance = 40) => {
  const reborn = createRebornFromChoice({ seed: `sb-${age}`, rows: ROWS, choice: { startYear: YEAR, destiny: "custom", spec: { ...newSpec({ archetype: "allround", origin: "rookie" }), name: `SB-${age}`, age } } });
  reborn.player.fragments = { balance };
  reborn.player.seasonLog = Array.from({ length: 82 }, (_, g) => ({ year: reborn.player.seasonYear, game: g + 1, min: 28, pts: 14, reb: 5, ast: 3, stl: 1, blk: 0.5, gs: 10, ...((g + 1) % 4 === 0 ? { trained: true } : {}) }));
  return reborn;
};
const cardOf = (reborn) => buildPlayerCard(reborn.identity, ROWS, { growth: reborn.player.growth, season: reborn.player.seasonYear });
const steps = (summer) => Object.values(summer.deltas).reduce((s, v) => s + v, 0);

test("price follows the age budget: 16 up to 23, 8 up to 27, 3 after; an unknown age prices as prime", () => {
  assert.deepEqual([19, 23, 24, 27, 28, 35].map(summerBoostPrice), [16, 16, 8, 8, 3, 3]);
  assert.equal(summerBoostPrice(NaN), 8);
  assert.equal(summerBoostPrice(undefined), 8);
});

test("the boost is one entry of the shared source table and the total stays capped", () => {
  assert.equal(SUMMER_BOOST, BOOST_SOURCE_CAP.fragments);
  assert.equal(SUMMER_BOOST, 0.1);
  assert.equal(combineGrowthBoosts({ fragments: SUMMER_BOOST }), 1.1);
  assert.equal(combineGrowthBoosts({ fragments: 5, academy: 5, mentor: 5, coach: 5, rehab: 5 }), MULTIPLIER_CAP);
});

test("blocker: no summer growth for a hero with a real next card, one a season, and the price", () => {
  const r = hero(20, 40);
  assert.equal(summerBoostBlocker(r, { applies: false, age: 20 }), "no-summer-growth");
  assert.equal(summerBoostBlocker(r, { applies: true, age: 20 }), null);
  assert.equal(summerBoostBlocker(hero(20, 15), { applies: true, age: 20 }), "short");
  assert.equal(summerBoostBlocker(hero(20, 16), { applies: true, age: 20 }), null);
  assert.equal(summerBoostBlocker(hero(20, 3), { applies: true, age: 30 }), null);
  assert.equal(summerBoostBlocker(buySummerBoost(r, { applies: true, age: 20 }), { applies: true, age: 20 }), "already");
});

test("buying pays the age price once, flags the ledger, never edits its input, and throws when blocked", () => {
  const r = hero(20, 40);
  const before = structuredClone(r);
  const next = buySummerBoost(r, { applies: true, age: 20 });
  assert.deepEqual(r, before);
  assert.equal(fragmentLedger(next).balance, 24);
  assert.equal(fragmentLedger(next).summerBoost, true);
  assert.equal(summerBoostBonus(next), 0.1);
  assert.equal(summerBoostBonus(r), 0);
  assert.throws(() => buySummerBoost(next, { applies: true, age: 20 }), /already/);
  assert.throws(() => buySummerBoost(r, { applies: false, age: 20 }), /no-summer-growth/);
  assert.throws(() => buySummerBoost(hero(20, 1), { applies: true, age: 20 }), /short/);
  assert.equal(fragmentLedger(buySummerBoost(hero(20, 40), { applies: true, age: 30 })).balance, 37);
});

test("the summer the player is shown is the one the boost changes, and the rollover applies exactly that and then clears the flag", () => {
  const plain = hero(20);
  const bought = buySummerBoost(plain, { applies: true, age: 20 });
  const a = seasonDevelopment(plain, { year: YEAR, players: ROWS });
  const b = seasonDevelopment(bought, { year: YEAR, players: ROWS });
  assert.ok(a && b, "a custom hero has summer growth");
  assert.ok(b.points > a.points, `points ${a.points} -> ${b.points}`);
  assert.ok(steps(b) >= steps(a) + 1, `steps ${steps(a)} -> ${steps(b)}`);
  const rolled = rolloverSeason(bought, { year: YEAR, players: ROWS });
  const dev = rolled.reborn.player.development;
  assert.equal(dev.points, b.points, "the rollover gives the points the preview promised");
  assert.deepEqual(dev.spent, b.spent, "and buys the steps it promised");
  assert.equal(fragmentLedger(rolled.reborn).summerBoost, false, "the next summer must be bought again");
  assert.equal(fragmentLedger(rolled.reborn).balance, 24, "the balance carries over");
});

test("a boost scales the points, never a ceiling: at every ceiling nothing is bought and the points are stranded", () => {
  const r = hero(20);
  const card = cardOf(r);
  const capped = { ...card, ceilings: Object.fromEntries(CUSTOM_ATTRIBUTES.map((a) => [a, card[a]])) };
  const out = developOffseason({ card: capped, log: r.player.seasonLog, year: YEAR, multiplier: combineGrowthBoosts({ fragments: SUMMER_BOOST }) });
  assert.deepEqual(out.deltas, {});
  assert.ok(out.unspent > 0);
  const roomy = developOffseason({ card, log: r.player.seasonLog, year: YEAR, multiplier: 1.1 });
  for (const [a, n] of Object.entries(roomy.deltas)) assert.ok(card[a] + n <= Math.max(card[a], card.ceilings?.[a] ?? 99), a);
});

test("old saves and garbage ledgers read as not bought", () => {
  assert.equal(fragmentLedger({ player: {} }).summerBoost, false);
  assert.equal(fragmentLedger({ player: { fragments: { balance: 5 } } }).summerBoost, false);
  for (const junk of ["yes", 1, {}, [], null]) assert.equal(summerBoostBonus({ player: { fragments: { balance: 5, summerBoost: junk } } }), 0);
});

test("panel: absent when the summer does not apply, a priced button when it does, the bought line after, in both languages", () => {
  const r = hero(20, 40);
  const card = cardOf(r);
  const panel = (reborn, lang, summerApplies) => fragmentsPanelHtml({ reborn, week: 1, card: { ...card, age: 20 }, lang, summerApplies });
  assert.ok(!panel(r, "en", false).includes("data-summer-boost"));
  assert.ok(!panel(r, "en", false).includes("data-summer-on"));
  const en = panel(r, "en", true);
  assert.match(en, /data-summer-boost(?! disabled)/);
  assert.match(en, /Buy \(−16\)/);
  assert.match(en, /never past your potential/);
  assert.match(panel(r, "zh", true), /买下 \(−16\)/);
  assert.match(panel(hero(20, 5), "en", true), /data-summer-boost disabled/);
  const done = buySummerBoost(r, { applies: true, age: 20 });
  assert.match(panel(done, "en", true), /data-summer-on/);
  assert.ok(!panel(done, "en", true).includes("data-summer-boost"));
  assert.match(panel(done, "zh", true), /已买/);
});

test("click: the button buys, anything else or a blocked buy gives null", () => {
  const r = hero(20, 40);
  const card = { ...cardOf(r), age: 20 };
  const click = (sel) => ({ target: { closest: (s) => (s === sel ? { dataset: {} } : null) } });
  const next = summerClick(click("[data-summer-boost]"), r, card, true);
  assert.equal(fragmentLedger(next).summerBoost, true);
  assert.equal(summerClick(click("[data-aim]"), r, card, true), null);
  assert.equal(summerClick(click("[data-summer-boost]"), r, card, false), null);
  assert.equal(summerClick(click("[data-summer-boost]"), next, card, true), null);
});
