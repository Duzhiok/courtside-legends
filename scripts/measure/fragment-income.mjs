// B219 B: where do career fragments come from, and does the income depend on the build? Reads season-growth.mjs rows (SG_MODE=auto, nothing pinned):
//   for b in none scorer playmaker defender rebounder mixed; do SG_BUILD=$b SG_MODE=auto SG_OUT=/tmp/sgF node scripts/measure/season-growth.mjs 8 5 & done; wait
// Per build: fragments per played game, split by reason (standout = Game Score >= what his role is expected to make + the margin; rivalry-win; duel-win), the gap
// (his Game Score minus the role's expectation), and the standout bar that would give THIS build the same standout rate as everybody pooled (what a fair bar is).
// FI_GROUP=kind (default: the Build the GAME classifies him as, tacticalStatus.buildOf, which is what a production offset must key on) | arch (the custom archetype of the arm) | build (the arm)
// Usage: FI_GROUP=kind node scripts/measure/fragment-income.mjs [dir=/tmp/sgG]
import { readdirSync, readFileSync } from "node:fs";

const DIR = process.argv[2] || "/tmp/sgG";
const GROUP = process.env.FI_GROUP || "kind";
const rows = readdirSync(DIR).filter((n) => n.endsWith(".json")).flatMap((n) => JSON.parse(readFileSync(`${DIR}/${n}`, "utf8"))).filter((r) => r.mode === "auto" && r.gaps);
const mean = (xs) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : 0);
const quant = (xs, q) => { const a = [...xs].sort((x, y) => x - y); return a.length ? a[Math.min(a.length - 1, Math.floor(q * a.length))] : 0; };
const keyOf = (r) => r[GROUP] ?? r.build;
const builds = [...new Set(rows.map(keyOf))].sort();
const margin = rows[0]?.standoutMargin ?? 3;
const pooledGaps = rows.flatMap((r) => r.gaps);
const pooledRate = pooledGaps.filter((g) => g >= margin).length / Math.max(1, pooledGaps.length);
// the bar (gap) that gives the pooled standout rate in a given set of gaps
const fairBar = (gaps) => quant(gaps, 1 - pooledRate);

console.log(`== fragments by ${GROUP} (auto mode, ${rows.length} hero-seasons); standout bar = expected + ${margin}; pooled standout rate ${(100 * pooledRate).toFixed(1)}% of played games`);
console.log(["build".padEnd(10), "games".padStart(6), "frag/g".padStart(7), "stand".padStart(6), "rival".padStart(6), "duel".padStart(6), "gap mean".padStart(9), "gap p90".padStart(8), "over bar".padStart(9), "fair bar".padStart(9)].join(" "));
const per = (arr, f) => arr.reduce((s, r) => s + f(r), 0);
for (const b of [...builds, "ALL"]) {
  const rs = b === "ALL" ? rows : rows.filter((r) => keyOf(r) === b);
  const gaps = rs.flatMap((r) => r.gaps);
  const n = Math.max(1, gaps.length);
  const frag = per(rs, (r) => r.earned) / n;
  const reason = (k) => per(rs, (r) => r.reasons?.[k] || 0) / n;
  console.log([
    b.padEnd(10), String(gaps.length).padStart(6), frag.toFixed(2).padStart(7), reason("standout").toFixed(2).padStart(6), reason("rivalry-win").toFixed(2).padStart(6), reason("duel-win").toFixed(2).padStart(6),
    mean(gaps).toFixed(1).padStart(9), quant(gaps, 0.9).toFixed(1).padStart(8), `${((100 * gaps.filter((g) => g >= margin).length) / n).toFixed(0)}%`.padStart(9), `+${fairBar(gaps).toFixed(1)}`.padStart(9),
  ].join(" "));
}
console.log("\nfrag/g = fragments per played game; stand/rival/duel = fragments per played game from that reason (a game can pay two, capped); gap = Game Score minus the role's expected Game Score.");
console.log("fair bar = the gap a game of THIS build must reach to be a standout at the pooled rate. Compare with the current bar +" + margin + ".");
