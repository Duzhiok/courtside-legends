// B160 C1 measurement. Part 1: how often does a REAL roster vacancy (teammates who really missed games, from the data's gp, only when
// the bench is used up) open a tier for a bench rookie, per position? Part 2: real Reborn games: the same heroes, whole seasons; what a
// vacancy does to minutes and trust against the games of the same standing without one.
// Usage: node scripts/measure/vacancy-reach.mjs [teamSeasons=100] [heroes=8]
import { readFileSync } from "node:fs";
import { absentRows, vacancyFor, POSITION_LINE, SHORT_BY } from "../../js/reborn/availability.js";
import { ROLE_MINUTES } from "../../js/reborn/trust.js";
import { createRebornState } from "../../js/reborn/identity.js";
import { buildSeason, playGame } from "../../js/reborn/season.js";

const ROWS = JSON.parse(readFileSync(new URL("../../js/data/roster.json", import.meta.url), "utf8")).players;
const SAMPLE = Number(process.argv[2]) || 100;
const HEROES = Number(process.argv[3]) || 8;
const pct = (a, b) => `${(100 * a / b).toFixed(1)}%`;
const avg = (xs) => (xs.length ? (xs.reduce((s, x) => s + x, 0) / xs.length).toFixed(2) : "n/a");

// ---- Part 1: availability alone (a 4-minute rookie at each position on each sampled team-season) ----
const teams = new Map();
for (const r of ROWS) {
  const k = `${r.season}|${r.team}`;
  if (!teams.has(k)) teams.set(k, []);
  teams.get(k).push(r);
}
const keys = [...teams.keys()].sort();
const picked = keys.filter((_, i) => i % Math.max(1, Math.floor(keys.length / SAMPLE)) === 0).slice(0, SAMPLE);
const byPos = Object.fromEntries(POSITION_LINE.map((p) => [p, { g: 0, open: 0, seasons: [] }]));
let teamGames = 0;
let alteredGames = 0;
for (const key of picked) {
  const rs = teams.get(key);
  const per = Object.fromEntries(POSITION_LINE.map((p) => [p, 0]));
  for (let gi = 0; gi < 82; gi++) {
    const out = absentRows(rs, { seed: "m", year: Number(key.split("|")[0]), gameIndex: gi, scheduleLength: 82 });
    teamGames += 1;
    if (out.length) alteredGames += 1;
    for (const pos of POSITION_LINE) {
      byPos[pos].g += 1;
      if (vacancyFor(pos, out, ROLE_MINUTES.garbage).length) { byPos[pos].open += 1; per[pos] += 1; }
    }
  }
  for (const pos of POSITION_LINE) byPos[pos].seasons.push(per[pos]);
}
const q = (xs, f) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length * f)];
console.log(`PART 1: ${picked.length} real team-seasons, ${teamGames} team-games, "short-handed" = ${SHORT_BY}+ rotation men fewer than the team's usual`);
console.log(`  games whose roster is changed by a real absence (either team): ${pct(alteredGames, teamGames)}`);
for (const pos of POSITION_LINE) {
  const s = byPos[pos].seasons;
  console.log(`  a garbage-time ${pos} rookie gets an opening in ${pct(byPos[pos].open, byPos[pos].g).padStart(5)} of games; per season: median ${q(s, 0.5)}, p75 ${q(s, 0.75)}, p90 ${q(s, 0.9)}, never ${pct(s.filter((x) => x === 0).length, s.length)} of team-seasons`);
}

// ---- Part 2: real games ----
const rows = [];
for (let h = 1; h <= HEROES; h++) {
  let reborn = createRebornState(`vacancy-measure-${h}`, ROWS);
  const season = { ...buildSeason(reborn, ROWS), league: false }; // only his own games: the other teams' days do not change them
  for (let i = 0; i < season.games.length; i++) {
    const out = await playGame(reborn, season, ROWS, {});
    if (!out) break;
    reborn = out.reborn;
    const r = out.report;
    rows.push({ hero: h, min: r.line.min, delta: r.trustDelta, base: r.vacancy?.baseRole || r.roleBefore, role: r.roleBefore, open: !!r.vacancy, trustAfter: r.trustAfter });
  }
}
const open = rows.filter((r) => r.open);
console.log(`\nPART 2: ${HEROES} real Reborn rookies x a full schedule = ${rows.length} real games`);
console.log(`  games with a vacancy: ${open.length} (${pct(open.length, rows.length)}); per hero: ${[...new Set(rows.map((r) => r.hero))].map((h) => open.filter((r) => r.hero === h).length).join(", ")}`);
for (const base of ["dnp", "garbage", "bench", "rotation"]) {
  const same = rows.filter((r) => r.base === base);
  const withV = same.filter((r) => r.open);
  const without = same.filter((r) => !r.open);
  if (!same.length) continue;
  console.log(`  standing ${base.padEnd(8)}: minutes ${avg(without.map((r) => r.min))} normally (${without.length} games) vs ${avg(withV.map((r) => r.min))} with an opening (${withV.length} games); trust per game ${avg(without.map((r) => r.delta))} vs ${avg(withV.map((r) => r.delta))}`);
}
const bump = open.filter((r) => r.role !== r.base).length;
console.log(`  every opening lifted exactly one tier: ${bump === open.length} (${bump}/${open.length})`);
