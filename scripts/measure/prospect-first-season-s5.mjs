// B236: the first-season EXPERIENCE of a generated hero and of a custom hero, through the real Reborn pipeline (createRebornState / createRebornFromChoice ->
// buildSeason -> playGame, the real GameSim, the real coach, trust and rotation): minutes, DNP share, points, trust. The OVR percentile of the custom budgets is not
// the question (custom-vs-candidate-s4.mjs); whether a player gets onto the floor in his first games is.
//
// Usage: node scripts/measure/prospect-first-season-s5.mjs generated <generator 1|2> [seeds=8] [games=8]     the best and the median of the 20 listed, per seed
//        node scripts/measure/prospect-first-season-s5.mjs custom <undrafted|rookie|topProspect|generational> [seeds=2] [games=8]   four archetypes per seed
// Descriptive, not a fit: a handful of seeds and eight games per hero, so read the pattern, not the second digit. (1996 start, defaults of the creation screen.)
import { readFileSync } from "node:fs";
import { overall } from "../../js/data/players.js";
import { generatedProspects, createRebornState, identityForGenerated, seasonForStartYear } from "../../js/reborn/identity.js";
import { campTeamFor, createRebornFromChoice } from "../../js/ui/reborn/creation.js";
import { newSpec } from "../../js/ui/reborn/customBuilder.js";
import { buildSeason, playGame } from "../../js/reborn/season.js";

const ROWS = JSON.parse(readFileSync(new URL("../../js/data/roster.json", import.meta.url), "utf8")).players;
const [mode, which, seedsArg, gamesArg] = process.argv.slice(2);
const START = 1996;
const GAMES = Number(gamesArg || 8);
const mean = (a) => a.reduce((s, x) => s + x, 0) / (a.length || 1);

async function firstGames(reborn) {
  const trust0 = reborn.player.coachTrust;
  const role0 = reborn.player.rotationRole;
  const schedule = buildSeason(reborn, ROWS);
  const mins = [];
  const pts = [];
  for (let g = 0; g < GAMES; g++) {
    const out = await playGame(reborn, schedule, ROWS, {});
    reborn = out.reborn;
    mins.push(out.report.line.min);
    pts.push(out.report.line.pts);
  }
  return { mins, pts, trust0, role0, trust: reborn.player.coachTrust, role: reborn.player.rotationRole };
}

function summary(label, runs) {
  const all = runs.flatMap((r) => r.mins);
  const share = (pred) => `${Math.round((100 * all.filter(pred).length) / all.length)}%`;
  return `${label} n=${runs.length} | min/game ${mean(all).toFixed(1)} | DNP (<=1 min) ${share((m) => m <= 1)} | >=15 min ${share((m) => m >= 15)}`
    + ` | pts/game ${mean(runs.flatMap((r) => r.pts)).toFixed(1)} | trust ${mean(runs.map((r) => r.trust0)).toFixed(0)} -> ${mean(runs.map((r) => r.trust)).toFixed(0)} after ${GAMES} games`;
}

const season = seasonForStartYear(START);
if (mode === "generated") {
  const generator = Number(which);
  const SEEDS = Number(seedsArg || 8);
  const picks = { best: [], median: [] };
  for (let n = 0; n < SEEDS; n++) {
    const seed = `fg-${n}`;
    const list = generatedProspects(seed, ROWS, START, { generator }).map((w) => ({ w, ovr: overall(w.player) })).sort((a, b) => b.ovr - a.ovr);
    for (const [label, pick] of [["best", list[0]], ["median", list[Math.floor(list.length / 2)]]]) {
      const team = campTeamFor(seed, pick.w.player.bref, season);
      const reborn = createRebornState(seed, ROWS, { startYear: START, identity: identityForGenerated(pick.w.player, team, season, { potential: pick.w.potential }) });
      picks[label].push({ ...(await firstGames(reborn)), ovr: pick.ovr });
    }
  }
  console.log(`generator v${generator}: the ${SEEDS} classes of 20 (seeds fg-0..), the first ${GAMES} games of the best listed and of the median listed`);
  for (const label of ["best", "median"]) console.log(`  ${summary(label.padEnd(6), picks[label])} | OVR ${mean(picks[label].map((r) => r.ovr)).toFixed(0)}`);
} else if (mode === "custom") {
  const SEEDS = Number(seedsArg || 2);
  const ARCHETYPES = ["allround", "sniper", "defender", "rebounder"];
  const runs = [];
  for (let n = 0; n < SEEDS; n++) {
    for (const archetype of ARCHETYPES) {
      const spec = { ...newSpec({ archetype, origin: which }), name: `Hero${n}${archetype}`, age: 19 };
      const reborn = createRebornFromChoice({ seed: `fgc-${n}`, rows: ROWS, choice: { startYear: START, destiny: "custom", spec } });
      runs.push({ ...(await firstGames(reborn)), archetype });
    }
  }
  console.log(`custom ${which}: ${SEEDS} seeds x ${ARCHETYPES.length} archetypes, the first ${GAMES} games (opening role ${[...new Set(runs.map((r) => r.role0))].join("/")})`);
  console.log(`  ${summary("all".padEnd(6), runs)}`);
  console.log(`  min/game by archetype: ${ARCHETYPES.map((a) => `${a} ${mean(runs.filter((r) => r.archetype === a).flatMap((r) => r.mins)).toFixed(0)}`).join(", ")}`);
} else {
  console.error("usage: prospect-first-season-s5.mjs generated <1|2> [seeds] [games]  |  custom <origin> [seeds] [games]");
  process.exit(2);
}
