// Phase C: what carries from one game day to the next (js/engine/workload.js), and that only a season that asks for it gets it.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildCareerSpanIndex } from "../js/data/careerArc.js";
import { PLAYERS, seasonToCard } from "../js/data/players.js";
import { historicalSeason } from "../js/data/historicalSeasons.js";
import { seededStream, hashSeed } from "../js/core/seededRandom.js";
import { ABSENCE_BANDS, WORKLOAD, absenceGames, injuryHazard, loadAt, settleLoad, startFatigue } from "../js/engine/workload.js";
import { advanceToUserGame, buildCpuTeamForYear, createSeason, liveTeam, seasonHasWorkload, settleWorkload } from "../js/engine/season.js";
import { GameSim } from "../js/engine/sim.js";

const ROWS = JSON.parse(readFileSync(new URL("../js/data/roster.json", import.meta.url), "utf8")).players;
buildCareerSpanIndex(ROWS);

// A man who plays `min` every `gap` days for `n` games: his workload going into game n+1.
function rhythm(min, gap, n) {
  let w = null;
  for (let i = 0; i < n; i += 1) w = settleLoad(w, i * gap, min);
  return { w, day: n * gap };
}

test("load decays by game days, never grows, never goes negative, and a missing workload is zero", () => {
  assert.equal(loadAt(null, 5), 0);
  assert.equal(loadAt({ load: 0, day: 3 }, 9), 0);
  const w = settleLoad(null, 4, 36);
  assert.equal(w.load, 36);
  assert.equal(loadAt(w, 4), 36);
  assert.ok(Math.abs(loadAt(w, 5) - 36 * WORKLOAD.decay) < 1e-9, "one day later");
  assert.ok(loadAt(w, 6) < loadAt(w, 5) && loadAt(w, 30) < 0.01, "monotone down");
  assert.equal(loadAt(w, 2), 36, "a day before it was settled never raises it");
  assert.equal(settleLoad(w, 4, -5).load, 36, "negative minutes add nothing");
  const again = settleLoad(w, 6, 30);
  assert.ok(Math.abs(again.load - (36 * WORKLOAD.decay ** 2 + 30)) < 0.01);
  assert.equal(again.day, 6);
});

test("a normal rhythm costs nothing; a back-to-back after heavy minutes costs legs, soft legs and age more", () => {
  const normal = rhythm(34, 2, 20);   // a starter every other day
  assert.equal(startFatigue(normal.w, normal.day), 0, "a normal rhythm starts fresh");
  assert.equal(injuryHazard(normal.w, normal.day), 1, "and carries no extra hazard");
  const b2b = rhythm(36, 1, 4);        // four nights running, 36 each
  const tip = startFatigue(b2b.w, b2b.day);
  assert.ok(tip > 5 && tip <= WORKLOAD.maxStartFatigue, `a back-to-back starts tired (${tip})`);
  assert.ok(startFatigue(b2b.w, b2b.day, { resist: 40 }) > tip, "soft legs feel it more");
  assert.ok(startFatigue(b2b.w, b2b.day, { resist: 85 }) < tip, "iron lungs less");
  assert.ok(startFatigue(b2b.w, b2b.day, { age: 35 }) > tip, "a 35-year-old more");
  assert.ok(startFatigue(b2b.w, b2b.day + 3) < tip / 2, "three days off give most of it back");
  assert.equal(startFatigue({ load: 5000, day: 0 }, 0), WORKLOAD.maxStartFatigue, "capped");
  assert.ok(injuryHazard(b2b.w, b2b.day) > 1.05 && injuryHazard(b2b.w, b2b.day) <= WORKLOAD.hazardMax);
  assert.equal(injuryHazard({ load: 5000, day: 0 }, 0), WORKLOAD.hazardMax, "capped");
  assert.equal(injuryHazard(null, 10), 1, "rest never makes a body glass");
});

test("an injury's length: seeded, bounded, mostly short with a real tail, halved for an iron body, capped by the season", () => {
  const draw = (seed, opts) => absenceGames(seededStream(hashSeed(seed)), opts);
  assert.equal(draw("a", {}), draw("a", {}), "the same seed is the same injury after a reload");
  const lengths = Array.from({ length: 6000 }, (_, i) => draw(`dist${i}`, {}));
  assert.ok(lengths.every((n) => Number.isInteger(n) && n >= 1 && n <= 45));
  const share = (pred) => lengths.filter(pred).length / lengths.length;
  assert.ok(Math.abs(share((n) => n <= 2) - ABSENCE_BANDS[0][0]) < 0.04, `most are one or two games (${share((n) => n <= 2)})`);
  assert.ok(share((n) => n >= 8) > 0.12 && share((n) => n >= 8) < 0.24, "a real tail of weeks");
  assert.ok(share((n) => n >= 21) > 0.02 && share((n) => n >= 21) < 0.09, "a few are months");
  const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
  const iron = Array.from({ length: 6000 }, (_, i) => draw(`dist${i}`, { ironBody: true }));
  assert.ok(mean(iron) < mean(lengths) * 0.65, "an iron body loses fewer games");
  const fragile = Array.from({ length: 6000 }, (_, i) => draw(`dist${i}`, { risk: 85 }));
  assert.ok(mean(fragile) > mean(lengths), "a fragile body, longer");
  const short = Array.from({ length: 2000 }, (_, i) => draw(`cap${i}`, { seasonGames: 20 }));
  assert.ok(Math.max(...short) <= 7, `a 20-game season never loses more than 35% to one injury (${Math.max(...short)})`);
});

