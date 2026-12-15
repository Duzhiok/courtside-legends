// B183 slice 10 measurement: how often does a player fire his signature skill(s) in a game?
// 80 seeded 2016 games through the coach-golden helper (the same games the golden checksums use,
// and the same set scripts/measure/highlight-q4.mjs measured for slice 9).
//   node scripts/measure/highlight-signature.mjs
import { playGolden } from "../../tests/helpers/coachGolden.js";

const rows = [];
for (let g = 0; g < 80; g++) {
  const sim = playGolden(g);
  for (const side of [sim.home, sim.away]) for (const p of side.roster) {
    if (p.stats.min > 0) rows.push({ min: p.stats.min, pts: p.stats.pts, sig: p.sigMoments, q4: p.qpts[3] });
  }
}
console.log("player-games played", rows.length);
const dist = {};
for (const r of rows) dist[r.sig] = (dist[r.sig] || 0) + 1;
console.log("distribution sigMoments:", Object.entries(dist).map(([k, v]) => `${k}:${v} (${(100 * v / rows.length).toFixed(2)}%)`).join(" "));
for (const t of [1, 2, 3, 4, 5]) {
  const n = rows.filter((r) => r.sig >= t).length;
  console.log(`sig>=${t}: ${n} (${(100 * n / rows.length).toFixed(2)}% of played, ${(n / 80).toFixed(2)}/game both teams)`);
}
console.log("mean sig played:", (rows.reduce((a, r) => a + r.sig, 0) / rows.length).toFixed(3));
console.log("max sig:", Math.max(...rows.map((r) => r.sig)));
// overlap with the slice-9 story, for the precedence call when both are present
const both = rows.filter((r) => r.sig >= 2 && r.q4 >= 10).length;
const both3 = rows.filter((r) => r.sig >= 3 && r.q4 >= 10).length;
console.log("sig>=2 and q4>=10:", both, " sig>=3 and q4>=10:", both3);
