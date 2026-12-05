// Coach Personality 2.0, A5 (c): the defence-aggression plumbing. Measured (scripts/measure/defense-aggression-s0.mjs): the dial changes which scheme is played a lot and the
// points allowed a little (-1.4 / game at 100 vs 0) while a double cost its side nothing. Since then a double leaves its other four men alone (sim.js DOUBLE_TEAM, measured: the dial's
// effect on points allowed is about zero, so it is style, not strength), and the dial is assigned where a coach's style line says so. The plumbing is exact at neutral.
import test from "node:test";
import assert from "node:assert/strict";
import { COACHES } from "../js/data/coaches.js";
import { ARCHETYPE_STYLES, COACH_STYLE_SOURCES, NEUTRAL, coachStyleFor, provenance } from "../js/data/coachStyle.js";
import { bumpRate, doubleThresholds } from "../js/engine/coachBehavior.js";
import { DOUBLE_TEAM, GameSim, calcMakeProb, calcOpenness, doubleLeakScale, suggestDefenseScheme } from "../js/engine/sim.js";
import { readFileSync } from "node:fs";
import { buildCareerSpanIndex } from "../js/data/careerArc.js";
import { PLAYERS, seasonToCard } from "../js/data/players.js";
import { historicalSeason } from "../js/data/historicalSeasons.js";
import { buildCpuTeamForYear } from "../js/engine/season.js";
import { seededStream, hashSeed } from "../js/core/seededRandom.js";

const man = (o) => ({ id: o.id || "x", scoring: 60, fgPct: 45, hot: 0, stats: { pts: 0 }, heightCm: 195, strength: 60, ...o });

test("neutral is exact: the engine's old 0.4 bump gate and its 22-point / heat-2 double", () => {
  assert.equal(bumpRate(null), 0.4);
  assert.equal(bumpRate(NEUTRAL), 0.4);
  assert.deepEqual(doubleThresholds(null), { pts: 22, hot: 2 });
  assert.deepEqual(doubleThresholds(NEUTRAL), { pts: 22, hot: 2 });
  const star = man({ stats: { pts: 20 } });
  assert.equal(suggestDefenseScheme([star], 0).scheme, "focus", "20 points is below the old line");
  assert.equal(suggestDefenseScheme([man({ stats: { pts: 22 } })], 0).scheme, "double");
  assert.equal(suggestDefenseScheme([man({ hot: 2 })], 0).scheme, "double");
  assert.equal(suggestDefenseScheme([man({ stats: { pts: 30 } })], -8).scheme, "focus", "protecting a lead: no double, as before");
});

test("the dial moves the gate and the lines, inside bounds", () => {
  assert.ok(bumpRate({ defenseAggression: 100 }) > 0.7 && bumpRate({ defenseAggression: 100 }) <= 0.75);
  assert.ok(bumpRate({ defenseAggression: 0 }) < 0.1 && bumpRate({ defenseAggression: 0 }) >= 0.05);
  assert.deepEqual(doubleThresholds({ defenseAggression: 100 }), { pts: 16, hot: 1 });
  assert.deepEqual(doubleThresholds({ defenseAggression: 0 }), { pts: 28, hot: 3 });
  const seventeen = man({ stats: { pts: 17 } });
  assert.equal(suggestDefenseScheme([seventeen], 0, doubleThresholds({ defenseAggression: 100 })).scheme, "double", "an aggressive coach doubles at 17");
  assert.equal(suggestDefenseScheme([man({ stats: { pts: 25 } })], 0, doubleThresholds({ defenseAggression: 0 })).scheme, "focus", "a conservative one waits");
});

test("the dial is assigned only where a coach's style line says so, labelled inferred, and every other coach stays neutral", () => {
  const assigned = { "thibs-2011-chi": 75, "dantonio-2018-hou": 40, "doc-2008-bos": 65, "bud-2021-mil": 35, "college-hc-2015": 60, "overseas-hc-2020": 70 };
  for (const [id, value] of Object.entries(assigned)) {
    assert.equal(coachStyleFor(COACHES.find((c) => c.id === id)).defenseAggression, value, id);
    assert.equal(provenance(id, "defenseAggression"), "inferred", `${id}: a design choice, never presented as measured history`);
  }
  for (const c of COACHES) if (!(c.id in assigned) && !ARCHETYPE_STYLES[c.archetype]) assert.equal(coachStyleFor(c)?.defenseAggression ?? 50, 50, c.id);
  for (const e of COACH_STYLE_SOURCES) assert.ok(e.measured === undefined || e.inferred?.defenseAggression === undefined || e.id in assigned, e.id);
  assert.deepEqual(Object.fromEntries(Object.entries(ARCHETYPE_STYLES).map(([k, v]) => [k, v.defenseAggression])), { disciplinarian: 60, open: 40, tactician: undefined, stubborn: 55 });
});

