// Coach Personality 2.0, first slice: six dials from one data file, read by the engine's own automatic coaching. The neutral path must not move.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { COACHES } from "../js/data/coaches.js";
import { COACH_STYLE_SOURCES, DIMENSIONS, NEUTRAL, STYLE_ENTRIES, coachStyleFor, designOf, fromMeasured, provenance } from "../js/data/coachStyle.js";
import { dial, fatigueShift, foulLimit, garbageMargin, shapeMinutes } from "../js/engine/coachBehavior.js";
import { seasonToCard } from "../js/data/players.js";
import { GameSim } from "../js/engine/sim.js";
import { boxOf, checksum, playGolden } from "./helpers/coachGolden.js";

const ROWS = JSON.parse(readFileSync(new URL("../js/data/roster.json", import.meta.url), "utf8")).players;
const coachById = (id) => COACHES.find((c) => c.id === id);

// ---------------------------------------------------------------- the neutral path is bit-for-bit what it was before profiles
test("a game with no coach, or a coach without a profile, or no autopilot, is exactly the game it was before profiles", () => {
  const kerr = coachById("kerr-2016-gsw");
  const unprofiled = () => ({ ...structuredClone(kerr), id: "unprofiled-test" });
  const sum = (opts) => { let a = 0; for (let i = 0; i < 6; i += 1) a = (a + checksum(boxOf(playGolden(i, opts)))) >>> 0; return a; };
  // Recorded on main before the profiles were wired in (the same helper, the same seeds).
  // Re-pinned 2026-12-04 when a double team began to cost the side that plays it (sim.js DOUBLE_TEAM): 2841269014 -> 2189559513. `autopilot:false` has no managed defence, so it did not move.
  // Re-pinned 2026-12-08 when a man on organize usage stopped passing first 94% of the time (sim.js ORGANIZE_KICK_CAP, B209): all three moved, the games hold organizers
  // (2189559513 / 3216173532 / 2902604004 before). The neutral path is unchanged in kind: the same cap applies to all three arms.
  // Re-pinned 2026-12-15 when team chemistry got diminishing returns above 87.5 (chemistry.js CHEM_SOFT, B174 V4): all three moved (2910087162 / 2469339180 /
  // 3848709914 before; B174 V1 left them as they were). The six golden games use real famous-team lineups. Same change on all three arms.
  // Re-pinned 2026-12-18 for B240 adaptive usage: a coach-run offence (managed side, and the CPU side even
  // with the player's autopilot off) now redistributes bounded usage by matchup, so all three arms moved
  // (1588465929 / 1469218900 / 2007432109 before). The player's manual side still gets no plan (adaptiveCoaching.test.js).
  // Re-pinned 2026-12-18 for B240 AC3 adaptive defence: a coach-run defence (managed side, and the CPU side
  // even with the player's autopilot off) now plans bounded cross-matches, so all three arms moved again
  // (4006618153 / 4016920374 / 729191824 before). Manual defence still gets no plan (adaptiveDefense.test.js),
  // and adaptiveDefense:false reproduces the pre-AC3 golden games exactly (20/20).
  // Re-pinned 2026-12-18 for B240 AC4 opponent tactics: the CPU coach now picks his standing system
  // against the opposing five (and a non-pace focus/ball focus), so all three arms moved again
  // (377051252 / 3361492068 / 3651332238 before). Manual offence still gets no plan and
  // adaptiveTactics:false draws no dice (adaptiveTactics.test.js).
  // Re-pinned 2026-12-19 for B240 AC5 adaptation discipline: in-game adjustments now wait for
  // evidence, respect cooldowns and ramp in bounded steps, so all three arms moved again
  // (3821747001 / 3973326982 / 2347476529 before). adaptiveDiscipline:false reproduces the
  // pre-AC5 golden games exactly, 20/20 (adaptiveDiscipline.test.js).
  // Re-pinned 2026-12-19 for B240 AC8 targeted rotation: a coach-run rotation (managed side,
  // and the CPU side even with the player's autopilot off) may now spend a bounded matchup
  // substitution, so all three arms moved again (1213188234 / 3004785322 / 542010732 before).
  // Manual rotation still gets no targeted swap and adaptiveRotation:false reproduces the
  // pre-AC8 golden games exactly, 20/20 (adaptiveRotation.test.js).
  // Re-pinned 2026-12-28 for B401 minutes honoured: the auto-rotation picked the man to sit by minutes over the WRONG man's target (the two denominators were
  // swapped, so with equal minutes it always chose the biggest target), now by minutes over his OWN target. Every game that substitutes by budget moved, all three
  // arms (3985481064 / 1254419184 / 1852165454 before); the neutral path is unchanged in kind. Real-league effect: scripts/measure/gm-minutes-league.mjs.
  assert.equal(sum({}), 2273038600);
  assert.equal(sum({ coach: unprofiled }), 2204905022);
  assert.equal(sum({ autopilot: false }), 451708807);
});