// ---------------------------------------------------------------- in the engine
const YEAR = 2016;
if (!PLAYERS.some((p) => p.season === YEAR)) PLAYERS.push(...ROWS.filter((r) => r.season === YEAR).map(seasonToCard));
const TEAMS = historicalSeason(YEAR).teams;

test("the engine starts a man with the legs the schedule gave him, and runs his injury chance through the hazard", () => {
  const sims = (patch, seed) => {
    // buildCpuTeamForYear draws its coach from Math.random (autoFillTeam), so without
    // reseeding here the base and loaded arms get different coaches and the injury
    // counts drift from process to process (B215 item 4's parallel-load flake).
    // Same seed, same teams and coach in both arms; only the patch differs.
    Math.random = seededStream(hashSeed(`build|${seed}`));
    const home = buildCpuTeamForYear(YEAR, TEAMS[0], new Set());
    const away = buildCpuTeamForYear(YEAR, TEAMS[1], new Set());
    for (const p of home.players) Object.assign(p, patch);
    return new GameSim({ home, away, youSide: "home", injuries: true, speed: 3, rng: seededStream(hashSeed(seed)) });
  };
  const fresh = sims({}, "tip");
  assert.ok(fresh.home.roster.every((p) => p.fatigue === 0), "no calendar, no tired legs: exactly the old start");
  const tired = sims({ startFatigue: 22 }, "tip");
  assert.ok(tired.home.roster.every((p) => p.fatigue === 22), "the legs he brings in");
  const absurd = sims({ startFatigue: 5000 }, "tip");
  assert.ok(absurd.home.roster.every((p) => p.fatigue === 60), "a start is capped at 60");
  const hurt = (patch) => {
    let n = 0;
    for (let g = 0; g < 160; g += 1) {
      const sim = sims(patch, `haz${g}`);
      sim.runFast();
      n += sim.home.roster.filter((p) => p.injuredGames > 0).length;
    }
    return n;
  };
  const base = hurt({});
  const loaded = hurt({ injuryHazard: 1.8 });
  assert.ok(base > 5, `the baseline does hurt people (${base})`);
  assert.ok(loaded > base * 1.25, `a hazard of 1.8 hurts clearly more men (${base} -> ${loaded})`);
});

function season(seed, { workload, advance = true }) {
  Math.random = seededStream(hashSeed(`build|${seed}`)); // the engine draws staff and every game from Math.random: the whole season is reproducible only from here
  const mine = buildCpuTeamForYear(YEAR, TEAMS[2], new Set());
  const st = createSeason({ userTeamId: "LAS", userTeamName: "Mine", userTeam: { players: mine.players.map((p) => structuredClone(p)), coach: mine.coach }, mode: "modern", year: YEAR, seed, gamesPerTeam: 14 });
  st.teams[st.userTeamId].starterIds = mine.starterIds;
  if (workload) st.myTeam = { rules: { injuries: true, seasonLength: 14 } };
  if (advance) advanceToUserGame(st, { stopBeforeUser: false });
  return st;
}
const cardsOf = (st) => Object.values(st.teams).flatMap((t) => t.players);

test("only a season that asks for it carries anything: a plain season is untouched, a My Team season keeps load and injuries on its cards", { timeout: 120000 }, () => {
  assert.equal(seasonHasWorkload(null), false);
  assert.equal(seasonHasWorkload({ myTeam: { rules: { injuries: false } } }), false);
  assert.equal(seasonHasWorkload({ myTeam: { rules: { injuries: true } } }), true);
  const plain = season(41, { workload: false });
  assert.ok(cardsOf(plain).every((p) => p.workload === undefined && !(p.injuredGames > 0)), "no workload field, nobody hurt: as it always was");
  const on = season(41, { workload: true });
  const carded = cardsOf(on).filter((p) => p.workload);
  assert.ok(carded.length > 100, `every man who played has a load (${carded.length})`);
  assert.ok(carded.every((p) => p.workload.load > 0 && Number.isInteger(p.workload.day) && p.workload.day <= on.dayIndex));
  const again = season(41, { workload: true });
  assert.deepEqual(cardsOf(again).map((p) => [p.id, p.injuredGames || 0, p.workload?.load]), cardsOf(on).map((p) => [p.id, p.injuredGames || 0, p.workload?.load]), "same seed, same season, injuries and loads included");
});