test("a double team costs the side that plays it: the men it leaves alone get a better look, the doubled man gets none, only a double leaves a man alone", () => {
  assert.ok(DOUBLE_TEAM.leakOpen > 0 && DOUBLE_TEAM.leakMake > 0, "the cost exists");
  const ROWS = JSON.parse(readFileSync(new URL("../js/data/roster.json", import.meta.url), "utf8")).players;
  buildCareerSpanIndex(ROWS);
  if (!PLAYERS.some((p) => p.season === 2016)) PLAYERS.push(...ROWS.filter((r) => r.season === 2016).map(seasonToCard));
  const teams = historicalSeason(2016).teams;
  Math.random = seededStream(hashSeed("double-cost-test"));
  const sim = new GameSim({ home: buildCpuTeamForYear(2016, teams[0], new Set()), away: buildCpuTeamForYear(2016, teams[1], new Set()), youSide: "home", injuries: false, speed: 3, rng: seededStream(hashSeed("dc")) });
  const [off, def] = [sim.home, sim.away];
  const [target, other] = off.onCourt;
  const defender = def.onCourt[0];
  const look = (scheme, baller) => calcOpenness(baller, defender, off, def, scheme ? { scheme, targetId: target.id } : null);
  assert.ok(look("double", other) > look(null, other), "left alone while a teammate is doubled: a better look");
  assert.ok(look("double", target) < look(null, target), "the doubled man still pays for it");
  assert.equal(look("focus", other), look(null, other), "only a double leaves a man alone");
  // and he makes a little more of it (the other half of the cost)
  const shot = { zone: "mid" };
  // calcMakeProb draws from Math.random inside (form, jitter): the same stream before every call, or two calls differ by more than the cost does
  const make = (scheme, baller) => {
    Math.random = seededStream(hashSeed("make-prob"));
    return calcMakeProb(baller, shot, 0.5, off, def, defender, scheme ? { scheme, targetId: target.id } : null);
  };
  assert.ok(make("double", other) > make(null, other), "a shooter the double left alone makes more");
  assert.ok(make("double", target) < make(null, target), "the doubled man makes less");
  assert.equal(make(null, other), make(null, other), "the helper is deterministic");
  assert.equal(make("focus", other), make(null, other), "a focus plan leaves the others alone");
  const off0 = { ...DOUBLE_TEAM };
  try {
    DOUBLE_TEAM.leakOpen = 0;
    DOUBLE_TEAM.leakMake = 0;
    assert.equal(make("double", other), make(null, other), "and no make bonus either at zero");
    assert.equal(look("double", other), look(null, other), "with the cost at zero the old engine is back: the double was free");
  } finally { Object.assign(DOUBLE_TEAM, off0); }
});

test("the double-team cost scales with the man left alone: a good shooter costs more than a bad one, bounded, never counted twice, never paid by the doubled man", () => {
  const skill = (v) => ({ scoring: v, three: v, mid: v, paint: v, iq: v, clutch: v });
  assert.equal(doubleLeakScale(skill(80)), 1, "an 80 is the unit");
  assert.ok(doubleLeakScale(skill(90)) > doubleLeakScale(skill(80)) && doubleLeakScale(skill(80)) > doubleLeakScale(skill(65)), "monotone in his offence");
  assert.equal(doubleLeakScale(skill(0)), 0.2, "floor: even a hopeless shooter left alone costs a little");
  assert.equal(doubleLeakScale(skill(100)), 1.5, "ceiling: no shooter is worth more than 1.5x");
  assert.equal(doubleLeakScale({}), doubleLeakScale(skill(50)), "a card with no ratings reads as 50");

  // through the engine: the same man, once a good shooter and once a bad one, with a teammate doubled
  const ROWS = JSON.parse(readFileSync(new URL("../js/data/roster.json", import.meta.url), "utf8")).players;
  buildCareerSpanIndex(ROWS);
  if (!PLAYERS.some((p) => p.season === 2016)) PLAYERS.push(...ROWS.filter((r) => r.season === 2016).map(seasonToCard));
  const teams = historicalSeason(2016).teams;
  Math.random = seededStream(hashSeed("double-scale-test"));
  const sim = new GameSim({ home: buildCpuTeamForYear(2016, teams[0], new Set()), away: buildCpuTeamForYear(2016, teams[1], new Set()), youSide: "home", injuries: false, speed: 3, rng: seededStream(hashSeed("ds")) });
  const [off, def] = [sim.home, sim.away];
  const [target, other] = off.onCourt;
  const defender = def.onCourt[0];
  const plan = { scheme: "double", targetId: target.id };
  const gain = (shooter) => calcOpenness(shooter, defender, off, def, plan) - calcOpenness(shooter, defender, off, def, null);
  const good = { ...other, ...skill(92) };
  const bad = { ...other, ...skill(55) };
  assert.ok(gain(good) > gain(bad) && gain(bad) > 0, `the good shooter gains more (${gain(good).toFixed(4)} vs ${gain(bad).toFixed(4)})`);
  assert.ok(gain(good) <= DOUBLE_TEAM.leakOpen * 1.5 + 1e-9, "never more than the ceiling times the base cost");
  assert.ok(Math.abs(gain({ ...other, ...skill(80) }) - DOUBLE_TEAM.leakOpen) < 1e-9, "an 80-rated shooter gains exactly the base cost: it is paid once, not once per defender");
  assert.equal(calcOpenness(good, defender, off, def, plan), calcOpenness(good, defender, off, def, plan), "asking twice changes nothing: the cost is not accumulated anywhere");
  assert.equal(gain({ ...target, ...skill(92) }) < 0, true, "the doubled man never gets the cost, whatever his rating");
  // the make half scales the same way (calcMakeProb draws from Math.random inside: same stream before each call)
  const makeGain = (shooter) => {
    const make = (pl) => { Math.random = seededStream(hashSeed("make-scale")); return calcMakeProb(shooter, { zone: "mid" }, 0.5, off, def, defender, pl); };
    return make(plan) - make(null);
  };
  assert.ok(makeGain(good) > makeGain(bad) && makeGain(bad) > 0, `a good shooter left alone also makes more of it (${makeGain(good).toFixed(4)} vs ${makeGain(bad).toFixed(4)})`);
  assert.ok(Math.abs(makeGain({ ...other, ...skill(80) }) - DOUBLE_TEAM.leakMake) < 1e-9, "and an 80 gains exactly the base make cost");
});
