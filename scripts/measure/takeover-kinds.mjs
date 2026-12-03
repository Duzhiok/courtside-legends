// AS7 measurement: (A) which kind a real player is, (B) how often the meter of his kind fills in a game he plays normally, (C) what one stretch of his kind does.
// (C) is paired by seed: the same game with the meter full at the start and the stretch taken when the automatic rule says so, against the same game where he always says "not yet".
// The runs diverge after the first possession of the stretch, so this is a rate comparison over many games, not a replay; read the +/- (one standard error of the difference).
// Usage: node scripts/measure/takeover-kinds.mjs [games=40] [sample=a]
import { GameSim } from "../../js/engine/sim.js";
import { hashSeed, seededStream } from "../../js/core/seededRandom.js";
import { realTeam } from "../../tests/helpers/realGame.js";
import { driveGame } from "../../js/reborn/season.js";
import { KINDS, kindScores, strongestKind } from "../../js/reborn/takeoverKind.js";
import { SURGE_FULL } from "../../js/reborn/surge.js";

const GAMES = Number(process.argv[2]) || 40;
const SAMPLE = process.argv[3] || "a";
const TEAMS = [["CHI", 1996], ["SEA", 1996], ["LAL", 2001], ["SAS", 1999], ["HOU", 1995], ["DET", 2004], ["BOS", 1986], ["UTA", 1997], ["PHO", 2005], ["LAL", 1987]];
const FOCUS = { playmaking: "ast", perimeter: "stl", rim: "blk", glass: "reb", scoring: "pts" };

// (A) who is what, by name (so the table reads like a basketball argument), and the share over all real rotation players.
const NAMED = ["Rodman", "Jordan", "Pippen", "Payton", "Kemp", "Stockton", "Malone", "Nash", "Mutombo", "Olajuwon", "Duncan", "Ben Wallace", "Bryant", "Kidd", "Ewing", "Barkley", "Johnson"];
const pool = [];
for (const [abbr, year] of TEAMS) {
  let t;
  try { t = realTeam(abbr, year); } catch { continue; }
  for (const p of t.players) {
    if (!(Number(p.mpg) >= 18 || Number(p.minutesPerGame) >= 18 || true)) continue;
    const kind = strongestKind(p, KINDS); // measure all five, shipped or not
    pool.push({ abbr, year, name: p.name, kind, scores: kindScores(p), score: kindScores(p)[kind] });
  }
}
console.log("(A) the kind of a few real players");
for (const n of NAMED) {
  const hit = pool.find((p) => p.name.includes(n));
  if (hit) console.log(`  ${hit.name.padEnd(22)} ${hit.abbr} ${hit.year}  ${hit.kind.padEnd(11)} ` + KINDS.map((k) => `${k.slice(0, 4)}=${Math.round(hit.scores[k])}`).join(" "));
}
const share = Object.fromEntries(KINDS.map((k) => [k, pool.filter((p) => p.kind === k).length]));
console.log(`  share over ${pool.length} players on ${TEAMS.length} teams:`, KINDS.map((k) => `${k} ${Math.round((100 * share[k]) / pool.length)}%`).join("  "));

