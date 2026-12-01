/**
 * Offseason development (reborn/development.js + the rollover in reborn/contract.js): the design promises, not the tuned numbers (those come from
 * scripts/measure/growth-career.mjs against growth-targets.mjs).
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DEV_BUDGET, developmentBudget, developOffseason, ceilingsFromPotential, seasonEvidence, DEFAULT_POTENTIAL_GAP } from "../js/reborn/development.js";
import { buildPlayerCard, createRebornState, benchPool, identityForRow } from "../js/reborn/identity.js";
import { rolloverSeason, seasonDevelopment } from "../js/reborn/contract.js";
import { stepCost, CUSTOM_ATTRIBUTES } from "../js/reborn/customPlayer.js";
import { createRebornFromChoice, creationChoices } from "../js/ui/reborn/creation.js";
import { newSpec } from "../js/ui/reborn/customBuilder.js";
import { overall } from "../js/data/players.js";
import { buildCareerSpanIndex } from "../js/data/careerArc.js";

const ROWS = JSON.parse(readFileSync(new URL("../js/data/roster.json", import.meta.url), "utf8")).players;
buildCareerSpanIndex(ROWS);

const custom = (extra = {}, origin = "rookie") => createRebornFromChoice({ seed: "dev-1", rows: ROWS, choice: { startYear: 2001, destiny: "custom", spec: { ...newSpec({ origin }), name: "Dev", age: 19, ...extra } } });
const cardOf = (reborn, season = reborn.identity.season) => buildPlayerCard(reborn.identity, ROWS, { growth: reborn.player.growth || {}, season });
/** A season log: `n` games of `min` minutes with a per-minute box line; every fourth game closes a trained week when `trains`. */
const logOf = (year, { min = 30, gs = 10, trains = true, per = {}, n = 82 } = {}) => Array.from({ length: n }, (_, i) => ({
  year, game: i + 1, min, gs, pts: min * (per.pts ?? 0.5), reb: min * (per.reb ?? 0.17), ast: min * (per.ast ?? 0.11), stl: min * (per.stl ?? 0.033), blk: min * (per.blk ?? 0.02),
  ...(trains && (i + 1) % 4 === 0 ? { trained: true } : {}),
}));
const develop = (card, logArgs, extra = {}) => developOffseason({ card, log: logOf(card.season ?? 2002, logArgs), year: card.season ?? 2002, focus: ["three", "mid", "scoring"], ...extra });

test("youth is cheap and fast, age is slow: the budget never rises with age and a veteran still has some", () => {
  for (let i = 1; i < DEV_BUDGET.length; i += 1) assert.ok(DEV_BUDGET[i].points <= DEV_BUDGET[i - 1].points);
  assert.ok(developmentBudget(20) > 2 * developmentBudget(27), "youth buys far more than a man in his prime");
  assert.ok(developmentBudget(40) >= 1, "maintenance never stops");
});

test("playing and training earn growth, not playing still earns a little, the automatic path earns most of it", () => {
  const card = { ...cardOf(custom()), season: 2002 };
  const full = develop(card, {}).points;
  const bench = develop(card, { min: 8, gs: 3 }).points;
  const never = develop(card, { min: 0.5, gs: 0, trains: false }).points;
  const auto = develop(card, { trains: false }).points;
  assert.ok(full > bench && bench > never, `full ${full} > bench ${bench} > never ${never}`);
  assert.ok(never > 0, "a hero who never plays still develops (practice squad)");
  assert.ok(auto < full && auto >= 0.6 * full, `automatic ${auto} is most of trained ${full}`);
});

test("potential is a hard ceiling: nothing buys past it, and a hero at his ceiling buys nothing", () => {
  const card = { ...cardOf(custom()), season: 2002 };
  const result = develop(card, {}, { multiplier: 50 });
  for (const [a, n] of Object.entries(result.deltas)) assert.ok(card[a] + n <= Math.max(card[a], card.ceilings[a]), `${a} stays under its ceiling`);
  const capped = { ...card, ceilings: Object.fromEntries(CUSTOM_ATTRIBUTES.map((a) => [a, card[a]])) };
  const none = develop(capped, {});
  assert.deepEqual(none.deltas, {});
  assert.equal(none.unspent, none.points, "nothing bought, everything unspent");
});

