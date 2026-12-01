// What real careers do with age: the mean season-to-season change of every Reborn attribute, by age, over players who appear in two
// consecutive seasons in roster.json (rotation players only: both seasons >= 15 mpg and >= 30 games, so a bench cameo is not an aging curve).
// AGE IS AN ESTIMATE: roster rows carry no age and only 39 players have a known birth year, so age is the project's own estimateAge
// (20 + years since his first season in the data). A rookie is really 19-23, so each man's age is off by a constant, which averages out over
// many players but blurs the buckets. Survivor bias is real (those who stay in the league decline less than those who leave) and is reported, not corrected away.
// Usage: node scripts/measure/aging-curves.mjs [fromSeason=1986] [toSeason=2025]
import { readFileSync } from "node:fs";
import { seasonToCard } from "../../js/data/players.js";
import { CUSTOM_ATTRIBUTES } from "../../js/reborn/customPlayer.js";
import { buildCareerSpanIndex, estimateAge } from "../../js/data/careerArc.js";

const ROWS = JSON.parse(readFileSync(new URL("../../js/data/roster.json", import.meta.url), "utf8")).players;
buildCareerSpanIndex(ROWS);   // without it estimateAge answers 26 for everybody
const FROM = Number(process.argv[2]) || 1986;
const TO = Number(process.argv[3]) || 2025;
const key = (r) => `${r.bref}|${r.season}`;
const bySeason = new Map(ROWS.map((r) => [key(r), r]));
const rotation = (r) => r && Number(r.mpg) >= 15 && Number(r.gp) >= 30;
const BUCKETS = [[19, 20], [21, 22], [23, 24], [25, 26], [27, 28], [29, 30], [31, 32], [33, 34], [35, 36], [37, 40]];
const acc = BUCKETS.map(() => ({ n: 0, sum: Object.fromEntries(CUSTOM_ATTRIBUTES.map((a) => [a, 0])) }));
let pairs = 0;
for (const a of ROWS) {
  if (a.season < FROM || a.season >= TO || !rotation(a)) continue;
  const b = bySeason.get(`${a.bref}|${a.season + 1}`);
  if (!rotation(b)) continue;
  const age = estimateAge(a);
  const i = BUCKETS.findIndex(([lo, hi]) => age >= lo && age <= hi);
  if (i < 0) continue;
  const ca = seasonToCard(a), cb = seasonToCard(b);
  for (const attr of CUSTOM_ATTRIBUTES) acc[i].sum[attr] += Number(cb[attr]) - Number(ca[attr]);
  acc[i].n += 1;
  pairs += 1;
}
console.log(`pairs ${pairs} (${FROM}-${TO}, rotation players in both seasons)`);
console.log(["age".padEnd(6), "n".padStart(5), ...CUSTOM_ATTRIBUTES.map((a) => a.slice(0, 6).padStart(7))].join(" "));
BUCKETS.forEach(([lo, hi], i) => {
  const { n, sum } = acc[i];
  console.log([`${lo}-${hi}`.padEnd(6), String(n).padStart(5), ...CUSTOM_ATTRIBUTES.map((a) => (n ? (sum[a] / n).toFixed(2) : "-").padStart(7))].join(" "));
});