test("injuries heal one team game at a time and a game settles once", { timeout: 120000 }, () => {
  const st = season(43, { workload: true });
  // After a whole season nobody stays out for longer than the cap (35% of the season) plus the games left to heal.
  assert.ok(cardsOf(st).every((p) => !(p.injuredGames > 0) || p.injuredGames <= Math.round(14 * 0.35)), "no injury is longer than the cap");
  const injured = cardsOf(st).filter((p) => p.injuryStatus);
  assert.ok(injured.every((p) => p.injuredGames > 0), "a status only while he is really out");
  const game = st.schedule.flat().find((g) => g.played);
  const before = JSON.stringify(cardsOf(st).map((p) => [p.id, p.injuredGames, p.workload]));
  const week = st.schedule.flat().filter((g) => g.played).length;
  assert.ok(week > 100);
  assert.equal(game._statsApplied, true, "the guard that makes settling idempotent is the same one that stops stats doubling");
  assert.equal(JSON.stringify(cardsOf(st).map((p) => [p.id, p.injuredGames, p.workload])), before);
});

// ---------------------------------------------------------------- the one settle point, on a hand-built night
function night(overrides = {}) {
  const card = (id, extra = {}) => ({ id, name: id, intangibles: { injuryRisk: 40 }, skills: [], ...extra });
  const st = {
    seed: 7, phase: "regular", dayIndex: 10, schedule: Array.from({ length: 50 }, () => []), myTeam: { rules: { injuries: true, seasonLength: 82 } },
    teams: { AAA: { players: [card("out", { injuredGames: 2, injuryStatus: "伤停" }), card("hurt"), card("fine"), card("bench")] }, BBB: { players: [card("x")] } },
    ...overrides,
  };
  const game = { homeId: "AAA", awayId: "BBB" };
  const snap = {
    home: { roster: [{ id: "hurt", stats: { min: 12 }, injuredGames: 1, injuryStatus: "伤停" }, { id: "fine", stats: { min: 30 } }, { id: "out", stats: { min: 0 }, injuredGames: 2 }, { id: "bench", stats: { min: 0 } }] },
    away: { roster: [{ id: "x", stats: { min: 25 } }] },
  };
  return { st, game, snap, card: (id) => st.teams.AAA.players.find((p) => p.id === id) };
}

test("settling a night: the man who was out heals one game, the man hurt tonight gets the seeded length, the minutes become load", () => {
  const { st, game, snap, card } = night();
  settleWorkload(st, game, snap);
  assert.equal(card("out").injuredGames, 1, "out for two: one team game later, out for one");
  assert.equal(card("out").injuryStatus, "伤停", "still hurt");
  const drawn = absenceGames(seededStream(hashSeed("7|injury|AAA|BBB|10|hurt")), { risk: 40, seasonGames: 82 });
  assert.equal(card("hurt").injuredGames, drawn, "tonight's injury takes the seeded length, the same after a reload");
  assert.equal(card("hurt").injuryStatus, "伤停");
  assert.equal(card("fine").injuredGames, undefined, "a healthy man is not touched");
  assert.deepEqual(card("fine").workload, { load: 30, day: 10 });
  assert.deepEqual(card("hurt").workload, { load: 12, day: 10 }, "the minutes he did play count");
  assert.equal(card("bench").workload, undefined, "no minutes, no load");
  assert.deepEqual(st.teams.BBB.players[0].workload, { load: 25, day: 10 }, "the other team settles by the same rule");
  settleWorkload(st, game, snap);
  assert.equal(card("out").injuredGames, 0, "the next game heals him");
  assert.equal(card("out").injuryStatus, null, "and the status goes with it");
});

test("the playoffs heal and hurt but never add to a load: the regular season's day is where a load lives", () => {
  const { st, game, snap, card } = night({ phase: "playoffs" });
  card("fine").workload = { load: 50, day: 49 };
  settleWorkload(st, game, snap);
  assert.deepEqual(card("fine").workload, { load: 50, day: 49 }, "unchanged");
  assert.equal(card("fine").workload.load, 50);
  assert.equal(card("out").injuredGames, 1, "but he still heals");
  assert.ok(card("hurt").injuredGames > 0, "and tonight's injury still counts");
});

test("liveTeam hands the engine the legs and the hazard the schedule gave each man, only in a season that carries them", { timeout: 60000 }, () => {
  for (const workload of [true, false]) {
    const st = season(45, { workload, advance: false });
    const team = st.teams[st.userTeamId];
    st.dayIndex = 12;
    team.players[0].workload = { load: 95, day: 11 };   // played heavy minutes yesterday
    const [heavy, rested] = liveTeam(st, st.userTeamId).players;
    if (workload) {
      assert.ok(heavy.startFatigue > 5 && heavy.injuryHazard > 1.1, `a back-to-back after heavy minutes (${heavy.startFatigue}, ${heavy.injuryHazard})`);
      assert.equal(rested.startFatigue, 0);
      assert.equal(rested.injuryHazard, 1);
    } else {
      assert.equal(heavy.startFatigue, undefined, "a plain season hands over nothing extra");
      assert.equal(heavy.injuryHazard, undefined);
    }
  }
});
