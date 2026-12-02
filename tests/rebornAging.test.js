/**
 * Reborn aging (reborn/aging.js + the growth carry): the decline a hero without real later cards suffers, attribute by attribute, and the growth
 * that is no longer thrown away at every rollover. The curves themselves come from scripts/measure/aging-curves.mjs; these tests pin the
 * design promises, not the exact numbers.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { AGING_BANDS, AGING_CLASS, AGING_PER_YEAR, agingStep, agingTotal, ageCard } from "../js/reborn/aging.js";
import { buildPlayerCard, benchPool, identityForRow } from "../js/reborn/identity.js";
import { growthCarryShare, rolloverSeason } from "../js/reborn/contract.js";
import { createRebornFromChoice } from "../js/ui/reborn/creation.js";
import { newSpec } from "../js/ui/reborn/customBuilder.js";
import { CUSTOM_ATTRIBUTES } from "../js/reborn/customPlayer.js";
import { buildCareerSpanIndex } from "../js/data/careerArc.js";
import { overall } from "../js/data/players.js";

const ROWS = JSON.parse(readFileSync(new URL("../js/data/roster.json", import.meta.url), "utf8")).players;
buildCareerSpanIndex(ROWS);   // the app builds it when the roster loads

test("every rated attribute has an aging class, and nothing declines before 27", () => {
  for (const attribute of CUSTOM_ATTRIBUTES) {
    if (["handle", "offDribble"].includes(attribute)) continue;
    assert.ok(AGING_CLASS[attribute], `${attribute} has no aging class`);
    for (let age = 18; age <= 26; age += 1) assert.equal(agingStep(attribute, age), 0, `${attribute} at ${age}`);
  }
  assert.equal(AGING_BANDS.length, AGING_PER_YEAR.engine.length);
});

test("the body goes before the craft: from 29 on the engine loses more than the skills, and the skills more than the craft", () => {
  for (const [i, [lo]] of AGING_BANDS.entries()) {
    if (lo < 29) continue;
    assert.ok(AGING_PER_YEAR.engine[i] <= AGING_PER_YEAR.skill[i], `engine vs skill from ${lo}`);
    assert.ok(AGING_PER_YEAR.skill[i] <= AGING_PER_YEAR.craft[i], `skill vs craft from ${lo}`);
  }
  assert.ok(agingTotal("stamina", 27, 36) < agingTotal("iq", 27, 36) - 8, "nine seasons: stamina goes a lot further than IQ");
});

test("each attribute has its own curve where the data says so: wind beyond legs, the mind last to go, the three held longest, explosion early", () => {
  for (const [klass, row] of Object.entries(AGING_PER_YEAR)) {
    assert.equal(row.length, AGING_BANDS.length, klass);
    assert.ok(row.every((step) => step <= 0), `${klass}: age never raises a rating`);
  }
  for (const [i, [lo]] of AGING_BANDS.entries()) {
    if (lo < 29) continue;
    assert.ok(AGING_PER_YEAR.wind[i] < AGING_PER_YEAR.legs[i], `stamina falls faster than speed from ${lo}`);
    assert.ok(AGING_PER_YEAR.mind[i] >= AGING_PER_YEAR.craft[i], `IQ holds at least as long as passing from ${lo}`);
    assert.ok(AGING_PER_YEAR.shooting[i] >= AGING_PER_YEAR.craft[i], `the three holds at least as long as passing from ${lo}`);
  }
  const legs = AGING_PER_YEAR.legs;
  assert.ok(legs[1] === Math.min(...legs) && legs[1] < legs[0] - 1.5, "speed's biggest drop is the first one, at 29-30");
  assert.ok(agingTotal("speed", 29, 37) > agingTotal("stamina", 29, 37) + 8, "over eight seasons the legs outlast the wind");
  assert.ok(agingTotal("three", 27, 33) === 0 && agingTotal("stamina", 27, 33) < -10, "to 33 the three has not moved and the wind has");
  assert.ok(new Set(Object.values(AGING_CLASS)).size === Object.keys(AGING_PER_YEAR).length, "no empty class, no unknown class");
});

test("aging sums: the answer never depends on how many rollovers it took", () => {
  for (const attribute of ["stamina", "scoring", "three", "strength"]) {
    assert.equal(agingTotal(attribute, 24, 37), agingTotal(attribute, 24, 30) + agingTotal(attribute, 30, 37));
  }
});

test("ageCard: older, weaker where the curve says so, never below the floor, a young card untouched", () => {
  const base = { age: 24, stamina: 70, iq: 70, three: 70, speed: 12, skills: [] };
  const young = ageCard({ ...base }, 24, 26);
  assert.equal(young.age, 26);
  assert.equal(young.stamina, 70, "no decline before 27");
  const old = ageCard({ ...base }, 24, 36);
  assert.equal(old.age, 36);
  assert.ok(old.stamina < 50 && old.iq > old.stamina && old.three > old.stamina);
  assert.ok(old.speed >= 10, "never below the floor");
});

test("a custom hero at 36 is weaker than at 26, and his engine fell further than his craft", () => {
  const reborn = createRebornFromChoice({ seed: "age-1", rows: ROWS, choice: { startYear: 2001, destiny: "custom", spec: { ...newSpec({}), name: "Aging", age: 24 } } });
  const at = (season) => buildPlayerCard(reborn.identity, ROWS, { growth: {}, season });
  const start = at(2002), later = at(2014);
  assert.equal(later.age, start.age + 12);
  assert.ok(overall(later) < overall(start));
  const dropOf = (attrs) => attrs.reduce((sum, a) => sum + (start[a] - later[a]), 0) / attrs.length;
  assert.ok(dropOf(["stamina", "rebound", "speed", "steal"]) > dropOf(["three", "pass", "iq"]) + 5);
});

test("a historical hero past the end of his real career is his LAST real card aged, not the card he started with", () => {
  const pool = benchPool(ROWS, 2002);
  const lastSeason = (bref) => Math.max(...ROWS.filter((r) => r.bref === bref).map((r) => Number(r.season)));
  const row = pool.find((r) => lastSeason(r.bref) >= 2004 && lastSeason(r.bref) <= 2006);
  assert.ok(row, "the pool has a man whose real career ended by 2006");
  const identity = identityForRow(row, 2002);
  const last = lastSeason(row.bref);
  const lastCard = buildPlayerCard(identity, ROWS, { growth: {}, season: last });
  const past = buildPlayerCard(identity, ROWS, { growth: {}, season: last + 4 });
  assert.equal(past.age, lastCard.age + 4, "he gets older after his real career ends");
  const startCard = buildPlayerCard(identity, ROWS, { growth: {}, season: 2002 });
  assert.notDeepEqual([past.stamina, past.rebound], [startCard.stamina, startCard.rebound], "not rejuvenated to the start card");
  assert.ok(past.stamina <= lastCard.stamina);
});

test("growth that survives the rollover: half with a real next card, all of it without one", () => {
  const custom = createRebornFromChoice({ seed: "age-2", rows: ROWS, choice: { startYear: 2001, destiny: "custom", spec: { ...newSpec({}), name: "Carry" } } });
  assert.equal(growthCarryShare(custom, 2003, ROWS), 1);
  const historical = createRebornFromChoice({ seed: "age-3", rows: ROWS, choice: { startYear: 2001, destiny: "historical", bref: benchPool(ROWS, 2002).find((r) => ROWS.some((x) => x.bref === r.bref && x.season === 2003)).bref } });
  assert.equal(growthCarryShare(historical, 2003, ROWS), 0.5);
  assert.equal(growthCarryShare(historical, 2040, ROWS), 1, "past his real career nothing else carries his development");
  // End to end: three points earned in a season are all still there next season for the custom hero (the summer's development comes on top, so at
  // least three), and two for the historical one (half, and no summer: his real next card brings his growth).
  const rolled = (hero) => {
    const state = structuredClone(hero);
    state.player.growth = { [state.identity.bref]: { year: 2002, xp: 0, levels: 3, deltas: { scoring: 3 } } };
    const next = rolloverSeason(state, { year: 2002, players: ROWS }).reborn;
    return next.player.growth[next.identity.bref].deltas.scoring;
  };
  assert.ok(rolled(custom) >= 3, "a custom hero keeps all of it");
  assert.equal(rolled(historical), 2, "a hero with a real next card keeps half");
});