test("an all-neutral profile reads as no profile, and neutral dials return the engine's old constants", () => {
  assert.equal(coachStyleFor({ id: "nobody" }), null);
  assert.equal(coachStyleFor(null), null);
  assert.equal(fatigueShift(null), 0);
  assert.equal(fatigueShift(NEUTRAL), 0);
  assert.equal(foulLimit(NEUTRAL, 2), null);
  assert.equal(garbageMargin(NEUTRAL), 20);
  assert.equal(garbageMargin(null), 20);
  const roster = [{ id: "a", targetMinutes: 36, age: 30 }, { id: "b", targetMinutes: 20, age: 20 }];
  assert.deepEqual(shapeMinutes(structuredClone(roster), NEUTRAL, { rank: (p) => p.targetMinutes }), roster);
});

// ---------------------------------------------------------------- the dials
function squad(extra = {}) {
  const rank = { s1: 90, s2: 85, s3: 80, s4: 75, s5: 70, b1: 60, b2: 58, b3: 56, b4: 54, r1: 40 };
  const target = { s1: 34, s2: 32, s3: 30, s4: 28, s5: 26, b1: 18, b2: 16, b3: 14, b4: 12, r1: 6 };
  const roster = Object.keys(rank).map((id) => ({ id, rank: rank[id], targetMinutes: target[id], age: id === "r1" ? 20 : 28, ...(extra[id] || {}) }));
  return { roster, opts: { starterIds: ["s1", "s2", "s3", "s4", "s5"], rank: (p) => p.rank } };
}
const total = (r) => r.reduce((s, p) => s + p.targetMinutes, 0);

test("coreLoad moves the two best players' minutes, and the rotation bench absorbs it so the budget holds", () => {
  const { roster, opts } = squad();
  const before = total(roster);
  shapeMinutes(roster, { ...NEUTRAL, coreLoad: 100 }, opts);
  const by = Object.fromEntries(roster.map((p) => [p.id, p.targetMinutes]));
  assert.equal(by.s1, 38);
  assert.equal(by.s2, 34.5);
  assert.equal(by.s3, 30, "a third starter is not the core");
  assert.ok(by.b1 < 18 && by.b2 < 16 && by.b3 < 14, "the bench gave it up");
  assert.ok(Math.abs(total(roster) - before) <= 0.6, "one budget");
  const low = squad();
  shapeMinutes(low.roster, { ...NEUTRAL, coreLoad: 0 }, low.opts);
  assert.equal(low.roster.find((p) => p.id === "s1").targetMinutes, 30, "a coach who spreads the load takes minutes off the star");
});

test("depth is independent of coreLoad: a deep coach shortens starters 3-5, a short one lengthens them, the star is untouched", () => {
  const deep = squad();
  shapeMinutes(deep.roster, { ...NEUTRAL, depth: 100 }, deep.opts);
  const g = (r, id) => r.find((p) => p.id === id).targetMinutes;
  assert.equal(g(deep.roster, "s1"), 34, "depth alone does not touch the star");
  assert.equal(g(deep.roster, "s3"), 27.5);
  assert.ok(g(deep.roster, "b1") > 18);
  const short = squad();
  shapeMinutes(short.roster, { ...NEUTRAL, depth: 0 }, short.opts);
  assert.equal(g(short.roster, "s4"), 30.5);
  // Both at once: a star-heavy coach who still plays a deep bench.
  const both = squad();
  shapeMinutes(both.roster, { ...NEUTRAL, coreLoad: 100, depth: 100 }, both.opts);
  assert.equal(g(both.roster, "s1"), 38);
  assert.equal(g(both.roster, "s3"), 27.5);
});

