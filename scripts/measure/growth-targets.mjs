// How far real players grow: OVR by career year (first season in the data = year 1), for rookies who stayed at least SEASONS seasons,
// split by rookie OVR into thirds. This is the TARGET the Reborn growth system is measured against: what a poor, a normal and an excellent
// development really look like. Survivor bias is real and reported: men who lasted 7+ seasons developed better than the ones who left, which is the
// right reference class for a hero who keeps playing. OVR is the project's own `overall(seasonToCard(row))` of each season.
// Debuts before 1987 are skipped (their first season in the data is not their first season).
// Usage: node scripts/measure/growth-targets.mjs [minSeasons=7]
import { readFileSync } from "node:fs";
import { overall, seasonToCard } from "../../js/data/players.js";

const ROWS = JSON.parse(readFileSync(new URL("../../js/data/roster.json", import.meta.url), "utf8")).players;
const NEED = Number(process.argv[2]) || 7;
const byPlayer = new Map();
for (const r of ROWS) {
  if (!byPlayer.has(r.bref)) byPlayer.set(r.bref, []);
  byPlayer.get(r.bref).push(r);
}
const quantile = (xs, q) => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.min(s.length - 1, Math.floor(q * s.length))] : NaN; };
const cohort = [];
for (const rows of byPlayer.values()) {
  rows.sort((a, b) => a.season - b.season);
  const first = rows[0];
  if (first.season < 1987 || first.season > 2016 || Number(first.mpg) < 10 || Number(first.gp) < 20) continue;
  const bySeason = new Map(rows.map((r) => [r.season, r]));
  const track = [];
  for (let k = 0; k < 10; k += 1) {
    const r = bySeason.get(first.season + k);
    track.push(r ? overall(seasonToCard(r)) : null);
  }
  if (track.filter((v) => v != null).length < NEED || track[0] == null) continue;
  cohort.push({ track, rookie: track[0] });
}
const rookies = cohort.map((c) => c.rookie);
const cuts = [quantile(rookies, 1 / 3), quantile(rookies, 2 / 3)];
const tier = (c) => (c.rookie < cuts[0] ? "low rookie OVR" : c.rookie < cuts[1] ? "mid rookie OVR" : "high rookie OVR");
console.log(`cohort: ${cohort.length} rookies (debut 1987-2016, >= 10 mpg and 20 games, >= ${NEED} seasons in the data); rookie OVR thirds cut at ${cuts.join(" / ")}`);
for (const name of ["low rookie OVR", "mid rookie OVR", "high rookie OVR"]) {
  const group = cohort.filter((c) => tier(c) === name);
  const peakGain = group.map((c) => Math.max(...c.track.slice(1, 9).filter((v) => v != null)) - c.rookie);
  const mean = (k) => { const v = group.map((c) => c.track[k]).filter((x) => x != null); return v.reduce((a, b) => a + b, 0) / v.length; };
  console.log(`\n${name}  n=${group.length}  rookie mean ${mean(0).toFixed(1)}`);
  console.log("  mean OVR gain vs rookie year, career year 3 / 5 / 7:", [2, 4, 6].map((k) => (mean(k) - mean(0)).toFixed(1)).join(" / "));
  console.log("  best OVR reached in years 2-9 minus rookie OVR (p10 p25 p50 p75 p90):", [0.1, 0.25, 0.5, 0.75, 0.9].map((q) => quantile(peakGain, q)).join(" "));
}
