/**
 * B234 P1: veteran upkeep (js/reborn/upkeep.js).
 * Pins: the price by age, who may buy and why not (only under the Maintenance plan, never early, once a season), what the ledger holds and the rollover clears, that the
 * summer he is shown is the one it changes and the rollover applies, that it holds back more but never more than the whole slide, the old free path unchanged, old
 * ledgers, the plan panel in both languages.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { UPKEEP_RELIEF, buyUpkeep, upkeepBlocker, upkeepOffer, upkeepPrice, upkeepRelief } from "../js/reborn/upkeep.js";
import { fragmentLedger } from "../js/reborn/fragments.js";
import { MAINTENANCE_RELIEF, chooseOffseason, developOffseason } from "../js/reborn/development.js";
import { buildPlayerCard } from "../js/reborn/identity.js";
import { rolloverSeason, seasonDevelopment } from "../js/reborn/contract.js";
import { createRebornFromChoice } from "../js/ui/reborn/creation.js";
import { newSpec } from "../js/ui/reborn/customBuilder.js";
import { developmentHtml } from "../js/ui/reborn/developmentView.js";

const ROWS = JSON.parse(readFileSync(new URL("../js/data/roster.json", import.meta.url), "utf8")).players;
const YEAR = 2001;
const OLD = YEAR + 5;   // the hero starts at 24: five summers later his card says 28, in the plan's age range
const ATHLETE = { speed: 88, stamina: 84, paint: 80, rebound: 74, steal: 76, block: 70, defense: 72, strength: 70, scoring: 72, three: 46, mid: 52, pass: 52, iq: 58, clutch: 55 };
const veteran = (balance = 60, plan = "maintain") => {
  const spec = { ...newSpec({ archetype: "allround", origin: "rookie" }), name: "UP", age: 24, ...ATHLETE };
  let r = createRebornFromChoice({ seed: "upkeep-test", rows: ROWS, choice: { startYear: YEAR, destiny: "custom", spec } });
  r.player.fragments = { balance };
  r.player.seasonLog = Array.from({ length: 82 }, (_, g) => ({ year: OLD, game: g + 1, min: 30, pts: 15, reb: 5, ast: 3, stl: 1, blk: 0.5, gs: 10 }));
  if (plan) r = chooseOffseason(r, plan);
  return r;
};
const held = (summer) => Object.values(summer.held).reduce((s, v) => s + v, 0);
const sum = (reborn, extra = {}) => seasonDevelopment({ ...reborn, player: { ...reborn.player, ...extra } }, { year: OLD, players: ROWS });
const planOf = (r) => r.player.offseasonPlan;

test("the veteran in these tests really is 28 at the contract panel", () => {
  assert.equal(buildPlayerCard(veteran().identity, ROWS, { growth: {}, season: OLD }).age, 28);
});

test("price follows what the extra relief holds: 8 up to 29, 15 up to 32, 25 after; unknown age prices mid", () => {
  assert.deepEqual([27, 29, 30, 32, 33, 40].map(upkeepPrice), [8, 8, 15, 15, 25, 25]);
  assert.equal(upkeepPrice(NaN), 15);
  assert.ok(UPKEEP_RELIEF > MAINTENANCE_RELIEF && UPKEEP_RELIEF < 1);
});

test("blocker: only under the Maintenance plan (and old enough), once a season, with the price", () => {
  const r = veteran(60);
  assert.equal(upkeepBlocker(r, { plan: planOf(r), age: 28 }), null);
  for (const plan of [null, { direction: "auto" }, { direction: "skill", attributes: ["three"] }, { direction: "transition" }]) assert.equal(upkeepBlocker(r, { plan, age: 28 }), "not-maintain");
  assert.equal(upkeepBlocker(r, { plan: planOf(r), age: 26 }), "not-maintain", "maintain does not apply before 27");
  assert.equal(upkeepBlocker(veteran(7), { plan: planOf(r), age: 28 }), "short");
  assert.equal(upkeepBlocker(veteran(8), { plan: planOf(r), age: 28 }), null);
  const bought = buyUpkeep(r, { plan: planOf(r), age: 28 });
  assert.equal(upkeepBlocker(bought, { plan: planOf(r), age: 28 }), "already");
});

test("buying pays the age price once, flags the ledger, never edits its input, throws when blocked", () => {
  const r = veteran(60);
  const before = structuredClone(r);
  const next = buyUpkeep(r, { plan: planOf(r), age: 28 });
  assert.deepEqual(r, before);
  assert.equal(fragmentLedger(next).balance, 52);
  assert.equal(fragmentLedger(next).upkeep, true);
  assert.equal(upkeepRelief(next), UPKEEP_RELIEF);
  assert.equal(upkeepRelief(r), MAINTENANCE_RELIEF);
  assert.throws(() => buyUpkeep(next, { plan: planOf(r), age: 28 }), /already/);
  assert.throws(() => buyUpkeep(r, { plan: { direction: "auto" }, age: 28 }), /not-maintain/);
  assert.throws(() => buyUpkeep(veteran(1), { plan: planOf(r), age: 28 }), /short/);
  assert.equal(fragmentLedger(buyUpkeep(r, { plan: planOf(r), age: 34 })).balance, 35);
});

test("the summer he is shown holds more of the slide once bought; the rollover applies exactly that and clears the flag", () => {
  const plain = veteran(60);
  const bought = buyUpkeep(plain, { plan: planOf(plain), age: 28 });
  const a = sum(plain), b = sum(bought);
  assert.ok(a && b);
  assert.ok(held(b) > held(a), `held ${held(a)} -> ${held(b)}`);
  const rolled = rolloverSeason({ ...bought, player: { ...bought.player, seasonYear: OLD } }, { year: OLD, players: ROWS });
  assert.deepEqual(rolled.reborn.player.development.held, b.held, "the rollover holds what the preview promised");
  assert.equal(fragmentLedger(rolled.reborn).upkeep, false, "the next summer must be bought again");
  assert.equal(fragmentLedger(rolled.reborn).balance, 52, "the balance carries over");
});

test("it holds more, never the whole slide, and the free path is exactly what it was", () => {
  const r = veteran(60);
  const card = buildPlayerCard(r.identity, ROWS, { growth: {}, season: OLD });
  const run = (relief) => developOffseason({ card, log: r.player.seasonLog, year: OLD, plan: planOf(r), ...(relief === undefined ? {} : { relief }) });
  assert.deepEqual(run(), run(MAINTENANCE_RELIEF), "no relief given = the free one, bit for bit");
  const [free, up, whole] = [run(MAINTENANCE_RELIEF), run(UPKEEP_RELIEF), run(1)].map(held);
  assert.ok(free < up && up < whole, `${free} < ${up} < ${whole}`);
  const out = run(UPKEEP_RELIEF);
  for (const [a, n] of Object.entries(out.held)) assert.ok(card[a] + n <= Math.max(card[a], card.ceilings?.[a] ?? 99), `${a} stays under its ceiling`);
});

test("old saves and garbage ledgers read as not bought", () => {
  assert.equal(fragmentLedger({ player: {} }).upkeep, false);
  assert.equal(fragmentLedger({ player: { fragments: { balance: 5 } } }).upkeep, false);
  for (const junk of ["yes", 1, {}, [], null]) assert.equal(upkeepRelief({ player: { fragments: { balance: 5, upkeep: junk } } }), MAINTENANCE_RELIEF);
});

test("plan panel: the offer appears only under Maintenance, a priced button, disabled when short, the bought line, both languages", () => {
  const r = veteran(60);
  const html = (reborn, lang, plan = planOf(reborn)) => developmentHtml({ summer: sum(reborn), plan, choose: true, upkeep: upkeepOffer(reborn, { plan, age: 28 }), lang });
  assert.match(html(r, "en"), /data-upkeep(?! disabled)/);
  assert.match(html(r, "en"), /Buy \(−8\)/);
  assert.match(html(r, "en"), /never makes you better than last year/);
  assert.match(html(r, "zh"), /买下 \(−8\)/);
  assert.ok(!html(r, "en", { direction: "auto" }).includes("data-upkeep"), "no offer under another plan");
  assert.match(html(veteran(3), "en"), /data-upkeep disabled/);
  const bought = buyUpkeep(r, { plan: planOf(r), age: 28 });
  assert.match(html(bought, "en"), /data-upkeep-on/);
  assert.ok(!html(bought, "en").includes("data-upkeep>"));
  assert.match(html(bought, "zh"), /已买/);
  assert.match(html(bought, "en", { direction: "auto" }), /only with Maintenance chosen/);
  assert.ok(!developmentHtml({ summer: sum(r), plan: planOf(r), choose: true, lang: "en" }).includes("data-upkeep"), "no offer prop, no block");
});
