// B183 slice 9 measurement: how often does a player score big in the fourth quarter?
// 80 seeded 2016 games through the coach-golden helper (the same games the golden checksums use).
//   node scripts/measure/highlight-q4.mjs
import { playGolden } from "../../tests/helpers/coachGolden.js";

const rows = [];
let otGames = 0, sumBad = 0;
for (let g = 0; g < 80; g++) {
  const sim = playGolden(g);
  if (sim.quarter > 4) otGames++;
  for (const side of [sim.home, sim.away]) for (const p of side.roster) {
    if (p.qpts.reduce((a, b) => a + b, 0) !== p.stats.pts) sumBad++;
    if (p.stats.min > 0) rows.push({ min: p.stats.min, pts: p.stats.pts, q4: p.qpts[3], ot: p.qpts[4] });
  }
}
console.log("player-games played", rows.length, "otGames", otGames, "sumMismatch", sumBad);
for (const t of [8, 9, 10, 11, 12, 13, 14, 15, 16, 18, 20]) {
  const n = rows.filter((r) => r.q4 >= t).length;
  console.log(`q4>=${t}: ${n} (${(100 * n / rows.length).toFixed(2)}% of played, ${(n / 80).toFixed(2)}/game both teams)`);
}
const q4s = rows.map((r) => r.q4).sort((a, b) => b - a);
console.log("top q4:", q4s.slice(0, 15).join(","));
console.log("mean q4 played:", (rows.reduce((a, r) => a + r.q4, 0) / rows.length).toFixed(2));
const big = rows.filter((r) => r.pts >= 20);
console.log("pts>=20:", big.length, "of those q4>=12:", big.filter((r) => r.q4 >= 12).length);
console.log("ot pts>0:", rows.filter((r) => r.ot > 0).length, "ot>=8:", rows.filter((r) => r.ot >= 8).length);