test("rookieTrust moves the minutes of players 22 or younger, never the core's, and never a protected hero's", () => {
  const trust = squad();
  shapeMinutes(trust.roster, { ...NEUTRAL, rookieTrust: 100 }, trust.opts);
  assert.equal(trust.roster.find((p) => p.id === "r1").targetMinutes, 9);
  const doubt = squad();
  shapeMinutes(doubt.roster, { ...NEUTRAL, rookieTrust: 0 }, doubt.opts);
  assert.equal(doubt.roster.find((p) => p.id === "r1").targetMinutes, 3);
  const young = squad({ s1: { age: 20 } });
  shapeMinutes(young.roster, { ...NEUTRAL, rookieTrust: 0 }, young.opts);
  assert.equal(young.roster.find((p) => p.id === "s1").targetMinutes, 34, "a young star is the core: his minutes are not a rookie question");
  // The hero: his target is his coach-trust contract, whatever the coach's mood.
  const hero = squad({ r1: { hero: true }, s2: { hero: true } });
  shapeMinutes(hero.roster, { ...NEUTRAL, rookieTrust: 0, coreLoad: 100, depth: 100 }, { ...hero.opts, protectedPlayer: (p) => p.hero });
  assert.equal(hero.roster.find((p) => p.id === "r1").targetMinutes, 6);
  assert.equal(hero.roster.find((p) => p.id === "s2").targetMinutes, 32);
});

test("fatigue tolerance, foul caution and garbage margin each read one dial and are bounded", () => {
  assert.equal(fatigueShift({ ...NEUTRAL, fatigueTolerance: 100 }), 10);
  assert.equal(fatigueShift({ ...NEUTRAL, fatigueTolerance: 0 }), -10);
  assert.equal(foulLimit({ ...NEUTRAL, foulCaution: 100 }, 1), 2);
  assert.equal(foulLimit({ ...NEUTRAL, foulCaution: 100 }, 3), 4);
  assert.equal(foulLimit({ ...NEUTRAL, foulCaution: 100 }, 4), 5);
  assert.equal(foulLimit({ ...NEUTRAL, foulCaution: 75 }, 2), 4, "a half-cautious coach allows one more");
  assert.equal(foulLimit({ ...NEUTRAL, foulCaution: 30 }, 2), null, "a reckless coach changes nothing: only the sixth foul sits a man");
  assert.equal(foulLimit({ ...NEUTRAL, foulCaution: 100 }, 5), null, "overtime: nobody is held back");
  assert.equal(garbageMargin({ ...NEUTRAL, garbageMargin: 100 }), 14);
  assert.equal(garbageMargin({ ...NEUTRAL, garbageMargin: 0 }), 26);
  assert.equal(dial({ coreLoad: 75 }, "coreLoad"), 0.5);
});

// ---------------------------------------------------------------- the engine reads them
test("the same coach, the same rosters and seeds, with and without his personality: a core-heavy coach plays his star more, a spreader less", () => {
  const star = (id, unstyled) => {
    let sum = 0;
    for (let g = 0; g < 24; g += 1) {
      const coach = structuredClone(coachById(id));
      if (unstyled) coach.id = `unstyled:${id}`;   // same buffs, tactics and autonomy; the style table is keyed by id
      sum += Math.max(...playGolden(g, { coach: () => coach }).home.roster.map((p) => p.stats.min));
    }
    return sum / 24;
  };
  const [thibs, thibsBare] = [star("thibs-2011-chi"), star("thibs-2011-chi", true)];
  const [lin, linBare] = [star("rookie-hc-2024"), star("rookie-hc-2024", true)];
  assert.ok(thibs > thibsBare + 1, `Thibodeau leans on his star (${thibs.toFixed(1)} vs ${thibsBare.toFixed(1)} bare)`);
  assert.ok(lin < linBare - 0.4, `the developer spreads the load (${lin.toFixed(1)} vs ${linBare.toFixed(1)} bare)`);
});

test("the old per-coach fatigue rule is gone: no coach name or style string decides anything in the engine", () => {
  const src = readFileSync(new URL("../js/engine/sim.js", import.meta.url), "utf8");
  assert.ok(!/thibs/i.test(src), "no coach id in sim.js");
  assert.ok(!/coach\??\.style\??\.includes/.test(src), "no style-string test in sim.js");
});

