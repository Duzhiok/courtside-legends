// AS3 measurement (docs/implementation/active-skills-design.md §10): is a REQUESTED defensive move a real lever, and how big is it per use?
// The same game is played twice from the same state. Both arms are identical except that in the TREATMENT arm, on his opponent's possessions where he is on the floor
// (at most one in every SPACING), the hero asks for a move: "press" (steal chance + stealBoost) or "rim" (block chance + blockBoost on a paint shot he is guarding).
// The engine reports `defenseUsed` only when the move was really his to make; the numbers below are per USED request: the extra steals / blocks / fouls the hero
// made in the game, the extra fatigue, and what the opponent scored, treatment minus control.
// READ THIS FIRST: the whole-game difference below is dominated by noise (two games diverge after the first use and a block / steal is a small-probability event),
// so it is printed for completeness and NOT what the numbers are set from. The lever itself is exact by construction (the engine ADDS the boost to the steal / block
// probability); what only a run can tell is how often a request is really his to use (`applied`) and how likely a steal / a paint block is without one (`base`).
// Usage: AD_KIND=press|rim AD_BOOST=0.06 AD_SKILL=thief node scripts/measure/active-defense.mjs [seeds=6] [games=6]
import { readFileSync } from "node:fs";
import { GameSim } from "../../js/engine/sim.js";
import { createRebornState } from "../../js/reborn/identity.js";
import { buildSeason, playGame } from "../../js/reborn/season.js";

const ROWS = JSON.parse(readFileSync(new URL("../../js/data/roster.json", import.meta.url), "utf8")).players;
const SEEDS = Number(process.argv[2]) || 6;
const GAMES = Number(process.argv[3]) || 6;
const KIND = process.env.AD_KIND || "press";
const BOOST = Number(process.env.AD_BOOST) || 0.06;
const SKILL = process.env.AD_SKILL || (KIND === "press" ? "thief" : "rim_protector");
const SPACING = Number(process.env.AD_SPACING) || 6; // their possessions between two requests
const mean = (a) => (a.length ? a.reduce((s, v) => s + v, 0) / a.length : NaN);
const sd = (a) => { const m = mean(a); return Math.sqrt(mean(a.map((v) => (v - m) ** 2))); };
const se = (a) => sd(a) / Math.sqrt(a.length);
const sign = (n, d = 2) => `${n >= 0 ? "+" : ""}${n.toFixed(d)}`;

const origStep = GameSim.prototype.step;
GameSim.prototype.step = function tapped(...args) {
  const ad = this._ad;
  const theirs = this.possession !== this.youSide; // whose possession this step plays, before it runs
  let asked = false;
  if (ad && this._adOn && theirs && ad.since >= SPACING) {
    const mine = this.youSide === "home" ? this.home : this.away;
    if (mine.onCourt.some((p) => p.id === ad.hero)) {
      this.requestedDefense = { playerId: ad.hero, id: KIND, [KIND === "press" ? "stealBoost" : "blockBoost"]: BOOST };
      asked = true;
      ad.asked += 1;
    }
  }
  const oppKey = this.youSide === "home" ? "away" : "home";
  const before = this.score[oppKey];
  const r = origStep.apply(this, args);
  if (ad) {
    if (asked && this.defenseUsed) { ad.used += 1; ad.oppOnUsed += this.score[oppKey] - before; ad.since = 0; }
    else if (theirs) ad.since += 1;
    if (asked) { this.requestedDefense = null; this.defenseUsed = null; }
  }
  return r;
};

async function game(reborn, season, treat) {
  let held = null;
  const hook = async ({ sim, playerId }) => {
    if (!sim._ad) {
      const mine = sim.youSide === "home" ? sim.home : sim.away;
      const hero = mine.roster.find((p) => p.id === playerId);
      hero.skills = [...new Set([...(hero.skills || []), SKILL])];
      sim._ad = { hero: playerId, since: SPACING, used: 0, asked: 0, oppOnUsed: 0 };
      sim._adOn = treat;
      held = sim;
    }
    return "hold";
  };
  const out = await playGame(reborn, season, ROWS, { surge: { onSurge: hook, startLevel: 1e9 } });
  const sim = held;
  if (!out || !sim) return { out, sim: null };
  const mine = sim.youSide === "home" ? sim.home : sim.away;
  const hero = mine.roster.find((p) => p.id === sim._ad.hero);
  const oppKey = sim.youSide === "home" ? "away" : "home";
  return { out, sim, line: { stl: hero.stats.stl || 0, blk: hero.stats.blk || 0, pf: hero.stats.pf || 0, fatigue: hero.fatigue || 0, min: hero.stats.min || 0, opp: sim.score[oppKey], used: sim._ad.used, asked: sim._ad.asked, oppOnUsed: sim._ad.oppOnUsed, pos: hero.pos } };
}

const rows = [];
let asked = 0;
for (let s = 0; s < SEEDS; s++) {
  let reborn = createRebornState(`ad-${s}`, ROWS);
  reborn.player.coachTrust = 85;
  const season = buildSeason(reborn, ROWS, { league: false });
  for (let g = 0; g < GAMES; g++) {
    const ctl = await game(reborn, season, false);
    const trt = await game(reborn, season, true);
    if (!ctl.out) break;
    reborn = ctl.out.reborn;
    season.index += 1;
    asked += trt.line?.asked || 0;
    if (!ctl.line || !trt.line || !trt.line.used) continue;
    const used = trt.line.used;
    rows.push({ used, stl: trt.line.stl - ctl.line.stl, blk: trt.line.blk - ctl.line.blk, pf: trt.line.pf - ctl.line.pf, fatigue: trt.line.fatigue - ctl.line.fatigue, opp: trt.line.opp - ctl.line.opp, oppOnUsed: trt.line.oppOnUsed / used, pos: trt.line.pos });
  }
}
const total = rows.reduce((t, r) => t + r.used, 0);
console.log(`${KIND} +${BOOST} (hero given ${SKILL}); ${SEEDS}x${GAMES} games, ${rows.length} with at least one used request, ${total} used requests (${(total / Math.max(1, rows.length)).toFixed(1)} a game); heroes: ${[...new Set(rows.map((r) => r.pos))].join("/")}`);
const per = (key) => { const v = rows.map((r) => r[key] / r.used); return `${sign(mean(v))} per use (± ${se(v).toFixed(2)}), ${sign(mean(rows.map((r) => r[key])), 1)} a game`; };
console.log(`  APPLIED: ${total} of ${asked} requests were really his to use (${(100 * total / Math.max(1, asked)).toFixed(0)}%)`);
console.log(`  his steals          ${per("stl")}`);
console.log(`  his blocks          ${per("blk")}`);
console.log(`  his fouls           ${per("pf")}`);
console.log(`  his fatigue at end  ${per("fatigue")}`);
console.log(`  the opponent's pts  ${per("opp")}  (whole game, noisy: the games diverge after the first use)`);
console.log(`  opp pts on the used possession itself: ${mean(rows.map((r) => r.oppOnUsed)).toFixed(2)} (a normal possession is about 1.05)`);
process.exit(0);
