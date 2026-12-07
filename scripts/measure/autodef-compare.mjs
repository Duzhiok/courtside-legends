// B216: what does the player's opt-in to the autopilot's DEFENSE (season-growth.mjs SG_MODE=autodef) change, per build, over whole seasons with nothing pinned?
// The same rookies (same seeds) play both arms, so every number is a PAIRED difference: per hero, the mean over his seasons of (autodef - auto), then the mean and the
// standard error over heroes. Read a difference only against its SE (a mark * means |diff| > 2 SE). Run season-growth.mjs for both modes first:
//   for b in none scorer playmaker defender rebounder mixed; do for m in auto autodef; do SG_BUILD=$b SG_MODE=$m SG_OUT=/tmp/sgD node scripts/measure/season-growth.mjs 8 5 & done; done; wait
// Usage: node scripts/measure/autodef-compare.mjs [dir=/tmp/sgD]
import { readdirSync, readFileSync } from "node:fs";

const DIR = process.argv[2] || "/tmp/sgD";
const rows = readdirSync(DIR).filter((n) => n.endsWith(".json")).flatMap((n) => JSON.parse(readFileSync(`${DIR}/${n}`, "utf8")));
const mean = (xs) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : 0);
const se = (xs) => { const m = mean(xs); return Math.sqrt(xs.reduce((s, x) => s + (x - m) ** 2, 0) / Math.max(1, xs.length - 1) / Math.max(1, xs.length)); };
const METRICS = [
  ["mpg", (r) => r.mpg, 1], ["trust", (r) => r.trust, 1], ["win%", (r) => (100 * r.wins) / Math.max(1, r.games), 1], ["margin", (r) => r.margin, 1],
  ["pts36", (r) => r.pts, 1], ["reb36", (r) => r.reb, 1], ["ast36", (r) => r.ast, 1], ["stl36", (r) => r.stl, 1], ["blk36", (r) => r.blk, 1],
  ["tov36", (r) => r.tov, 1], ["ovr gain", (r) => r.ovr1 - r.ovr0, 2], ["fragments", (r) => r.earned, 1],
];
const builds = [...new Set(rows.map((r) => r.build))];
console.log("== autodef - auto, paired by hero (mean over his seasons), mean ± SE over heroes; * = beyond 2 SE");
console.log(["build".padEnd(10), "heroes".padStart(6), ...METRICS.map(([n]) => n.padStart(15))].join(" "));
for (const b of builds) {
  const arm = (mode) => {
    const byHero = new Map();
    for (const r of rows.filter((x) => x.build === b && x.mode === mode)) byHero.set(r.hero, [...(byHero.get(r.hero) || []), r]);
    return byHero;
  };
  const a = arm("auto");
  const d = arm("autodef");
  const heroes = [...a.keys()].filter((k) => d.has(k));
  const cells = METRICS.map(([, f, dp]) => {
    const diffs = heroes.map((k) => mean(d.get(k).map(f)) - mean(a.get(k).map(f)));
    const m = mean(diffs);
    const s = se(diffs);
    return `${m >= 0 ? "+" : ""}${m.toFixed(dp)}±${s.toFixed(dp)}${Math.abs(m) > 2 * s && s > 0 ? "*" : " "}`.padStart(15);
  });
  console.log([b.padEnd(10), String(heroes.length).padStart(6), ...cells].join(" "));
}