function liveSim(profileCoach) {
  const pick = (ids) => ids.map(([b, y]) => seasonToCard(ROWS.find((r) => r.bref === b && r.season === y)));
  const h = pick([["paulch01", 2015], ["bryanko01", 2009], ["jamesle01", 2013], ["duncati01", 2003], ["goberru01", 2019], ["nashst01", 2007], ["allenra02", 2008], ["piercpa01", 2008]]);
  const a = pick([["curryst01", 2016], ["thompkl01", 2016], ["duranke01", 2017], ["greendr01", 2017], ["jordade01", 2016], ["iguodan01", 2015], ["livinsh01", 2016]]);
  const sim = new GameSim({
    home: { players: h, starterIds: h.slice(0, 5).map((p) => p.id), coach: profileCoach },
    away: { players: a, starterIds: a.slice(0, 5).map((p) => p.id), coach: { id: "t", name: "T", specialTactics: [], preferred: [], buffs: {} } },
    youSide: "away", injuries: false, speed: 3, onEvent: () => {}, onTick: () => {}, onEnd: () => {},
  });
  sim.quarter = 2; sim.clock = 400;
  return sim;
}

test("a cautious coach sits a starter in foul trouble for the rest of the quarter, and not in crunch time; a reckless one plays him", () => {
  const careful = liveSim({ id: "pop-2003-sas", name: "P", specialTactics: [], preferred: [], buffs: {} });   // foulCaution 65
  const star = careful.home.onCourt[0];
  star.stats.pf = 4;
  assert.equal(careful.protectFouls(careful.home), true, "four in the second quarter sits the star");
  assert.ok(!careful.home.onCourt.some((p) => p.id === star.id));
  assert.equal(careful.home.bench.find((p) => p.id === star.id)._foulSat, true);
  // The quarter's other paths do not bring him back; the next quarter releases him.
  careful.cpuAutoSub(careful.home, { aggressive: true });
  assert.ok(!careful.home.onCourt.some((p) => p.id === star.id), "he stays off");
  careful.nextQuarter();
  assert.equal(careful.home.roster.find((p) => p.id === star.id)._foulSat, false, "released at the next quarter");

  const crunch = liveSim({ id: "pop-2003-sas", name: "P", specialTactics: [], preferred: [], buffs: {} });
  crunch.quarter = 4; crunch.clock = 100;
  crunch.home.onCourt[0].stats.pf = 5;
  assert.equal(crunch.protectFouls(crunch.home), false, "the last two minutes: he plays on");

  const reckless = liveSim({ id: "thibs-2011-chi", name: "T", specialTactics: [], preferred: [], buffs: {} });   // foulCaution 40
  reckless.home.onCourt[0].stats.pf = 4;
  assert.equal(reckless.protectFouls(reckless.home), false, "a reckless coach changes nothing");
});

test("a human's manual rotation is not coached: with autorotation off the user's side gets no profile sub", () => {
  const sim = liveSim({ id: "t", name: "T", specialTactics: [], preferred: [], buffs: {} });
  // The user is the AWAY side here; give it a cautious profile and a man in foul trouble: autoSubsByFatigue is reached only through autoRotation.
  sim.away.profile = { ...NEUTRAL, foulCaution: 100 };
  const star = sim.away.onCourt[0];
  star.stats.pf = 4;
  sim.autoRotation = false;
  for (let i = 0; i < 60 && sim.quarter === 2; i += 1) { star.stats.pf = 4; sim.step(); }
  assert.ok(sim.away.onCourt.some((p) => p.id === star.id), "the human's man is still on the floor: nothing coached him off");
  assert.equal(star._foulSat ?? false, false, "nobody was foul-sat on the human side");
  sim.autoRotation = true;   // the same man, once he hands the rotation to the engine, is coached
  star.stats.pf = 4;
  sim.autoSubsByFatigue();   // the human's auto-rotation path
  assert.ok(!sim.away.onCourt.some((p) => p.id === star.id), "coached once the rotation is the engine's");
});

// ---------------------------------------------------------------- the data
test("every coach has a profile entry, values are whole numbers 0-100, and a named coach's design value is his measured value plus an explicit style offset", () => {
  assert.deepEqual(COACH_STYLE_SOURCES.map((e) => e.id).sort(), COACHES.map((c) => c.id).sort(), "all 20 coaches, no stranger");
  for (const e of COACH_STYLE_SOURCES) {
    const design = designOf(e);
    for (const d of DIMENSIONS) assert.ok(Number.isInteger(design[d]) && design[d] >= 0 && design[d] <= 100, `${e.id}.${d}`);
    if (e.measured) {
      const m = fromMeasured(e.measured);
      for (const d of ["coreLoad", "depth"]) {
        const offset = e.style[d] || 0;
        assert.ok(Math.abs(offset) <= 20, `${e.id}: a style offset stays modest`);
        assert.equal(design[d], Math.max(0, Math.min(100, m[d] + offset)), `${e.id}.${d} = measured + style`);
      }
      assert.equal(e.source, "roster.json");
    } else {
      assert.equal(e.source, "template");
      assert.equal(provenance(e.id, "depth"), "inferred");
    }
  }
  assert.equal(provenance("thibs-2011-chi", "coreLoad"), "measured");
  assert.equal(provenance("thibs-2011-chi", "depth"), "measured+style");
  assert.equal(provenance("thibs-2011-chi", "foulCaution"), "inferred");
});

