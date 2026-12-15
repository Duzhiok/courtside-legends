// B236 slice B: potential into Career. Three measurements, one yardstick (formula OVR of the 14 ratings, lib/prospectMetrics.mjs):
//   1. the real anchor: debut rookies' peak-minus-debut (the room a potential draw should describe) and realised +4y/+9y gain;
//   2. the production draw: potential room of a generated cohort (whatever js/engine/prospectGenerator.js currently draws);
//   3. the Career league path of prospect-league-s3.mjs, but with the card as the draft actually delivers it
//      (completeProspectCard(clone(prospect.player)): ceilings ride along iff generation put them there), 15 summers
//      through advancePlayerOneYear. Run before and after slice B for the before/after pair.
// Usage: node scripts/measure/prospect-potential-b.mjs [classes=40] [years=15]
import { readFileSync } from "node:fs";
import { seasonToCard } from "../../js/data/players.js";
import { completeProspectCard } from "../../js/data/prospectCard.js";
import { advancePlayerOneYear } from "../../js/engine/develop.js";
import { rookieClassForYear, PROSPECT_GENERATOR } from "../../js/engine/leagueDraft.js";
import { ovr } from "./lib/prospectMetrics.mjs";
import { seededStream } from "./lib/prospectModel.mjs";

const ROWS = JSON.parse(readFileSync(new URL("../../js/data/roster.json", import.meta.url), "utf8")).players;
const CLASSES = Number(process.argv[2]) || 40, YEARS = Number(process.argv[3]) || 15;
const DRAFT_YEARS = [2026, 2031]; // as prospect-league-s3.mjs: after the data ends, every pick is generated

const mean = (xs) => xs.reduce((s, x) => s + x, 0) / Math.max(1, xs.length);
const sd = (xs) => { const m = mean(xs); return Math.sqrt(mean(xs.map((x) => (x - m) ** 2))); };
const pct = (xs, p) => { const s = [...xs].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))]; };
const dist = (label, xs) => console.log(
  `${label.padEnd(46)} n=${String(xs.length).padStart(5)} mean ${mean(xs).toFixed(1)} sd ${sd(xs).toFixed(1)} ` +
  `p10 ${pct(xs, 10)} p25 ${pct(xs, 25)} p50 ${pct(xs, 50)} p75 ${pct(xs, 75)} p90 ${pct(xs, 90)} p97 ${pct(xs, 97)}`);

// ---- 1. the real anchor: first season 1986-2024, >=20 gp, >=10 mpg (the B236 yardstick population)
const byBref = new Map();
for (const r of ROWS) { if (!byBref.has(r.bref)) byBref.set(r.bref, []); byBref.get(r.bref).push(r); }
const rookies = [];
for (const rows of byBref.values()) {
  rows.sort((a, b) => a.season - b.season);
  const d = rows[0];
  if (d.season < 1986 || d.season > 2024 || !(d.gp >= 20 && d.mpg >= 10)) continue;
  const cards = rows.map((r) => ({ season: r.season, ovr: ovr(seasonToCard(r)), gp: r.gp, mpg: r.mpg }));
  rookies.push({ debut: d.season, debutOvr: cards[0].ovr, cards });
}
console.log("1. REAL ANCHOR (debut rookies 1986-2024, >=20gp >=10mpg; formula OVR)");
dist("debut OVR", rookies.map((r) => r.debutOvr));
dist("peak OVR (best season of his career)", rookies.map((r) => Math.max(...r.cards.map((c) => c.ovr))));
dist("peak - debut (the potential room)", rookies.map((r) => Math.max(...r.cards.map((c) => c.ovr)) - r.debutOvr));
console.log(`   share peak == debut (never better): ${(100 * rookies.filter((r) => Math.max(...r.cards.map((c) => c.ovr)) === r.debutOvr).length / rookies.length).toFixed(0)}%` +
  `; share peak >= 75: ${(100 * rookies.filter((r) => Math.max(...r.cards.map((c) => c.ovr)) >= 75).length / rookies.length).toFixed(1)}%`);
