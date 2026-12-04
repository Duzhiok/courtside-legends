// Coach Personality 2.0 / A1 evidence: what the real minutes in roster.json say about each historical coach's rotation, against his own league that season.
// Per team-season: top-5 minutes, the deep rotation (players on the roster with >= 15 mpg and >= 25 games), 3PA share of shots. Documented from data, not recalled.
// Usage: node scripts/measure/coach-real-rotation.mjs
import { readFileSync } from "node:fs";
import { COACHES } from "../../js/data/coaches.js";
const ROWS = JSON.parse(readFileSync(new URL("../../js/data/roster.json", import.meta.url), "utf8")).players;
const f = (x, d = 1) => Number(x).toFixed(d);
const mean = (xs) => xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length);
const line = (rows) => {
  const real = rows.filter((r) => r.gp >= 10 && r.mpg > 0).sort((a, b) => b.mpg - a.mpg);
  const fga = rows.reduce((s, r) => s + r.fga * r.gp, 0), tpa = rows.reduce((s, r) => s + r.tpa * r.gp, 0);
  return { top1: real[0]?.mpg || 0, top5: mean(real.slice(0, 5).map((r) => r.mpg)), deep: real.filter((r) => r.mpg >= 15 && r.gp >= 25).length, three: fga ? tpa / fga : 0, n: real.length };
};
const bySeasonTeam = (season, team) => ROWS.filter((r) => r.season === season && r.team === team);
console.log("coach (season, team)               top1 mpg (league)  top5 mpg (league)   deep >=15mpg (league)   3PA/FGA (league)");
for (const c of COACHES.filter((c) => c.hiddenTier && !["bench", "water_cooler", "undrafted_gleague"].includes(c.hiddenTier))) {
  const mine = line(bySeasonTeam(c.season, c.team));
  if (!mine.n) { console.log(`${(c.nameEn + " " + c.season + " " + c.team).padEnd(34)} no rows for that team-season`); continue; }
  const teams = [...new Set(ROWS.filter((r) => r.season === c.season).map((r) => r.team))].filter((t) => bySeasonTeam(c.season, t).filter((r) => r.gp >= 10).length >= 8);
  const lg = teams.map((t) => line(bySeasonTeam(c.season, t)));
  console.log(`${(c.nameEn + " " + c.season + " " + c.team).padEnd(34)} ${f(mine.top1).padStart(5)} (${f(mean(lg.map((x) => x.top1)))})    ${f(mine.top5).padStart(5)} (${f(mean(lg.map((x) => x.top5)))})     ${String(mine.deep).padStart(2)} (${f(mean(lg.map((x) => x.deep)))})            ${f(100 * mine.three)}% (${f(100 * mean(lg.map((x) => x.three)))}%)`);
}