test("high ratings cost more: the same budget buys fewer steps from ninety than from sixty", () => {
  const base = { ...cardOf(custom()), season: 2002 };
  const at = (value) => ({ ...base, ...Object.fromEntries(CUSTOM_ATTRIBUTES.map((a) => [a, value])), ceilings: Object.fromEntries(CUSTOM_ATTRIBUTES.map((a) => [a, 99])) });
  const steps = (card) => Object.values(develop(card, {}).deltas).reduce((a, b) => a + b, 0);
  assert.ok(steps(at(88)) < 0.6 * steps(at(60)), `${steps(at(88))} steps from 88 vs ${steps(at(60))} from 60`);
  assert.ok(stepCost(90) > stepCost(60), "the price is the builder's own");
});

test("a build develops through what it does: a rebounder buys rebounding, a passer buys passing", () => {
  const card = { ...cardOf(custom()), season: 2002 };
  const boards = develop(card, { per: { reb: 0.4, ast: 0.03 }, trains: false }).deltas;
  const dimes = develop(card, { per: { reb: 0.05, ast: 0.3 }, trains: false }).deltas;
  assert.ok((boards.rebound || 0) > (dimes.rebound || 0), "boards buy rebounding");
  assert.ok((dimes.pass || 0) > (boards.pass || 0), "assists buy passing");
});

test("the training focus steers the points he chose", () => {
  const card = { ...cardOf(custom()), season: 2002 };
  const focused = develop(card, {}, { focus: ["block"] }).deltas;
  const unfocused = develop(card, { trains: false }, { focus: ["block"] }).deltas;
  assert.ok((focused.block || 0) > (unfocused.block || 0), "a trained week of block buys block; no training buys none of it on purpose");
});

test("a veteran's points buy back what is ageing (his legs): the same man buys a bigger share of engine at 33 than at 26", () => {
  const prime = { ...cardOf(custom()), season: 2002, age: 26, ...Object.fromEntries(CUSTOM_ATTRIBUTES.map((a) => [a, 70])), ceilings: Object.fromEntries(CUSTOM_ATTRIBUTES.map((a) => [a, 95])) };
  const veteran = { ...prime, age: 33 };
  const engineShare = (card) => {
    const bought = develop(card, { per: { ast: 0.3, reb: 0.05, stl: 0.01 } }, { focus: [], multiplier: 4 }).deltas;   // a passer's season: craft is what he practised
    const total = Object.values(bought).reduce((a, b) => a + b, 0);
    return ["stamina", "rebound", "speed", "steal"].reduce((n, a) => n + (bought[a] || 0), 0) / total;
  };
  assert.ok(engineShare(veteran) > engineShare(prime) + 0.1, `engine share ${engineShare(veteran).toFixed(2)} at 33 vs ${engineShare(prime).toFixed(2)} at 26`);
});

test("minutes matter on their own: the same games, performance and training at 8 minutes earn clearly less than at 30", () => {
  const card = { ...cardOf(custom()), season: 2002 };
  const full = develop(card, { min: 30, gs: 8 }).points;
  const bench = develop(card, { min: 8, gs: 8 }).points;
  assert.ok(bench < 0.7 * full, `${bench} vs ${full}`);
});

test("deterministic: the same season gives the same summer", () => {
  const card = { ...cardOf(custom()), season: 2002 };
  assert.deepEqual(develop(card, {}), develop(card, {}));
  assert.deepEqual(seasonEvidence([], 2002).per36, { pts: 0, reb: 0, ast: 0, stl: 0, blk: 0 }, "an empty log is unknown, not a crash");
});

test("ceilingsFromPotential: reaches the potential, never below the card, strengths first, body caps respected", () => {
  const card = cardOf(custom({ archetype: "sniper" }, "rookie"));
  const strip = Object.fromEntries(CUSTOM_ATTRIBUTES.map((a) => [a, card[a]]));
  const ceilings = ceilingsFromPotential({ ...card, ...strip }, overall(card) + 14);
  for (const a of CUSTOM_ATTRIBUTES) assert.ok(ceilings[a] >= card[a] && ceilings[a] <= 99, a);
  assert.ok(Math.abs(overall({ ...card, ...ceilings }) - (overall(card) + 14)) <= 1.5, "ceilings sum to the potential OVR");
  const best = CUSTOM_ATTRIBUTES.reduce((x, y) => (card[x] >= card[y] ? x : y));
  const worst = CUSTOM_ATTRIBUTES.reduce((x, y) => (card[x] <= card[y] ? x : y));
  assert.ok(ceilings[best] - card[best] >= ceilings[worst] - card[worst], "a specialist's headroom is in his speciality");
  const giant = cardOf(custom({ heightCm: 218 }));
  assert.ok(ceilingsFromPotential(giant, 99).speed <= 96, "a giant's speed has a body cap even at maximum potential");
});