const tr = (t) => t.roster.reduce((a, p) => a + (p.stats?.reb || 0), 0);
const to = (t) => t.roster.reduce((a, p) => a + (p.stats?.oreb || 0), 0);
async function play(team, hero, seed, { startLevel, hold }) {
  const home = realTeam(team[0], team[1]);
  const away = realTeam("CHI", 1996);
  const sim = new GameSim({ home, away, youSide: "home", injuries: false, speed: 3, rng: seededStream(hashSeed(seed)), onEvent() {}, onTick() {}, onEnd() {} });
  Object.assign(sim, { autoOffense: true, autoDefense: true, autoRotation: true });
  const id = sim.home.roster.find((p) => p.name === hero.name)?.id;
  if (!id) return null;
  const kind = hero.kind;
  const out = await driveGame(sim, id, { surge: { kind, startLevel, onSurge: hold ? async () => "hold" : null } });
  const me = sim.home.roster.find((p) => p.id === id);
  return { used: out.surge.uses.length, filled: out.surge.charged >= SURGE_FULL || out.surge.uses.length > 0, stat: Number(me.stats?.[FOCUS[kind]]) || 0, min: Number(me.stats?.min) || 0, diff: sim.score.home - sim.score.away, pts: Number(me.stats?.pts) || 0, tov: Number(me.stats?.tov) || 0, oppPts: sim.score.away, boards: tr(sim.home) - tr(sim.away), orb: to(sim.home), oppOrb: to(sim.away) };
}
const mean = (a) => a.reduce((t, v) => t + v, 0) / (a.length || 1);
const se = (a, b) => Math.sqrt((variance(a) / a.length) + (variance(b) / b.length));
const variance = (a) => { const m = mean(a); return a.reduce((t, v) => t + (v - m) ** 2, 0) / Math.max(1, a.length - 1); };

console.log(`\n(B) natural fill and (C) one stretch, ${GAMES} games per kind (the best specialist of each kind on the ten teams)`);
for (const kind of KINDS) {
  if (process.env.TK_KINDS && !process.env.TK_KINDS.split(",").includes(kind)) continue; // TK_KINDS=playmaking: re-measure one kind
  const hero = pool.filter((p) => p.kind === kind && p.abbr !== "CHI").sort((a, b) => b.score - a.score)[0] || pool.filter((p) => p.kind === kind).sort((a, b) => b.score - a.score)[0];
  if (!hero) { console.log(`${kind}: nobody on these teams`); continue; }
  const team = [hero.abbr, hero.year];
  const natural = [], on = [], off = [];
  for (let g = 0; g < GAMES; g++) {
    const seed = `tk-${SAMPLE}-${kind}-${g}`;
    const n = await play(team, hero, seed, { startLevel: 0, hold: false });
    const a = await play(team, hero, seed, { startLevel: SURGE_FULL, hold: false });
    const b = await play(team, hero, seed, { startLevel: SURGE_FULL, hold: true });
    if (n) natural.push(n);
    if (a) on.push(a);
    if (b) off.push(b);
  }
  const fill = mean(natural.map((r) => (r.used > 0 ? 1 : 0)));
  const stat = FOCUS[kind];
  const d = (k) => mean(on.map((r) => r[k])) - mean(off.map((r) => r[k]));
  console.log(`${kind.padEnd(11)} ${hero.name} (${hero.abbr} ${hero.year}) natural: used in ${Math.round(100 * fill)}% of games; stretch taken in ${Math.round((100 * on.filter((r) => r.used).length) / on.length)}% of the full-start games`);
  console.log(`   ${stat}/game ${mean(on.map((r) => r.stat)).toFixed(2)} vs ${mean(off.map((r) => r.stat)).toFixed(2)}  diff ${d("stat") >= 0 ? "+" : ""}${d("stat").toFixed(2)} (±${se(on.map((r) => r.stat), off.map((r) => r.stat)).toFixed(2)})`
    + `   OPP pts ${d("oppPts") >= 0 ? "+" : ""}${d("oppPts").toFixed(2)} (±${se(on.map((r) => r.oppPts), off.map((r) => r.oppPts)).toFixed(2)})   team boards ${d("boards") >= 0 ? "+" : ""}${d("boards").toFixed(2)} (±${se(on.map((r) => r.boards), off.map((r) => r.boards)).toFixed(2)})   own orb ${d("orb") >= 0 ? "+" : ""}${d("orb").toFixed(2)} their orb ${d("oppOrb") >= 0 ? "+" : ""}${d("oppOrb").toFixed(2)}`
    + `   pts ${d("pts") >= 0 ? "+" : ""}${d("pts").toFixed(2)}   tov ${d("tov") >= 0 ? "+" : ""}${d("tov").toFixed(2)}   final margin ${d("diff") >= 0 ? "+" : ""}${d("diff").toFixed(2)} (±${se(on.map((r) => r.diff), off.map((r) => r.diff)).toFixed(2)})`);
}
