// GM1-S1 (B273) measurement: does js/engine/playerNeeds.js give the REAL card pool a usable spread?
// Reads: how often each dimension is a player's top-2 "focus" (no dimension should be everybody's, none nobody's),
// the 10th / median / 90th percentile of each dimension, and focus by age band and by OVR band (the shapes the design promises).
// Usage: node scripts/measure/gm1-player-needs.mjs [minSeason=1990]
import { readFileSync } from "node:fs";
import { cardForRow, overall } from "../../js/data/players.js";
import { buildCareerSpanIndex } from "../../js/data/careerArc.js";
import { resolvedAge } from "../../js/data/playerAge.js";
import { NEED_IDS, playerNeeds } from "../../js/engine/playerNeeds.js";

const MIN_SEASON = Number(process.argv[2]) || 1990;
const all = JSON.parse(readFileSync(new URL("../../js/data/roster.json", import.meta.url), "utf8")).players;
buildCareerSpanIndex(all); // the app does this on load; without it every unknown age reads 26
const rows = all
  .filter((row) => row.season >= MIN_SEASON && (row.mpg || 0) >= 15);
const cards = rows.map((row) => cardForRow(row)).filter(Boolean);
const needs = cards.map((card) => ({ card, n: playerNeeds(card, { overall: overall(card) }) }));
const pct = (xs, q) => { const s = [...xs].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor(q * s.length))]; };
const share = (list, id) => (100 * list.filter((e) => e.n.focus.includes(id)).length / list.length).toFixed(0).padStart(3);

console.log(`${needs.length} real season cards (${MIN_SEASON}+, 15+ mpg)\n`);
const meanOf = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
console.log("dimension        p10  p50  p90   mean    sd   focus%");
for (const id of NEED_IDS) {
  const xs = needs.map((e) => e.n.dims[id]);
  console.log(`${id.padEnd(16)} ${String(pct(xs, 0.1)).padStart(3)}  ${String(pct(xs, 0.5)).padStart(3)}  ${String(pct(xs, 0.9)).padStart(3)}  ${meanOf(xs).toFixed(1).padStart(5)} ${Math.sqrt(meanOf(xs.map((x) => (x - meanOf(xs)) ** 2))).toFixed(1).padStart(5)}   ${share(needs, id)}%`);
}
const band = (name, pick) => {
  const list = needs.filter(pick);
  const top = NEED_IDS.map((id) => [id, Number(share(list, id))]).sort((a, b) => b[1] - a[1]).slice(0, 4);
  console.log(`${name.padEnd(14)} n=${String(list.length).padStart(5)}  ${top.map(([id, s]) => `${id} ${s}%`).join(" · ")}`);
};
console.log("\nfocus by band (top four):");
band("age <= 22", (e) => resolvedAge(e.card) <= 22);
band("age 23-28", (e) => resolvedAge(e.card) >= 23 && resolvedAge(e.card) <= 28);
band("age 29-33", (e) => resolvedAge(e.card) >= 29 && resolvedAge(e.card) <= 33);
band("age 34+", (e) => resolvedAge(e.card) >= 34);
band("OVR >= 85", (e) => overall(e.card) >= 85);
band("OVR 70-84", (e) => overall(e.card) >= 70 && overall(e.card) < 85);
band("OVR < 70", (e) => overall(e.card) < 70);