test("the stored measurements are still what roster.json says (a stale number would silently move a coach)", () => {
  const mean = (xs) => xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length);
  const line = (rows) => {
    const real = rows.filter((r) => r.gp >= 10 && r.mpg > 0).sort((a, b) => b.mpg - a.mpg);
    return { top1: real[0]?.mpg || 0, deep: real.filter((r) => r.mpg >= 15 && r.gp >= 25).length };
  };
  const at = (season, team) => ROWS.filter((r) => r.season === season && r.team === team);
  for (const e of COACH_STYLE_SOURCES.filter((x) => x.measured)) {
    const { season, team } = e.measured;
    const mine = line(at(season, team));
    assert.ok(Math.abs(mine.top1 - e.measured.top1Mpg) < 0.06, `${e.id} top-1 ${mine.top1}`);
    assert.equal(mine.deep, e.measured.deepMen, `${e.id} deep men`);
    const teams = [...new Set(ROWS.filter((r) => r.season === season).map((r) => r.team))].filter((t) => at(season, t).filter((r) => r.gp >= 10).length >= 8);
    const lg = teams.map((t) => line(at(season, t)));
    assert.ok(Math.abs(mean(lg.map((x) => x.top1)) - e.measured.leagueTop1Mpg) < 0.06, `${e.id} league top-1`);
    assert.ok(Math.abs(mean(lg.map((x) => x.deep)) - e.measured.leagueDeepMen) < 0.06, `${e.id} league deep`);
  }
});

// ---------------------------------------------------------------- the wiring: every mode that plays a game hands its clubs their coaches
import { coachResolver, gameCoach } from "../js/reborn/agency.js";
import { opponentCoach, hostedSquad } from "../js/data/hostedPlay.js";
import { simLeagueGame } from "../js/reborn/league.js";
import { rosterCards } from "../js/reborn/rosters.js";
import { resolveCoach } from "../js/data/account.js";

test("a Reborn club's coach is the real one on record, else its seeded archetype, and the archetypes have personalities", () => {
  assert.equal(gameCoach("CHI", 1996).id, "phil-1996-chi", "the real coach where there is one");
  const seeded = gameCoach("CHI", 1997);
  assert.ok(seeded.archetype && seeded.id.startsWith("archetype:"));
  assert.ok(coachStyleFor(seeded), "an archetype coach is not neutral");
  assert.deepEqual(gameCoach("CHI", 1997), gameCoach("CHI", 1997), "seeded: the same club and year always get the same coach");
  const seen = new Set(["CHI", "LAL", "SEA", "UTA", "MIA", "HOU", "PHO", "POR", "SAS", "ATL"].map((t) => gameCoach(t, 1997).archetype));
  assert.ok(seen.size >= 3, "the archetypes are spread over the clubs");
});

test("the coaches option: true = every club's coach, false = none, a function = the caller's own (and it is asked for both clubs of the game)", () => {
  assert.equal(coachResolver(true), gameCoach);
  assert.equal(coachResolver(false), null);
  assert.equal(coachResolver(undefined), null);
  const fn = () => null;
  assert.equal(coachResolver(fn), fn);
  const season = 1997;
  const asked = [];
  const cards = (id) => rosterCards(ROWS, id, season);
  const game = { homeId: "CHI", awayId: "SEA", ordinal: 0 };
  const probe = simLeagueGame({ cards, game, seed: "wire", year: season, coaches: (id, y) => { asked.push([id, y]); return { id: `probe:${id}`, buffs: {}, specialTactics: [], preferred: [] }; } });
  assert.deepEqual(asked, [["CHI", season], ["SEA", season]]);
  assert.equal(probe.sim.home.coach.id, "probe:CHI");
  // seed wire-5 (was wire-7, 2026-12-19, B240 AC5 adaptation discipline; wire-4 after AC3, wire-2 before adaptive usage): in most seeds the home assistant adjusts at a
  // managed break and leaves a "托管助手" philosophy on sim.home.coach, so "null" only holds for a game where it never ran; each adaptive slice moved the trajectory
  // of the old pick. The test is about who the club gets from `coaches`, not about the assistant.
  assert.equal(simLeagueGame({ cards, game, seed: "wire-5", year: season, coaches: false }).sim.home.coach, null, "false: the old coach-less game");
  assert.ok(simLeagueGame({ cards, game, seed: "wire-5", year: season }).sim.home.coach?.id, "the default hands the club its coach");
});

