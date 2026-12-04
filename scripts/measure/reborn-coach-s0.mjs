// Coach Personality 2.0 / Reborn wiring: what changes when a Reborn club's coach reaches the engine (it never did before)?
// Same seeds, same rosters, three arms: OFF = the old coach-less game (`coaches:false`); COACH = every club's coach with his PERSONALITY stripped (tactics, buffs, autonomy only);
// FULL = the coach with his personality (`coaches:true`). OFF->COACH is what merely having a coach does; COACH->FULL is what the six dials add.
//  A) the hero's season: minutes, points, coach trust, wins, for a spread of custom heroes (different clubs, so different coaches).
//  B) the league: the whole schedule of CPU games, points per game, the spread of records, and how many teams a coach moved by more than 4 wins.
// Usage: node scripts/measure/reborn-coach-s0.mjs [startYear=1996] [heroes=8] [leagueSeeds=1] (heroes 0 skips part A)
import { readFileSync } from "node:fs";
import { newSpec } from "../../js/ui/reborn/customBuilder.js";
import { createRebornFromChoice } from "../../js/ui/reborn/creation.js";
import { buildSeason, playGame } from "../../js/reborn/season.js";
import { leagueSchedule, simLeagueGame } from "../../js/reborn/league.js";
import { rosterCards } from "../../js/reborn/rosters.js";
import { gameCoach } from "../../js/reborn/agency.js";

const ROWS = JSON.parse(readFileSync(new URL("../../js/data/roster.json", import.meta.url), "utf8")).players;
const START = Number(process.argv[2] || 1996);
const HEROES = Number(process.argv[3] ?? 8);
const SEEDS = Number(process.argv[4] || 1);
const ARCH = ["playmaker", "sniper", "rebounder", "all_round", "defender", "slasher", "big", "wing"];
const f = (x, d = 1) => Number(x).toFixed(d);
const mean = (xs) => xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length);

const stripped = (teamId, year) => { const c = gameCoach(teamId, year); return { ...c, id: `unstyled:${c.id}`, archetype: undefined }; };
const ARMS = { OFF: false, COACH: stripped, FULL: true };

async function heroSeason(i, coaches) {
  const spec = { ...newSpec({ origin: "rookie", archetype: ARCH[i % ARCH.length] }), name: `H${i}` };
  let reborn = createRebornFromChoice({ seed: `rc-${i}`, rows: ROWS, choice: { startYear: START, destiny: "custom", spec } });
  const base = { ...buildSeason(reborn, ROWS), league: false };
  for (let g = 0; g < base.games.length; g += 1) reborn = (await playGame(reborn, { ...base, index: g }, ROWS, { coaches })).reborn;
  const log = reborn.player.seasonLog.filter((e) => !e.po);
  const played = log.filter((e) => (e.min || 0) > 0);
  return { mpg: mean(played.map((e) => e.min)), ppg: mean(played.map((e) => e.pts)), gp: played.length, trust: reborn.player.coachTrust, w: log.filter((e) => e.won).length, tgt: mean(log.map((e) => e.tgt || 0)) };
}

const sdOf = (xs) => { const m = mean(xs); return Math.sqrt(mean(xs.map((x) => (x - m) ** 2))); };
if (HEROES > 0) {
  console.log(`A) the hero's season, start ${START}, ${HEROES} custom rookies on different clubs. Means over heroes; sd of the per-hero change in brackets.`);
  const A = { OFF: [], COACH: [], FULL: [] };
  for (let i = 0; i < HEROES; i += 1) for (const [arm, c] of Object.entries(ARMS)) A[arm].push(await heroSeason(i, c));
  const row = (k, d = 1) => Object.keys(ARMS).map((arm) => f(mean(A[arm].map((h) => h[k])), d)).join("  ");
  console.log("                      OFF    COACH   FULL");
  for (const [k, label, d] of [["mpg", "minutes per game", 1], ["tgt", "coach-trust target min", 1], ["ppg", "points per game", 1], ["trust", "coach trust at season end", 0], ["w", "team wins", 1]]) console.log(`${label.padEnd(26)} ${row(k, d)}`);
  const dd = (k, a, b) => f(sdOf(A[a].map((h, i) => h[k] - A[b][i][k])), 1);
  console.log(`sd of per-hero change (noise floor is OFF->COACH): mpg ${dd("mpg", "OFF", "COACH")} then ${dd("mpg", "COACH", "FULL")}; trust ${dd("trust", "OFF", "COACH")} then ${dd("trust", "COACH", "FULL")}`);

}
console.log(`\nB) the league, season ${START + 1}: every CPU game under each arm.`);
const season = START + 1;
const cardsOf = new Map();
const cards = (id) => (cardsOf.has(id) ? cardsOf.get(id) : cardsOf.set(id, rosterCards(ROWS, id, season)).get(id));
const table = (games, seed, coaches) => {
  const rec = new Map(); let pts = 0, n = 0, margin = 0;
  for (const g of games) {
    const r = simLeagueGame({ cards, game: g, seed, year: season, coaches });
    for (const [id, w] of [[g.homeId, r.home > r.away], [g.awayId, r.away > r.home]]) rec.set(id, (rec.get(id) || 0) + (w ? 1 : 0));
    pts += r.home + r.away; n += 2; margin += Math.abs(r.home - r.away);
  }
  return { rec, ppg: pts / n, margin: margin / games.length };
};
const agg = Object.fromEntries(Object.keys(ARMS).map((a) => [a, { sd: [], ppg: [], margin: []  }]));
for (let k = 0; k < SEEDS; k += 1) {
  const seed = `rc-league-${k}`;
  const { games } = leagueSchedule(seed, season);
  const T = Object.fromEntries(Object.entries(ARMS).map(([arm, c]) => [arm, table(games, seed, c)]));
  const ids = [...T.OFF.rec.keys()];
  for (const arm of Object.keys(ARMS)) {
    const wins = ids.map((id) => T[arm].rec.get(id));
    agg[arm].sd.push(sdOf(wins)); agg[arm].ppg.push(T[arm].ppg); agg[arm].margin.push(T[arm].margin);
  }
  console.log(`seed ${k}: sd of wins ${Object.keys(ARMS).map((a) => `${a} ${f(agg[a].sd[k])}`).join(" | ")}`);
}
console.log(`mean over ${SEEDS} seed(s):`);
for (const arm of Object.keys(ARMS)) console.log(`${arm.padEnd(6)} points/team-game ${f(mean(agg[arm].ppg))}, mean margin ${f(mean(agg[arm].margin))}, sd of team wins ${f(mean(agg[arm].sd))}`);
