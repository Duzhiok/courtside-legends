// AS4 measurement: can a player's request move a rebound? Two candidates, same game, alternating possessions (treated / untreated), so the two groups differ only by the request.
//   crash: OUR possession, the hero's order becomes action "crash" (the lever the engine already has: his offensive-board weight x1.85, the team's ORB +0.032 a crasher).
//   box:   THEIR possession, a new weight on the hero in the DEFENSIVE pick (x BOX_W); nothing in the team's own ORB-or-not toss changes, so this only moves WHO takes it.
// Per treated possession: his rebounds, his team's offensive / defensive rebounds, the points of that possession, his fatigue is not touched here.
// Usage: node scripts/measure/active-rebound.mjs [seeds=8] [games=6]   env RB_KIND=crash|box  RB_W=2.0 (box weight)
import { readFileSync } from "node:fs";
import { GameSim } from "../../js/engine/sim.js";
import { createRebornState } from "../../js/reborn/identity.js";
import { buildSeason, playGame } from "../../js/reborn/season.js";

const ROWS = JSON.parse(readFileSync(new URL("../../js/data/roster.json", import.meta.url), "utf8")).players;
const SEEDS = Number(process.argv[2]) || 8;
const GAMES = Number(process.argv[3]) || 6;
const KIND = process.env.RB_KIND === "box" ? "box" : "crash";
const BOX_W = Number(process.env.RB_W) || 2;

const rows = { treated: [], control: [] };
const orig = GameSim.prototype.step;
let parity = 0;
GameSim.prototype.step = function tapped(...a) {
  const mine = this._hero && (this.youSide === "home" ? this.home : this.away);
  const theirs = this._hero ? (this.youSide === "home" ? this.away : this.home) : null;
  const ours = this._hero && this.possession === this.youSide;
  const wanted = KIND === "crash" ? ours : this._hero && !ours;
  if (!wanted || !mine.onCourt.some((p) => p.id === this._hero)) return orig.apply(this, a);
  const hero = mine.roster.find((p) => p.id === this._hero);
  const treat = parity++ % 2 === 0;
  const snap = () => ({ hr: hero.stats.reb || 0, ho: hero.stats.oreb || 0, mo: sum(mine, "oreb"), md: sum(mine, "dreb"), to: sum(theirs, "oreb"), td: sum(theirs, "dreb"), pts: this.score[this.youSide] + this.score[this.youSide === "home" ? "away" : "home"] });
  const before = snap();
  const savedOrders = hero.orders;
  if (treat && KIND === "crash") hero.orders = { ...(hero.orders || {}), action: "crash" };
  if (treat && KIND === "box") this.requestedRebound = { playerId: this._hero, weight: BOX_W };
  const r = orig.apply(this, a);
  if (treat && KIND === "crash") hero.orders = savedOrders;
  this.requestedRebound = null;
  const after = snap();
  rows[treat ? "treated" : "control"].push({ hero: after.hr - before.hr, heroO: after.ho - before.ho, teamO: after.mo - before.mo, teamD: after.md - before.md, oppO: after.to - before.to, oppD: after.td - before.td });
  return r;
};
function sum(team, key) { return team.roster.reduce((t, p) => t + (p.stats?.[key] || 0), 0); }

for (let s = 0; s < SEEDS; s++) {
  const reborn = createRebornState(`rb-${s}`, ROWS);
  reborn.player.coachTrust = 85;
  const season = buildSeason(reborn, ROWS, { league: false });
  for (let g = 0; g < GAMES; g++) await playGame(reborn, season, ROWS, { surge: { startLevel: 1e9, onSurge: async ({ sim, playerId }) => { sim._hero = playerId; return "hold"; } } });
}
GameSim.prototype.step = orig;

const mean = (xs) => xs.reduce((t, x) => t + x, 0) / Math.max(1, xs.length);
const se = (xs) => { const m = mean(xs); return Math.sqrt(xs.reduce((t, x) => t + (x - m) ** 2, 0) / Math.max(1, xs.length - 1) / Math.max(1, xs.length)); };
console.log(`${KIND}${KIND === "box" ? ` (weight x${BOX_W})` : ""}: ${SEEDS}x${GAMES} games; treated ${rows.treated.length} possessions, control ${rows.control.length}`);
for (const [label, key] of [["his rebounds", "hero"], ["his offensive rebounds", "heroO"], ["our offensive rebounds", "teamO"], ["our defensive rebounds", "teamD"], ["their offensive rebounds", "oppO"]]) {
  const t = rows.treated.map((x) => x[key]);
  const c = rows.control.map((x) => x[key]);
  const d = mean(t) - mean(c);
  const e = Math.sqrt(se(t) ** 2 + se(c) ** 2);
  console.log(`  ${label.padEnd(26)} treated ${mean(t).toFixed(3)}  control ${mean(c).toFixed(3)}  diff ${d >= 0 ? "+" : ""}${d.toFixed(3)} (± ${e.toFixed(3)})${Math.abs(d) > 2 * e ? "  <- real" : ""}`);
}