test("hosted league: the squad plays under the coach the player hired, a real opponent under the coach on record", () => {
  const account = { coachId: "kerr-2016-gsw", playerIds: [] };
  assert.equal(resolveCoach(account.coachId).id, "kerr-2016-gsw");
  assert.equal(opponentCoach("GSW|2016").id, "kerr-2016-gsw");
  assert.ok(opponentCoach("CHI|1997").archetype, "a season with no coach on record gets the seeded one");
  assert.equal(hostedSquad({ playerIds: [] }), null, "no squad, no game");
});

test("a Reborn hero's own minute target survives any coach: the personality never reshapes his contract", () => {
  const hero = (age) => ({ ...seasonToCard(ROWS.find((r) => r.bref === "garneke01" && r.season === 2004)), age, rebornClone: true, targetMinutes: 24 });
  const others = [["paulch01", 2015], ["bryanko01", 2009], ["jamesle01", 2013], ["duncati01", 2003], ["goberru01", 2019], ["nashst01", 2007], ["allenra02", 2008]]
    .map(([b, y]) => seasonToCard(ROWS.find((r) => r.bref === b && r.season === y)));
  const target = (coach) => {
    const h = hero(20);
    const sim = new GameSim({ home: { players: [h, ...others], starterIds: others.slice(0, 5).map((p) => p.id), coach }, away: { players: others, starterIds: others.slice(0, 5).map((p) => p.id) }, youSide: "home", injuries: false, speed: 3, onEvent: () => {}, onTick: () => {}, onEnd: () => {} });
    return sim.home.roster.find((p) => p.id === h.id).targetMinutes;
  };
  const harsh = { id: "x", archetype: "stubborn", buffs: {}, specialTactics: [], preferred: [] };   // rookieTrust 35: would cut a rookie
  const kind = { id: "y", archetype: "open", buffs: {}, specialTactics: [], preferred: [] };        // rookieTrust 70: would raise one
  assert.equal(target(harsh), 24);
  assert.equal(target(kind), 24);
  assert.equal(target(null), 24);
});

test("the measurement hook: an entry can pin the tempo and switch dials off one by one, an all-neutral entry is no profile, and no shipped entry uses it", () => {
  assert.ok(COACH_STYLE_SOURCES.every((e) => e.tempoLean === undefined), "shipped coaches derive their tempo from their own tactics, as before");
  const real = COACHES.find((c) => c.id === "dantonio-2018-hou");
  const full = coachStyleFor(real);
  assert.ok(full.tempoLean > 60 && full.coreLoad > 50, "the real D'Antoni: fast and core-heavy");
  const ablate = (id, entry) => { STYLE_ENTRIES.set(id, { id, source: "ablation", style: {}, ...entry }); return coachStyleFor({ ...real, id }); };
  try {
    const tempoOnly = ablate("t1", { inferred: {}, tempoLean: full.tempoLean });
    assert.equal(tempoOnly.tempoLean, full.tempoLean);
    assert.ok(DIMENSIONS.every((d) => tempoOnly[d] === NEUTRAL[d]) && tempoOnly.defenseAggression === NEUTRAL.defenseAggression, "everything else neutral");
    const pinnedDown = ablate("t2", { inferred: { coreLoad: 90 }, tempoLean: 50 });
    assert.equal(pinnedDown.tempoLean, 50, "the pin beats the tempo his own tactics would give");
    assert.equal(pinnedDown.coreLoad, 90);
    assert.equal(ablate("t3", { inferred: {}, tempoLean: 50 }), null, "all neutral: no profile at all, exactly a coach without a personality");
  } finally { for (const id of ["t1", "t2", "t3"]) STYLE_ENTRIES.delete(id); }
});