for (const k of [4, 9]) {
  const sub = rookies.filter((r) => { const c = r.cards.find((x) => x.season === r.debut + k); return c && c.gp >= 20 && c.mpg >= 10; });
  dist(`realised gain +${k}y (rotation that season)`, sub.map((r) => r.cards.find((c) => c.season === r.debut + k).ovr - r.debutOvr));
}
for (const [lo, hi] of [[0, 49], [50, 54], [55, 59], [60, 64], [65, 69], [70, 99]]) {
  const sub = rookies.filter((r) => r.debutOvr >= lo && r.debutOvr <= hi);
  if (sub.length) dist(`peak - debut | debut OVR ${lo}-${hi}`, sub.map((r) => Math.max(...r.cards.map((c) => c.ovr)) - r.debutOvr));
}
const mx = mean(rookies.map((r) => r.debutOvr)), my = mean(rookies.map((r) => Math.max(...r.cards.map((c) => c.ovr)) - r.debutOvr));
const slope = rookies.reduce((s, r) => s + (r.debutOvr - mx) * (Math.max(...r.cards.map((c) => c.ovr)) - r.debutOvr - my), 0)
  / rookies.reduce((s, r) => s + (r.debutOvr - mx) ** 2, 0);
console.log(`   OLS room ~ debut OVR: room = ${(my - slope * mx).toFixed(2)} ${slope < 0 ? "-" : "+"} ${Math.abs(slope).toFixed(3)} * debut`);

// ---- 2+3. the generated cohort, as drafted
const cohort = [];
for (const year of DRAFT_YEARS) {
  for (let n = 0; n < CLASSES; n++) {
    for (const w of rookieClassForYear(year, { seed: `s3-${n}`, minimumSize: 30, players: [], generator: PROSPECT_GENERATOR })) {
      cohort.push({ w, card: completeProspectCard(structuredClone(w.player)) });
    }
  }
}
console.log(`\n2. PRODUCTION DRAW (${cohort.length} generated prospects, draft years ${DRAFT_YEARS.join(", ")}, generator v${PROSPECT_GENERATOR})`);
dist("current OVR", cohort.map(({ card }) => ovr(card)));
dist("potential - current OVR (the drawn room)", cohort.map(({ w, card }) => w.potential - ovr(card)));
dist("potential OVR", cohort.map(({ w }) => w.potential));
const withCeilings = cohort.filter(({ card }) => card.ceilings).length;
console.log(`   drafted cards carrying ceilings: ${withCeilings}/${cohort.length}`);
if (withCeilings) {
  dist("ceilings OVR - current OVR", cohort.filter(({ card }) => card.ceilings)
    .map(({ card }) => ovr({ ...card, ...card.ceilings }) - ovr(card)));
}

console.log(`\n3. CAREER LEAGUE PATH: the cohort as drafted, ${YEARS} summers through advancePlayerOneYear (same seeds as prospect-league-s3.mjs)`);
const rng = seededStream("s3-v2");
const byYear = [cohort.map(({ card }) => ({ ...card, age: card.age ?? 20 }))];
for (let y = 1; y < YEARS; y++) byYear.push(byYear[y - 1].map((p) => advancePlayerOneYear(p, { rng })));
const AT = [0, 2, 4, 7, 10, YEARS - 1];
console.log("year of career: " + AT.map((y) => `y${y + 1}`.padStart(6)).join(""));
const row = (label, f) => console.log(`  ${label.padEnd(28)}` + AT.map((y) => String(f(byYear[y])).padStart(6)).join(""));
row("mean OVR", (c) => mean(c.map(ovr)).toFixed(1));
row("OVR sd (the cohort)", (c) => sd(c.map(ovr)).toFixed(1));
row("share OVR >= 75 (stars)", (c) => `${(100 * c.filter((p) => ovr(p) >= 75).length / c.length).toFixed(0)}%`);
row("share OVR < 45", (c) => `${(100 * c.filter((p) => ovr(p) < 45).length / c.length).toFixed(0)}%`);
console.log(`  peak cohort mean OVR ${Math.max(...byYear.map((c) => mean(c.map(ovr)))).toFixed(1)}` +
  ` (real rotation 2015-2024: mean 64.3, sd 6.4, 7% >= 75 — prospect-league-s3.txt)`);
