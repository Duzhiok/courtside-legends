/**
 * B186: Coach Personality 2.0, first slice - CoachStyle (coreLoad, fatigueTolerance).
 * The contract: a coach with no style is NEUTRAL, exactly (the game is the game `main` plays); a profiled coach moves two real levers, by data, in the right direction.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { COACHES } from "../js/data/coaches.js";
import { COACH_STYLES, CORE_MINUTES_SPAN, FATIGUE_THRESH_SPAN, NEUTRAL_STYLE, coreMinutesDelta, fatigueShift, styleOf } from "../js/data/coachStyle.js";
import { applyCoreLoad } from "../js/engine/gameplan.js";
import { overall, seasonToCard } from "../js/data/players.js";
import { GameSim } from "../js/engine/sim.js";

const ROWS = JSON.parse(readFileSync(new URL("../js/data/roster.json", import.meta.url), "utf8")).players;
const cardFor = (bref, season) => seasonToCard(ROWS.find((r) => r.bref === bref && r.season === season));
const THIBS = "thibs-2011-chi";
const RIVERS = "doc-2008-bos";

test("1. neutral is exact: no coach, an unknown coach, a generic staff member - delta 0 and shift 0, not -0", () => {
  for (const coach of [null, undefined, {}, { id: "rookie-hc-2024" }, { id: "asst-casey" }]) {
    assert.equal(styleOf(coach), NEUTRAL_STYLE);
    assert.equal(coreMinutesDelta(coach), 0);
    assert.deepEqual(fatigueShift(coach), { thresh: 0, floor: 0 });
    assert.ok(Object.is(fatigueShift(coach).floor, 0), "positive zero: adding it to a threshold changes nothing");
  }
  const named = new Set(Object.keys(COACH_STYLES));
  for (const c of COACHES.filter((x) => !named.has(x.id))) assert.equal(styleOf(c), NEUTRAL_STYLE, `${c.id} has no data, so no style`);
});

test("2. the table: the eleven named coaches, from the measured minutes, in range and ordered by the data", () => {
  const ids = Object.keys(COACH_STYLES);
  assert.equal(ids.length, 11);
  for (const id of ids) {
    const p = COACH_STYLES[id];
    assert.ok(COACHES.some((c) => c.id === id), `${id} is a real coach`);
    assert.equal(p.source, "data");
    for (const k of ["coreLoad", "fatigueTolerance"]) assert.ok(Number.isInteger(p[k]) && p[k] >= 0 && p[k] <= 100, `${id} ${k}`);
  }
  assert.equal(COACH_STYLES[THIBS].coreLoad, 100, "+2.5 minutes over his league is the top of the scale");
  assert.ok(COACH_STYLES[RIVERS].coreLoad < 50 && COACH_STYLES[RIVERS].coreLoad === Math.min(...ids.map((i) => COACH_STYLES[i].coreLoad)), "Rivers sat his stars the most");
  assert.notEqual(COACH_STYLES["phil-1996-chi"].coreLoad, COACH_STYLES["phil-2000-lal"].coreLoad, "Phil Jackson is two coaches (-0.4 and +2.1)");
  assert.ok(Math.abs(coreMinutesDelta({ id: THIBS }) - CORE_MINUTES_SPAN) < 1e-9);
});

test("3. applyCoreLoad: only the best active player, never past the stamina ceiling, never lowers a high target, zero changes nothing", () => {
  const mk = () => [
    { id: "a", ovr: 90, targetMinutes: 34, stamina: 85, injuredGames: 0 },
    { id: "b", ovr: 80, targetMinutes: 30, stamina: 85 },
    { id: "c", ovr: 70, targetMinutes: 24, stamina: 85 },
  ];
  const base = mk();
  assert.deepEqual(applyCoreLoad(mk(), 0), base, "zero: untouched");
  const up = applyCoreLoad(mk(), 2.5);
  assert.ok(up[0].targetMinutes > 34 && up[0].targetMinutes <= 40, "the star gets minutes");
  assert.deepEqual([up[1].targetMinutes, up[2].targetMinutes], [30, 24], "nobody else moves");
  const high = applyCoreLoad([{ id: "a", ovr: 90, targetMinutes: 44, stamina: 85 }], 2.5);
  assert.equal(high[0].targetMinutes, 44, "a target already above the ceiling is not pulled down by a positive delta");
  const down = applyCoreLoad(mk(), -1.6);
  assert.equal(down[0].targetMinutes, 32);
  assert.equal(applyCoreLoad([{ id: "a", ovr: 90, targetMinutes: 9, stamina: 85 }], -9)[0].targetMinutes, 8, "floor of 8");
  const hurt = mk();
  hurt[0].injuredGames = 3;
  assert.equal(applyCoreLoad(hurt, 2.5)[1].targetMinutes > 30, true, "an injured star is skipped: the best active man gets it");
  assert.equal(hurt[0].targetMinutes, 34);
});

test("4. fatigueShift points the right way: a coach who rides his star waits longer, one who rests him sits him sooner", () => {
  const t = fatigueShift({ id: THIBS });
  assert.ok(t.thresh > 0 && t.thresh <= FATIGUE_THRESH_SPAN && t.floor < 0);
  const r = fatigueShift({ id: RIVERS });
  assert.ok(r.thresh < 0 && r.floor > 0);
});

function makeSim(coach) {
  const starters = [["paulch01", 2015], ["bryanko01", 2009], ["jamesle01", 2013], ["duncati01", 2003], ["goberru01", 2019]].map(([b, s]) => cardFor(b, s));
  const bench = [["nashst01", 2007], ["allenra02", 2008], ["piercpa01", 2008], ["garneke01", 2004]].map(([b, s]) => cardFor(b, s));
  const awayStarters = [["curryst01", 2016], ["thompkl01", 2016], ["duranke01", 2017], ["greendr01", 2017], ["jordade01", 2016]].map(([b, s]) => cardFor(b, s));
  const base = { id: "t", name: "T", specialTactics: [], preferred: [], buffs: {} };
  const sim = new GameSim({
    home: { players: [...starters, ...bench], starterIds: starters.map((p) => p.id), coach: { ...base, ...coach } },
    away: { players: awayStarters, starterIds: awayStarters.map((p) => p.id), coach: base },
    youSide: "away", injuries: false, speed: 3, onEvent: () => {}, onTick: () => {}, onEnd: () => {},
  });
  sim.home.onCourt = starters;
  sim.home.bench = bench;
  for (const p of [...starters, ...bench]) { p.stats = p.stats || {}; p.stats.min = 10; p.fatigue = 0; }
  return sim;
}

test("5. the CPU substitution rule really reads it: the same tired star, the same bench - the rester sits him, the neutral coach and the rider do not", () => {
  const sat = (coach, fatigue) => {
    const sim = makeSim(coach);
    const star = sim.home.onCourt[0];
    star.fatigue = fatigue;
    sim.cpuAutoSub(sim.home, {});
    return !sim.home.onCourt.includes(star);
  };
  // find a fatigue the neutral coach tolerates but Rivers (thresholds -3.2 / floor +0.013) does not
  const f = [56, 57, 58, 59, 60, 61].find((x) => !sat({}, x) && sat({ id: RIVERS }, x));
  assert.ok(f, "there is a fatigue band where the rule differs by coach");
  assert.equal(sat({}, f), false, "neutral keeps him in");
  assert.equal(sat({ id: RIVERS }, f), true, "Rivers sits him");
  assert.equal(sat({ id: THIBS }, f), false, "Thibodeau keeps him in");
  const g = [62, 63, 64, 65, 66, 67, 68].find((x) => sat({}, x) && !sat({ id: THIBS }, x));
  assert.ok(g, "and a band where the neutral coach sits him and Thibodeau still rides him");
});

test("5b. targets are whole minutes: a coach whose data is under half a minute (Popovich +0.3) is, in the target, neutral - and says so honestly", () => {
  const base = Object.fromEntries(makeSim({}).home.roster.map((p) => [p.id, p.targetMinutes]));
  const pop = Object.fromEntries(makeSim({ id: "pop-2003-sas" }).home.roster.map((p) => [p.id, p.targetMinutes]));
  assert.deepEqual(pop, base);
});

test("6. wrapTeam: exactly one man's target moves - the best player's - by his coach's data; the neutral coach moves nobody", () => {
  const targets = (coach) => Object.fromEntries(makeSim(coach).home.roster.map((p) => [p.id, p.targetMinutes]));
  const base = targets({});
  const best = [...makeSim({}).home.roster].sort((a, b) => overall(b) - overall(a))[0].id;
  assert.deepEqual(targets({ id: "asst-casey" }), base, "a coach with no style: every target as it was");
  for (const [coach, sign] of [[THIBS, 1], [RIVERS, -1], ["dantonio-2018-hou", 1]]) {
    const t = targets({ id: coach });
    const moved = Object.keys(base).filter((id) => t[id] !== base[id]);
    assert.deepEqual(moved, [best], `${coach}: only the best player moves`);
    assert.equal(Math.sign(t[best] - base[best]), sign, `${coach}: in the direction of his data`);
    assert.ok(Math.abs(t[best] - base[best]) <= Math.ceil(CORE_MINUTES_SPAN), "by no more than the span");
  }
});
