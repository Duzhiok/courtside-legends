// Contract negotiation S0: what is there to negotiate about, and what is a
// negotiated starting role worth (contract-negotiation-design.md §6).
// The design's open tuning knob for Q3 is the eligibility thresholds (team p
// + season evidence, one tier = one step). This script measures, before any
// implementation, the three numbers those thresholds need:
//
//   (a) the end-of-season contract outcome split (contractDecision: resign /
//       minimum / cut) — how often there is anything to negotiate about;
//   (b) the trust trajectory — games from camp (25) to first reaching
//       rotation (50) and starter (75) in real play — what a negotiated
//       starting role is worth, in games;
//   (c) carriedTrust for the end-of-season trust values — what a mover
//       actually arrives with on a new team, and the role that maps to.
//
// It plays full real seasons (playGame, real GameSim — the milestones-s0.mjs
// harness) and reads the real `contractDecision` / `carriedTrust` /
// `roleForTrust`. Nothing is re-implemented: the outcome is the real
// decision, the climb is the real trust after each game, the arrival is the
// real carry function.
//
// Heroes: N fresh random-destiny Reborn states (the true hero path —
// createRebornState), one full 82-game season each at trust 25 (camp/fringe)
// and trust 80 (starter).
//
// Usage: node scripts/measure/contract-negotiation-s0.mjs [seeds...]
// Deterministic: same args print the same totals (checksum at the end).
import { readFileSync } from "node:fs";
import { buildSeason, playGame, REBORN_GAMES_PER_WEEK } from "../../js/reborn/season.js";
import { createRebornState } from "../../js/reborn/identity.js";
import { chooseFocus } from "../../js/reborn/training.js";
import { contractDecision } from "../../js/reborn/contract.js";
import { carriedTrust } from "../../js/reborn/teamchange.js";
import { roleForTrust } from "../../js/reborn/trust.js";

const ROWS = JSON.parse(readFileSync(new URL("../../js/data/roster.json", import.meta.url), "utf8")).players;
const seeds = process.argv.slice(2).length ? process.argv.slice(2) : ["cn-s1", "cn-s2", "cn-s3"];
const TRUSTS = [25, 80];
const avg = (xs) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : 0);
const f1 = (v) => (Math.round(v * 10) / 10).toFixed(1);
const meanGame = (xs) => { const f = xs.filter(Number.isFinite); return f.length ? f1(avg(f)) : "—"; };

let checksum = 0;
for (const startTrust of TRUSTS) {
  const perSeed = [];
  for (const seed of seeds) {
    let reborn = createRebornState(seed, ROWS);
    reborn.player.coachTrust = startTrust;
    const season = buildSeason(reborn, ROWS);
    // Trust after each game, in order — the climb is read off this, not assumed.
    const trajectory = [startTrust];
    for (let g = 0; g < season.games.length; g++) {
      const week = Math.floor(season.index / REBORN_GAMES_PER_WEEK) + 1;
      if (reborn.player.training?.week !== week) reborn = chooseFocus(reborn, "shooting", week);
      const out = await playGame(reborn, season, ROWS, {});
      if (!out) break;
      reborn = out.reborn;
      trajectory.push(reborn.player.coachTrust);
    }
    const firstAt = (floor) => { const i = trajectory.findIndex((t) => t >= floor); return i < 0 ? null : i; }; // games played to first reach it (0 = already there)
    const endTrust = reborn.player.coachTrust;
    const decision = contractDecision(reborn, reborn.player.seasonYear);
    const carried = carriedTrust(endTrust);
    checksum = (checksum + endTrust * 31 + (firstAt(50) ?? 0) * 7 + (firstAt(75) ?? 0) * 3 + carried) % 1000000007;
    const a = {
      seed, gp: trajectory.length - 1, endTrust, outcome: decision.type,
      first50: firstAt(50), first75: firstAt(75), carried, carriedRole: roleForTrust(carried),
    };
    perSeed.push(a);
    console.log(`${seed} start=${startTrust}: gp=${a.gp} endTrust=${a.endTrust} outcome=${a.outcome} | first rotation(50) at game #${a.first50 ?? "-"} | first starter(75) at game #${a.first75 ?? "-"} | carriedTrust=${a.carried} (${a.carriedRole})`);
  }
  const outcomes = perSeed.map((a) => a.outcome);
  const count = (t) => outcomes.filter((o) => o === t).length;
  console.log(`---- start=${startTrust} (${perSeed.length} seasons): end trust mean ${f1(avg(perSeed.map((a) => a.endTrust)))} (min ${Math.min(...perSeed.map((a) => a.endTrust))}, max ${Math.max(...perSeed.map((a) => a.endTrust))})`);
  console.log(`  contract outcomes: resign ${count("resign")}/${perSeed.length}, minimum ${count("minimum")}/${perSeed.length}, cut ${count("cut")}/${perSeed.length}`);
  console.log(`  climb from ${startTrust} (mean game # over seasons that reached it): rotation(50) ${meanGame(perSeed.map((a) => a.first50 ?? NaN))} (reached ${perSeed.filter((a) => a.first50 != null).length}/${perSeed.length}), starter(75) ${meanGame(perSeed.map((a) => a.first75 ?? NaN))} (reached ${perSeed.filter((a) => a.first75 != null).length}/${perSeed.length})`);
  console.log(`  what a mover arrives with: carriedTrust mean ${f1(avg(perSeed.map((a) => a.carried)))} (min ${Math.min(...perSeed.map((a) => a.carried))}, max ${Math.max(...perSeed.map((a) => a.carried))}) — roles: ${perSeed.map((a) => a.carriedRole).join(", ")}`);
}
console.log(`checksum ${checksum} (same args => same checksum)`);
