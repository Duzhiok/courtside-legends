// B160 C4a measurement: the DNP recovery path.
// Part 1: the tryout itself, run for real heroes whose bench is cold: what kind of players they are, how many minutes they get, which
//         goals they meet, how many pass.
// Part 2: does it solve the problem it is for? The same heroes and seeds play N games twice, once never taking a tryout and once taking
//         one every week it is on offer; compare the roles they end in.
// Usage: node scripts/measure/tryout.mjs [heroes=40] [games=30]
import { readFileSync } from "node:fs";
import { buildPlayerCard, createRebornState } from "../../js/reborn/identity.js";
import { buildSeason, playGame } from "../../js/reborn/season.js";
import { playTryout } from "../../js/reborn/tryout.js";
import { TRYOUT_GOALS, tryoutBlocker, tryoutType } from "../../js/reborn/tryoutRules.js";
import { roleForTrust } from "../../js/reborn/trust.js";

const ROWS = JSON.parse(readFileSync(new URL("../../js/data/roster.json", import.meta.url), "utf8")).players;
const [heroes = "40", games = "30"] = process.argv.slice(2);
const N = Number(heroes);
const pct = (a, b) => (b ? `${((100 * a) / b).toFixed(0)}%` : "n/a");
const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN);
const cold = (reborn, year) => ({ ...reborn, player: { ...reborn.player, seasonLog: [1, 2, 3].map((n) => ({ year, game: n, min: 0 })) } });

// ---- Part 1
const rows = [];
for (let h = 1; h <= N; h++) {
  const reborn = createRebornState(`tryout-measure-${h}`, ROWS);
  const season = buildSeason(reborn, ROWS);
  const out = await playTryout(cold(reborn, season.year), season, ROWS, 1);
  rows.push({ ...out.report, ovr: 0 });
  void buildPlayerCard;
}
const types = ["scorer", "playmaker", "defender", "big"];
console.log(`PART 1: ${N} real heroes, one tryout each (cold bench, trust at its start value)\n`);
console.log(`minutes in the tryout: mean ${mean(rows.map((r) => r.line.min)).toFixed(1)} (min ${Math.min(...rows.map((r) => r.line.min)).toFixed(0)}, max ${Math.max(...rows.map((r) => r.line.min)).toFixed(0)})`);
console.log(`overall pass rate: ${pct(rows.filter((r) => r.passed).length, rows.length)}`);
for (const t of types) {
  const sub = rows.filter((r) => r.type === t);
  if (!sub.length) { console.log(`  ${t.padEnd(10)} 0 heroes`); continue; }
  const goalRates = TRYOUT_GOALS[t].map((goal) => `${goal.id} ${pct(sub.filter((r) => r.goals.find((x) => x.id === goal.id)?.met).length, sub.length)}`).join(", ");
  console.log(`  ${t.padEnd(10)} ${String(sub.length).padStart(2)} heroes (${pct(sub.length, rows.length)}), pass ${pct(sub.filter((r) => r.passed).length, sub.length)} | goals met: ${goalRates} | avg line ${mean(sub.map((r) => r.line.pts)).toFixed(1)} pts ${mean(sub.map((r) => r.line.reb)).toFixed(1)} reb ${mean(sub.map((r) => r.line.ast)).toFixed(1)} ast`);
}
void tryoutType;

// ---- Part 2
async function career(h, withTryouts, withTraining = false) {
  let reborn = createRebornState(`tryout-measure-${h}`, ROWS);
  const season = { ...buildSeason(reborn, ROWS), league: false };
  let taken = 0, passed = 0;
  for (let g = 0; g < Number(games); g++) {
    const week = Math.floor(season.index / 4) + 1;
    // The weekly training focus is what pays +2 trust a week (+4 for a DNP): a player who never chooses one is not the typical player.
    if (withTraining && reborn.player.training?.week !== week) reborn = { ...reborn, player: { ...reborn.player, training: { week, focus: "shooting" } } };
    if (withTryouts && tryoutBlocker(reborn, { year: season.year, week }) === null) {
      const t = await playTryout(reborn, season, ROWS, week);
      reborn = t.reborn;
      taken++;
      if (t.report.passed) passed++;
    }
    // The view passes trainingDone when this week's focus was chosen (rebornView.js); so does the measurement.
    const out = await playGame(reborn, season, ROWS, { trainingDone: reborn.player.training?.week === week });
    if (!out) break;
    reborn = out.reborn;
  }
  return { role: roleForTrust(reborn.player.coachTrust), trust: reborn.player.coachTrust, taken, passed };
}
const arms = { none: [], tryout: [], training: [], both: [] };
for (let h = 1; h <= N; h++) {
  arms.none.push(await career(h, false)); arms.tryout.push(await career(h, true));
  arms.training.push(await career(h, false, true)); arms.both.push(await career(h, true, true));
}
const dist = (arr) => ["dnp", "garbage", "bench", "rotation", "starter"].map((r) => `${r} ${arr.filter((x) => x.role === r).length}`).join(", ");
const stuck = (arr) => arr.filter((x) => x.role === "dnp" || x.role === "garbage").length;
console.log(`\nPART 2: ${N} heroes x ${games} games, the same seeds in four ways\n`);
for (const [name, label] of [["none", "nothing (no training, no tryout)"], ["tryout", "tryout every week it is offered"], ["training", "weekly training"], ["both", "weekly training + tryout"]]) {
  const a = arms[name];
  console.log(`${label.padEnd(36)}: ${dist(a)} | mean trust ${mean(a.map((x) => x.trust)).toFixed(1)} | stuck at DNP/garbage ${stuck(a)} of ${N}${a[0].taken !== undefined && name.includes("tryout") || name === "both" ? ` | tryouts ${mean(a.map((x) => x.taken)).toFixed(1)}/hero, passed ${mean(a.map((x) => x.passed)).toFixed(1)}` : ""}`);
}
