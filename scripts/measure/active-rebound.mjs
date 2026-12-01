// AS4 measurement, TEAM level: does a request move WHICH TEAM gets the board? (23188304 measured only who-within-a-team; the lever now sits before the team toss in resolveRebound.)
// Same game, alternating possessions (treated / untreated), so the groups differ only by the request:
//   box:   THEIR possession, his side's chance to secure it goes up: their offensive-rebound chance - RB_D.
//   crash: OUR possession, our offensive-rebound chance + RB_D, and he is RB_W times likelier to be the one who gets it.
// Per possession: the boards that were taken and who got them. The number that matters is P(his side secures it | a board was taken), and, for a box-out, how many of the
// boards his side secured were taken by a teammate (the credit he must still get).
// Usage: node scripts/measure/active-rebound.mjs [seeds=8] [games=6]   env RB_KIND=crash|box  RB_D=0.05  RB_W=1.5
import { readFileSync } from "node:fs";
import { GameSim } from "../../js/engine/sim.js";
import { createRebornState } from "../../js/reborn/identity.js";
import { buildSeason, playGame } from "../../js/reborn/season.js";

const ROWS = JSON.parse(readFileSync(new URL("../../js/data/roster.json", import.meta.url), "utf8")).players;
const SEEDS = Number(process.argv[2]) || 8;
const GAMES = Number(process.argv[3]) || 6;
const KIND = process.env.RB_KIND === "box" ? "box" : "crash";
const D = Number(process.env.RB_D) || 0.05;
const W = Number(process.env.RB_W) || 1;

const rows = { treated: [], control: [] };
const orig = GameSim.prototype.step;
let parity = 0;
const sum = (team, key) => team.roster.reduce((t, p) => t + (p.stats?.[key] || 0), 0);
GameSim.prototype.step = function tapped(...a) {
  const mine = this._hero && (this.youSide === "home" ? this.home : this.away);
  const theirs = this._hero ? (this.youSide === "home" ? this.away : this.home) : null;
  const ours = this._hero && this.possession === this.youSide;
  const wanted = KIND === "crash" ? ours : this._hero && !ours;
  if (!wanted || !mine.onCourt.some((p) => p.id === this._hero)) return orig.apply(this, a);
  const hero = mine.roster.find((p) => p.id === this._hero);
  const treat = parity++ % 2 === 0;
  const snap = () => ({ hr: hero.stats.reb || 0, mo: sum(mine, "oreb"), md: sum(mine, "dreb"), to: sum(theirs, "oreb"), td: sum(theirs, "dreb") });
  const before = snap();
  if (treat) this.requestedBoard = { playerId: this._hero, kind: KIND, teamDelta: KIND === "box" ? -D : D, weight: W };
  this.boardUsed = null;
  const r = orig.apply(this, a);
  const used = !!this.boardUsed;
  this.requestedBoard = null;
  this.boardUsed = null;
  const after = snap();
  rows[treat ? "treated" : "control"].push({ hero: after.hr - before.hr, mo: after.mo - before.mo, md: after.md - before.md, to: after.to - before.to, td: after.td - before.td, used });
  return r;
};

for (let s = 0; s < SEEDS; s++) {
  const reborn = createRebornState(`rb-${s}`, ROWS);
  reborn.player.coachTrust = 85;
  const season = buildSeason(reborn, ROWS, { league: false });
  for (let g = 0; g < GAMES; g++) await playGame(reborn, season, ROWS, { surge: { startLevel: 1e9, onSurge: async ({ sim, playerId }) => { sim._hero = playerId; return "hold"; } } });
}
GameSim.prototype.step = orig;

const mean = (xs) => xs.reduce((t, x) => t + x, 0) / Math.max(1, xs.length);
const se = (xs) => { const m = mean(xs); return Math.sqrt(xs.reduce((t, x) => t + (x - m) ** 2, 0) / Math.max(1, xs.length - 1) / Math.max(1, xs.length)); };
// His side's boards over all boards, per group: a ratio of sums, with the delta-method standard error.
function share(group) {
  const mineOf = (x) => (KIND === "box" ? x.md : x.mo);
  const allOf = (x) => (KIND === "box" ? x.md + x.to : x.mo + x.td);
  const a = group.reduce((t, x) => t + mineOf(x), 0);
  const n = group.reduce((t, x) => t + allOf(x), 0);
  const p = a / Math.max(1, n);
  const per = group.map((x) => mineOf(x) - p * allOf(x));
  return { p, n, se: Math.sqrt(per.reduce((t, x) => t + x * x, 0)) / Math.max(1, n) };
}
const t = share(rows.treated);
const c = share(rows.control);
const d = t.p - c.p;
const e = Math.sqrt(t.se ** 2 + c.se ** 2);
const usedN = rows.treated.filter((x) => x.used).length;
console.log(`${KIND} (delta ${KIND === "box" ? -D : D}${KIND === "crash" ? `, his weight x${W}` : ""}): ${SEEDS}x${GAMES} games; treated ${rows.treated.length} possessions (${usedN} where a board was taken and the request reached him), control ${rows.control.length}`);
console.log(`  P(his side secures the board | a board was taken)  treated ${(100 * t.p).toFixed(1)}% (${t.n} boards)  control ${(100 * c.p).toFixed(1)}% (${c.n})  diff ${d >= 0 ? "+" : ""}${(100 * d).toFixed(1)} pts (± ${(100 * e).toFixed(1)})${Math.abs(d) > 2 * e ? "  <- real" : ""}`);
const hs = (g) => mean(g.map((x) => x.hero));
const hd = hs(rows.treated) - hs(rows.control);
const he = Math.sqrt(se(rows.treated.map((x) => x.hero)) ** 2 + se(rows.control.map((x) => x.hero)) ** 2);
console.log(`  his own rebounds per possession                    treated ${hs(rows.treated).toFixed(3)}  control ${hs(rows.control).toFixed(3)}  diff ${hd >= 0 ? "+" : ""}${hd.toFixed(3)} (± ${he.toFixed(3)})`);
if (KIND === "box") {
  const secured = rows.treated.reduce((t2, x) => t2 + x.md, 0);
  const byHim = rows.treated.reduce((t2, x) => t2 + Math.min(x.hero, x.md), 0);
  console.log(`  of the ${secured} boards his side secured in treated possessions, he took ${byHim} himself: the rest went to teammates and are his doing too`);
}