test("a fictional hero keeps his prospect's potential as per-attribute ceilings (a ceiling, not a promise)", () => {
  const pick = creationChoices(ROWS, "dev-fict", 2001).fictional[0];
  const reborn = createRebornFromChoice({ seed: "dev-fict", rows: ROWS, choice: { startYear: 2001, destiny: "fictional", bref: pick.bref } });
  assert.ok(Number.isFinite(reborn.identity.potential), "the potential survives the conversion to a hero");
  const card = cardOf(reborn);
  assert.ok(card.ceilings && CUSTOM_ATTRIBUTES.every((a) => card.ceilings[a] >= card[a]));
  const gap = overall({ ...card, ...card.ceilings }) - overall(card);
  assert.ok(Math.abs(gap - (reborn.identity.potential - overall(card))) <= 2, "his ceilings add up to his potential");
  const old = structuredClone(reborn);
  delete old.identity.potential;   // a save from before the potential was kept
  const fallback = cardOf(old);
  assert.ok(Math.abs(overall({ ...fallback, ...fallback.ceilings }) - overall(fallback) - DEFAULT_POTENTIAL_GAP) <= 2, "the draft's rule of thumb, current + 12");
});

test("the summer is previewed exactly as it is applied, and stored for the report", () => {
  const hero = custom();
  const year = hero.player.seasonYear;
  hero.player.seasonLog = logOf(year, {});
  hero.player.training = { focus: "shooting", week: 1 };
  const preview = seasonDevelopment(hero, { year, players: ROWS });
  assert.ok(preview.points > 0 && Object.keys(preview.deltas).length > 0);
  const rolled = rolloverSeason(hero, { year, players: ROWS });
  const entry = rolled.reborn.player.growth[hero.identity.bref];
  for (const [a, n] of Object.entries(preview.deltas)) assert.ok(entry.deltas[a] >= n, `${a} carries the summer's ${n}`);
  assert.deepEqual(rolled.reborn.player.development.spent, preview.spent);
  const before = cardOf(hero, year);
  assert.ok(overall(rolled.card) > overall(before) - 1, "the next season's card has the summer on it (age 20 weighs the same or better)");
  assert.ok(Object.keys(preview.spent).some((a) => rolled.card[a] > before[a]), "at least one rating really rose");
});

test("a hero whose next real card exists develops by the roster, not by this: no summer", () => {
  const row = benchPool(ROWS, 1997).find((r) => ROWS.some((x) => x.bref === r.bref && x.season === 1998));
  const hero = createRebornState("dev-hist", ROWS, { identity: identityForRow(row, 1997) });
  hero.player.seasonLog = logOf(1997, {});
  assert.equal(seasonDevelopment(hero, { year: 1997, players: ROWS }), null);
  assert.equal(rolloverSeason(hero, { year: 1997, players: ROWS }).reborn.player.development, undefined);
});

import { developmentHtml } from "../js/ui/reborn/developmentView.js";

test("the development panel: lists what the summer buys, why, and says so when there is nothing left to buy", () => {
  const dev = { points: 21, age: 21, spent: { scoring: 4, three: 6, rebound: 2 }, factors: { mpg: 24.5, games: 78, trained: 0.8, effort: 0.9 } };
  const preview = developmentHtml({ summer: dev, lang: "en" });
  assert.ok(preview.includes('data-testid="development"') && preview.includes("preview"));
  assert.ok(preview.indexOf("Three-point +6") < preview.indexOf("Scoring +4") || preview.indexOf("+6") < preview.indexOf("+4"), "biggest first");
  assert.ok(preview.includes("24.5 minutes") && preview.includes("80%") && preview.includes("ceiling, not a promise"));
  assert.ok(!preview.includes("decline of the body"), "no veteran note for a 21-year-old");
  assert.ok(developmentHtml({ last: { ...dev, age: 33 }, lang: "en" }).includes("slow the decline of the body"));
  assert.ok(developmentHtml({ summer: { ...dev, spent: {} }, lang: "en" }).includes("at your potential"));
  assert.ok(developmentHtml({ summer: dev, lang: "zh" }).includes("休赛期成长"));
  assert.equal(developmentHtml({}), "", "a hero with no summer (his next real card brings his growth) sees nothing");
});
