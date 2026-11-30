// Star Surge calibration on the real engine (docs/implementation/GAMEPLAY-EXPLORATION-PLAN.md step 1). Nothing here is a guess about "feel"; it measures two things:
//  A. PACE: how much a hero's own line charges the meter per game, by role (starter / rotation / bench), and how often a game fills it.
//  B. VALUE: a PAIRED window. The same game is played twice from the same state; both arms are identical until the first time the meter is full in the 3rd
//     quarter or later (asking consumes no dice), then one arm takes the game over and the other says "not yet". The next 10 possessions (both sides) are compared:
//     his points and shots, his team's points, the opponent's points, and how tired he is at the end.
// Usage: node scripts/measure/surge.mjs [seeds=8] [games=8] [boost] [fatigue] [possessions]   (the last three override the rule's constants for a sweep)
import { readFileSync } from "node:fs";
import { GameSim } from "../../js/engine/sim.js";
import { createRebornState } from "../../js/reborn/identity.js";
import { buildSeason, playGame } from "../../js/reborn/season.js";
import * as surge from "../../js/reborn/surge.js";

const ROWS = JSON.parse(readFileSync(new URL("../../js/data/roster.json", import.meta.url), "utf8")).players;
const SEEDS = Number(process.argv[2]) || 8;
const GAMES = Number(process.argv[3]) || 8;
const TUNING = process.env.SURGE_TUNING ? JSON.parse(process.env.SURGE_TUNING) : undefined; // e.g. SURGE_TUNING='{"makeBoost":0,"full":15}'
const ONLY = process.env.SURGE_ONLY || "AB";
const WINDOW = 10; // steps = possessions of either side
const mean = (a) => (a.length ? a.reduce((s, v) => s + v, 0) / a.length : NaN);
const sd = (a) => { const m = mean(a); return Math.sqrt(mean(a.map((v) => (v - m) ** 2))); };
const pct = (a, q) => { const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(q * s.length))]; };
const f1 = (n) => (Number.isFinite(n) ? n.toFixed(1) : "-");

// ---- a tap on every step once the hook has seen the game (per sim, so a normal game pays nothing) ----
const origStep = GameSim.prototype.step;
const snap = (sim) => {
  const mine = sim.youSide === "home" ? sim.home : sim.away;
  const hero = mine.roster.find((p) => p.id === sim._tap);
  const opp = sim.youSide === "home" ? "away" : "home";
  return { pts: hero?.stats?.pts || 0, fga: hero?.stats?.fga || 0, tov: hero?.stats?.tov || 0, fatigue: hero?.fatigue || 0, team: sim.score[sim.youSide], opp: sim.score[opp], on: !!mine.onCourt.some((p) => p.id === sim._tap) };
};
GameSim.prototype.step = function tapped(...args) {
  const r = origStep.apply(this, args);
  if (this._tap) this._log.push(snap(this));
  return r;
};

async function role(trust, label) {
  const charged = [];
  const lines = { min: [], pts: [], fga: [] };
  let full = 0;
  let n = 0;
  for (let s = 0; s < SEEDS; s++) {
    let reborn = createRebornState(`sg-${label}-${s}`, ROWS);
    reborn.player.coachTrust = trust;
    const season = buildSeason(reborn, ROWS, { league: false });
    for (let g = 0; g < GAMES; g++) {
      const out = await playGame(reborn, season, ROWS, { surge: { onSurge: async () => "hold", tuning: TUNING } });
      if (!out) break;
      reborn = out.reborn;
      season.index += 1;
      if ((out.report.line?.min || 0) < 3) continue; // did not play: nothing to charge
      n += 1;
      charged.push(out.report.surge.charged);
      for (const k of Object.keys(lines)) lines[k].push(out.report.line[k] || 0);
      if (out.report.surge.level >= out.report.surge.full) full += 1; // the threshold this game was played with, not the default
    }
  }
  console.log(`A  ${label.padEnd(9)} games ${String(n).padStart(3)}  charge/game median ${f1(pct(charged, 0.5))}  p25 ${f1(pct(charged, 0.25))}  p75 ${f1(pct(charged, 0.75))}  max ${f1(Math.max(...charged))}  | full at least once: ${Math.round((100 * full) / n)}% | his line: ${f1(pct(lines.min, 0.5))} min, ${f1(pct(lines.pts, 0.5))} pts, ${f1(pct(lines.fga, 0.5))} fga`);
}

