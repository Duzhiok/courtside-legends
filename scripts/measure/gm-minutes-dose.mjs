// B401 follow-up P0: does the engine's real rotation follow targetMinutes? A dose-response on real seeded seasons (the engine plays; nothing is invented).
// Every club has one young development-minded top-8 man (the "steered" man). The clubs take turns at one target each (null = untouched), so the same
// season holds every dose. For each dose: his real mpg, the team's other top-8 men's mpg (who gives the minutes up / takes them), the club's win rate.
// Rank groups are split because a starter and a bench man read the same target differently (a starter is sat by pace, a bench man is brought on by budget).
// Read-only. Usage: node scripts/measure/gm-minutes-dose.mjs <year> [seeds=3] [games=82]
import { startSeason } from "./lib/simulateSeason.mjs";

const { rankedRoster } = await import("../../js/career/lockerRoom.js");

const YEAR = Number(process.argv[2] || 1996);
const SEEDS = Number(process.argv[3] || 3);
const GAMES = Number(process.argv[4] || 82);
const DOSES = [null, 8, 12, 16, 20, 24, 28, 32, 36];
const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN);
const f1 = (x) => (Number.isFinite(x) ? x.toFixed(1) : "n/a");
const mpgOf = (st, id, p) => { const s = st.playerSeason?.[`${id}:${p.id}`]?.stats; return s?.gp ? s.min / s.gp : 0; };

const rows = []; // { dose, group, mpg, base, others, win }
for (let seed = 1; seed <= SEEDS; seed += 1) {
  const run = startSeason({ year: YEAR, seed, targets: DOSES });
  run.playTo(GAMES);
  const { st, steered } = run;
  for (const [key, dose] of Object.entries(steered)) {
    const [id, pid] = key.split(":");
    const ranked = rankedRoster(st.teams[id].players);
    const rank = ranked.findIndex((p) => String(p.id) === pid);
    const man = ranked[rank];
    const rec = st.standings[id];
    const others = ranked.slice(0, 8).filter((p) => p !== man);
    rows.push({ dose, group: rank < 5 ? "top5" : "6-8", mpg: mpgOf(st, id, man), others: mean(others.map((p) => mpgOf(st, id, p))), win: rec.w / Math.max(1, rec.w + rec.l) });
  }
}
console.log(`# B401 minutes dose-response, ${YEAR}, ${SEEDS} seeds, ${GAMES} games. dose = the targetMinutes handed to one young development-minded top-8 man per club (null = untouched)`);
for (const group of ["top5", "6-8"]) {
  const base = rows.filter((r) => r.group === group && r.dose === null);
  console.log(`\n## rank ${group}: untouched n=${base.length}, his mpg ${f1(mean(base.map((r) => r.mpg)))}, the other top-8 men average ${f1(mean(base.map((r) => r.others)))}, club win rate ${f1(100 * mean(base.map((r) => r.win)))}%`);
  for (const dose of DOSES.filter((d) => d !== null)) {
    const r = rows.filter((x) => x.group === group && x.dose === dose);
    if (!r.length) continue;
    console.log(`dose ${String(dose).padStart(2)}: n=${String(r.length).padStart(2)}  his real mpg ${f1(mean(r.map((x) => x.mpg)))} (real - dose ${f1(mean(r.map((x) => x.mpg - dose)))})  others ${f1(mean(r.map((x) => x.others)))} (${f1(mean(r.map((x) => x.others)) - mean(base.map((x) => x.others)))})  win ${f1(100 * mean(r.map((x) => x.win)))}%`);
  }
}
