/**
 * My Team league tiers, Phase 0 (measurement only). How does the size of the pool a CPU club is drawn from (leagueTier.js) move the league's strength, and
 * what do rosters of different quality win against it?
 *
 * Rosters (12 distinct people, 3 guards / 3 wings / 3 bigs + 3 free, seeded, balanced by position): `fresh` = a first random draw (autoFillTeam),
 * `developed` = ordinary player-seasons, overall 70-80, `collector` = overall >= 86. Each plays every CPU club at home and away (62 real games, same
 * GameSim and the same fixed seeds across pools). No hidden bonus either way: only WHICH player-seasons the CPU clubs may use changes.
 *
 * Usage: node scripts/measure/league-tier.mjs [pools=80,160,320,640] [leagueSeeds=3]
 */
import { readFileSync } from "node:fs";
import { PLAYERS, seasonToCard, overall } from "../../js/data/players.js";
import { createSeason, liveTeam } from "../../js/engine/season.js";
import { autoFillTeam } from "../../js/engine/draft.js";
import { GameSim } from "../../js/engine/sim.js";
import { hashSeed, seededStream } from "../../js/core/seededRandom.js";

const ROWS = JSON.parse(readFileSync(new URL("../../js/data/roster.json", import.meta.url), "utf8")).players;
if (!PLAYERS.length) PLAYERS.push(...ROWS.map(seasonToCard));
const POOLS = (process.argv[2] || "80,160,320,640").split(",").map(Number);
const SEEDS = Number(process.argv[3]) || 3;
const f = (n, d = 1) => (Number.isFinite(n) ? n.toFixed(d) : "-");
const GROUP = (pos) => (["PG", "SG"].includes(pos) ? "G" : pos === "SF" ? "W" : "B");
const ovr = new Map(PLAYERS.map((p) => [p, overall(p)]));
const strength = (players) => players.map((p) => ovr.get(p) ?? overall(p)).sort((a, b) => b - a).slice(0, 8).reduce((s, v) => s + v, 0) / 8;

/** 12 distinct people from an overall band, 3 per position group + 3 free, seeded. */
function bandRoster(lo, hi, seed) {
  const rnd = seededStream(hashSeed(`band|${lo}|${seed}`));
  const band = PLAYERS.filter((p) => ovr.get(p) >= lo && ovr.get(p) <= hi);
  const used = new Set(), out = [];
  const take = (pred, n) => {
    const cands = band.filter((p) => pred(p) && !used.has(p.bref || p.id));
    for (let i = 0; i < n && cands.length; i += 1) {
      const p = cands.splice(Math.floor(rnd() * cands.length), 1)[0];
      if (used.has(p.bref || p.id)) { i -= 1; continue; }
      used.add(p.bref || p.id); out.push(structuredClone(p));
    }
  };
  for (const g of ["G", "W", "B"]) take((p) => GROUP(p.pos) === g, 3);
  take(() => true, 12 - out.length);
  return out;
}

const rosters = (seed, coach) => ({
  fresh: { players: autoFillTeam("User", 12, { power: 0 }).players, coach },
  developed: { players: bandRoster(70, 80, seed), coach },
  collector: { players: bandRoster(86, 99, seed), coach },
});

const results = {};
for (const pool of POOLS) {
  for (let seed = 1; seed <= SEEDS; seed += 1) {
    const real = Math.random;
    Math.random = seededStream(hashSeed(`lt|${seed}`)); // same user rosters for every pool, same league RNG stream start
    const coach = autoFillTeam("C", 12, {}).coach;
    const mine = rosters(seed, coach);
    const cpuRandom = seededStream(hashSeed(`cpu|${pool}|${seed}`));
    Math.random = cpuRandom;
    const stFor = (userTeam) => createSeason({ userTeamId: "LAS", userTeamName: "User", userTeam, mode: "modern", year: 2024, seed, leaguePool: pool });
    const base = stFor(mine.fresh);
    Math.random = real;
    const ids = Object.keys(base.teams).filter((i) => i !== "LAS");
    const cpuStrength = ids.map((i) => strength(base.teams[i].players)).sort((a, b) => a - b);
    const r = (results[pool] ||= { lo: [], med: [], hi: [], own: {} });
    r.lo.push(cpuStrength[0]); r.med.push(cpuStrength[15]); r.hi.push(cpuStrength[30]);
    for (const [kind, team] of Object.entries(mine)) {
      base.teams.LAS = { ...base.teams.LAS, players: structuredClone(team.players), coach: team.coach };
      let wins = 0, margin = 0, n = 0;
      for (let i = 0; i < ids.length * 2; i += 1) {
        const opp = ids[i % ids.length], homeIsUser = i < ids.length;
        const h = liveTeam(base, homeIsUser ? "LAS" : opp), a = liveTeam(base, homeIsUser ? opp : "LAS");
        const sim = new GameSim({ home: h, away: a, youSide: homeIsUser ? "home" : "away", injuries: false, speed: 3, lang: "en", rng: seededStream(hashSeed(`g|${seed}|${kind}|${i}`)), onEvent() {}, onTick() {}, onEnd() {} });
        const s = sim.runFast(); const my = homeIsUser ? s.score.home - s.score.away : s.score.away - s.score.home;
        wins += my > 0 ? 1 : 0; margin += my; n += 1;
      }
      const o = (r.own[kind] ||= { str: [], win: [], mar: [] });
      o.str.push(strength(team.players)); o.win.push(wins / n); o.mar.push(margin / n);
    }
  }
}
const avg = (a) => a.reduce((s, v) => s + v, 0) / a.length;
console.log(`pool | CPU club strength (best-8 OVR): weakest / median / strongest | ${["fresh", "developed", "collector"].map((k) => k.padEnd(34)).join(" | ")}`);
for (const pool of POOLS) {
  const r = results[pool];
  console.log(`${String(pool).padStart(4)} | ${f(avg(r.lo))} / ${f(avg(r.med))} / ${f(avg(r.hi))}`.padEnd(50) + ["fresh", "developed", "collector"].map((k) => ` | str ${f(avg(r.own[k].str))}  win ${f(avg(r.own[k].win) * 100, 0)}%  margin ${f(avg(r.own[k].mar))}`.padEnd(37)).join(""));
}
console.log(`\n(${SEEDS} league seeds x 62 games per roster per pool; same user rosters and game seeds in every pool)`);