async function value() {
  const rows = [];
  let paired = 0;
  let total = 0;
  for (let s = 0; s < SEEDS; s++) {
    let reborn = createRebornState(`sg-val-${s}`, ROWS);
    reborn.player.coachTrust = 85;
    const season = buildSeason(reborn, ROWS, { league: false });
    for (let g = 0; g < GAMES; g++) {
      const arm = async (takeOver) => {
        let held = null;
        const hook = async ({ sim, playerId }) => {
          if (sim.quarter < 3) return "hold";
          if (!sim._tap) { sim._tap = playerId; sim._log = [snap({ ...sim, _tap: playerId, youSide: sim.youSide, home: sim.home, away: sim.away, score: sim.score })]; held = sim; }
          return takeOver ? "surge" : "hold";
        };
        const out = await playGame(reborn, season, ROWS, { surge: { onSurge: hook, startLevel: 1e9, tuning: TUNING } });
        return { out, sim: held };
      };
      const base = await arm(false);
      const hot = await arm(true);
      total += 1;
      if (!base.out) break;
      reborn = base.out.reborn;
      season.index += 1;
      const a = base.sim?._log;
      const b = hot.sim?._log;
      if (!a || !b || a.length <= WINDOW || b.length <= WINDOW) continue;
      paired += 1;
      const w = (log) => ({ pts: log[WINDOW].pts - log[0].pts, fga: log[WINDOW].fga - log[0].fga, tov: log[WINDOW].tov - log[0].tov, team: log[WINDOW].team - log[0].team, opp: log[WINDOW].opp - log[0].opp, fatigue: log[WINDOW].fatigue });
      const x = w(a);
      const y = w(b);
      rows.push({ pts: y.pts - x.pts, fga: y.fga - x.fga, tov: y.tov - x.tov, team: y.team - x.team, opp: y.opp - x.opp, fatigue: y.fatigue - x.fatigue, base: x });
    }
  }
  const line = (label, key) => { const v = rows.map((r) => r[key]); console.log(`B  ${label.padEnd(26)} ${(mean(v) >= 0 ? "+" : "") + mean(v).toFixed(2)}  (± ${(sd(v) / Math.sqrt(v.length)).toFixed(2)} se, ${v.length} pairs)`); };
  console.log(`B  pairs measured ${paired} of ${total} games (the rest: the meter never filled in Q3+, or he was on the bench)`);
  console.log(`B  baseline window: he scores ${f1(mean(rows.map((r) => r.base.pts)))} on ${f1(mean(rows.map((r) => r.base.fga)))} shots, team ${f1(mean(rows.map((r) => r.base.team)))}, opp ${f1(mean(rows.map((r) => r.base.opp)))}, his fatigue ${f1(mean(rows.map((r) => r.base.fatigue)))}`);
  line("his points (surge - hold)", "pts");
  line("his shots", "fga");
  line("his turnovers", "tov");
  line("HIS TEAM's points", "team");
  line("the opponent's points", "opp");
  line("his fatigue at the end", "fatigue");
}

console.log(`constants: ${JSON.stringify({ full: surge.SURGE_FULL, makeBoost: surge.SURGE_MAKE_BOOST, fatigue: surge.SURGE_FATIGUE, possessions: surge.SURGE_POSSESSIONS, ...TUNING })}; ${SEEDS} seeds x ${GAMES} games`);
if (ONLY.includes("A")) {
  await role(85, "starter");
  await role(55, "rotation");
  await role(35, "bench");
}
if (ONLY.includes("B")) await value();
