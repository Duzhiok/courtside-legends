// B236 Phase 0 (read-only): how different are two generated rookies, compared with two real rookies?
//   R = real debut rookies: a man's FIRST season in roster.json (1986-2024), who really played (>= 20 games, >= 10 mpg). The main yardstick.
//   T = every real rotation season (>= 15 mpg, >= 30 games): the auxiliary one (it mixes ages, so it carries career-stage and survivor bias).
//   G = generated prospects (js/engine/leagueDraft.js generatedProspect, completed by completeProspectCard): the thing under audit.
// Usage: node scripts/measure/prospect-diversity-s0.mjs [classesPerYear=12] [rookieMinGames=20] [rookieMinMpg=10]
import { readFileSync } from "node:fs";
import { overall, seasonToCard } from "../../js/data/players.js";
import { completeProspectCard } from "../../js/data/prospectCard.js";
import { rookieClassForYear } from "../../js/engine/leagueDraft.js";
import { CUSTOM_ATTRIBUTES } from "../../js/reborn/customPlayer.js";
import { AWAKENING_RULES } from "../../js/career/player/signatureAwakening.js";

const ROWS = JSON.parse(readFileSync(new URL("../../js/data/roster.json", import.meta.url), "utf8")).players;
const CLASSES = Number(process.argv[2]) || 12;
const ATTRS = CUSTOM_ATTRIBUTES;
const YEARS = [1986, 1996, 2006, 2016, 2024];

// ---------------------------------------------------------------- the three populations
const firstSeason = new Map();
for (const r of ROWS) {
  const s = firstSeason.get(r.bref);
  if (s === undefined || r.season < s) firstSeason.set(r.bref, r.season);
}
const played = (r, gp, mpg) => Number(r.gp) >= gp && Number(r.mpg) >= mpg;
const R_GP = Number(process.argv[3]) || 20, R_MPG = Number(process.argv[4]) || 10; // the yardstick's own threshold: argv 3 / 4, to check the conclusions do not hang on it
const rookieRows = ROWS.filter((r) => r.season === firstSeason.get(r.bref) && r.season >= 1986 && r.season <= 2024 && played(r, R_GP, R_MPG));
const R = rookieRows.map((r) => ({ row: r, card: seasonToCard(r) })).filter((x) => x.card);
const T = ROWS.filter((r) => played(r, 30, 15)).map((r) => ({ row: r, card: seasonToCard(r) })).filter((x) => x.card);
const G = [];
for (const year of YEARS) {
  for (let n = 0; n < CLASSES; n++) {
    for (const w of rookieClassForYear(year, { seed: `b236-${n}`, minimumSize: 30, players: [] })) G.push({ year, pos: w.pos, card: completeProspectCard(w.player), wrapper: w });
  }
}

// ---------------------------------------------------------------- helpers
const mean = (xs) => xs.reduce((s, x) => s + x, 0) / Math.max(1, xs.length);
const sd = (xs) => { const m = mean(xs); return Math.sqrt(mean(xs.map((x) => (x - m) ** 2))); };
const pct = (xs, p) => { const s = [...xs].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))]; };
const vals = (set, k) => set.map((x) => (Number.isFinite(x.card[k]) ? x.card[k] : 50));
const f0 = (x) => Math.round(x);
function corr(a, b) {
  const ma = mean(a), mb = mean(b);
  let num = 0, da = 0, db = 0;
  for (let i = 0; i < a.length; i++) { num += (a[i] - ma) * (b[i] - mb); da += (a[i] - ma) ** 2; db += (b[i] - mb) ** 2; }
  return da && db ? num / Math.sqrt(da * db) : 0;
}
const pairs = [];
for (let i = 0; i < ATTRS.length; i++) for (let j = i + 1; j < ATTRS.length; j++) pairs.push([ATTRS[i], ATTRS[j]]);
const NAMES = { R: "real rookies", T: "real rotation", G: "generated" };
const SETS = { R, T, G };

console.log(`R ${R.length} real debut rookies (1986-2024, >=${R_GP} gp, >=${R_MPG} mpg)   T ${T.length} real rotation seasons   G ${G.length} generated (${YEARS.length} years x ${CLASSES} classes x 30)\n`);

// 1. attribute distribution
console.log("1. ATTRIBUTE MEAN / SD / P10-P50-P90");
for (const k of ATTRS) {
  const cell = (set) => { const v = vals(set, k); return `${f0(mean(v))}/${f0(sd(v))} ${f0(pct(v, 10))}-${f0(pct(v, 50))}-${f0(pct(v, 90))}`; };
  console.log(`  ${k.padEnd(9)} R ${cell(R).padEnd(18)} T ${cell(T).padEnd(18)} G ${cell(G)}`);
}

// 2. OVR
console.log("\n2. OVR  (mean sd | p10 p50 p90)");
for (const [id, set] of Object.entries(SETS)) {
  const o = set.map((x) => overall(x.card));
  console.log(`  ${NAMES[id].padEnd(14)} ${mean(o).toFixed(1)} ${sd(o).toFixed(1)} | ${f0(pct(o, 10))} ${f0(pct(o, 50))} ${f0(pct(o, 90))}`);
}

// 3. within-player structure: how specialised is ONE man?
console.log("\n3. WITHIN-PLAYER SPREAD (one man's 14 attributes): range = max-min, sd across his attributes, how many are >= 15 above / below his own mean");
for (const [id, set] of Object.entries(SETS)) {
  const rng = set.map((x) => { const v = ATTRS.map((k) => (Number.isFinite(x.card[k]) ? x.card[k] : 50)); return Math.max(...v) - Math.min(...v); });
  const within = set.map((x) => sd(ATTRS.map((k) => (Number.isFinite(x.card[k]) ? x.card[k] : 50))));
  const peaks = set.map((x) => { const v = ATTRS.map((k) => (Number.isFinite(x.card[k]) ? x.card[k] : 50)); const m = mean(v); return [v.filter((y) => y >= m + 15).length, v.filter((y) => y <= m - 15).length]; });
  console.log(`  ${NAMES[id].padEnd(14)} range mean ${mean(rng).toFixed(1)} p10-p90 ${f0(pct(rng, 10))}-${f0(pct(rng, 90))} | within-sd ${mean(within).toFixed(1)} | peaks>=+15: ${mean(peaks.map((p) => p[0])).toFixed(2)}  holes<=-15: ${mean(peaks.map((p) => p[1])).toFixed(2)}`);
}

// 4. correlations: do attributes travel together?
console.log("\n4. CORRELATION between attributes (mean |r| over the 91 pairs; strongest pairs)");
for (const [id, set] of Object.entries(SETS)) {
  const cs = pairs.map(([a, b]) => ({ a, b, r: corr(vals(set, a), vals(set, b)) }));
  const top = [...cs].sort((x, y) => Math.abs(y.r) - Math.abs(x.r)).slice(0, 5).map((c) => `${c.a}~${c.b} ${c.r.toFixed(2)}`).join(", ");
  console.log(`  ${NAMES[id].padEnd(14)} mean|r| ${mean(cs.map((c) => Math.abs(c.r))).toFixed(2)} | ${top}`);
}

// 5. by position
console.log("\n5. BY POSITION (mean of the attributes a position should own; R n / G n)");
const POS = ["PG", "SG", "SF", "PF", "C"];
const KEYS = ["three", "paint", "pass", "rebound", "block", "speed", "strength", "defense"];
for (const pos of POS) {
  const r = R.filter((x) => x.row.pos === pos || x.card.pos === pos);
  const g = G.filter((x) => x.pos === pos);
  console.log(`  ${pos} R(${r.length}) ${KEYS.map((k) => `${k} ${f0(mean(vals(r, k)))}`).join(" ")}`);
  console.log(`     G(${g.length}) ${KEYS.map((k) => `${k} ${f0(mean(vals(g, k)))}`).join(" ")}`);
}

// 6. body
console.log("\n6. BODY (height / weight and what they predict)");
for (const [id, set] of Object.entries({ R, G })) {
  const h = set.map((x) => x.card.heightCm), w = set.map((x) => x.card.weightKg);
  const row = (k) => `${k} ${corr(h, vals(set, k)).toFixed(2)}`;
  console.log(`  ${NAMES[id].padEnd(14)} height mean ${f0(mean(h))} sd ${f0(sd(h))}, weight mean ${f0(mean(w))} sd ${f0(sd(w))}, corr(h,w) ${corr(h, w).toFixed(2)} | corr(height, .) ${["block", "rebound", "paint", "three", "pass", "speed"].map(row).join(", ")}`);
  console.log(`  ${"".padEnd(14)} corr(weight, strength) ${corr(w, vals(set, "strength")).toFixed(2)}, corr(speed, strength) ${corr(vals(set, "speed"), vals(set, "strength")).toFixed(2)}`);
}

// 7. eras (the generator is era-blind by construction)
console.log("\n7. ERA: does the class change with the year? (R by debut decade / G by year)  three, mid, paint, rebound, OVR");
const decade = (y) => Math.floor(y / 10) * 10;
for (const d of [1980, 1990, 2000, 2010, 2020]) {
  const r = R.filter((x) => decade(x.row.season) === d);
  if (r.length) console.log(`  R ${d}s (${r.length}): ${["three", "mid", "paint", "rebound"].map((k) => `${k} ${f0(mean(vals(r, k)))}`).join(" ")} OVR ${f0(mean(r.map((x) => overall(x.card))))}`);
}
for (const y of YEARS) {
  const g = G.filter((x) => x.year === y);
  console.log(`  G ${y} (${g.length}): ${["three", "mid", "paint", "rebound"].map((k) => `${k} ${f0(mean(vals(g, k)))}`).join(" ")} OVR ${f0(mean(g.map((x) => overall(x.card))))}`);
}

// 8. skills: how rare is the ability bar of each awakening rule?
console.log("\n8. ABILITY BAR of each awakening rule (share of the population that meets it)");
for (const rule of AWAKENING_RULES) {
  const cell = (set) => `${((100 * set.filter((x) => { try { return !!rule.abilityMet(x.card); } catch { return false; } }).length) / set.length).toFixed(0)}%`;
  console.log(`  ${rule.skillId.padEnd(16)} R ${cell(R).padStart(4)}  T ${cell(T).padStart(4)}  G ${cell(G).padStart(4)}`);
}

// 9. potential vs what real rookies really became
console.log("\n9. POTENTIAL: the generator's (potential - current OVR) vs what real rookies gained in 4 and 9 years (same player, later season)");
const byKey = new Map(ROWS.map((r) => [`${r.bref}|${r.season}`, r]));
for (const gap of [4, 9]) {
  const gains = [];
  for (const x of R) {
    const later = byKey.get(`${x.row.bref}|${x.row.season + gap}`);
    if (!later || !played(later, 20, 10)) continue;
    const lc = seasonToCard(later);
    if (lc) gains.push(overall(lc) - overall(x.card));
  }
  if (gains.length) console.log(`  real +${gap}y (n ${gains.length}, survivors only): mean ${mean(gains).toFixed(1)}  p10 ${f0(pct(gains, 10))} p50 ${f0(pct(gains, 50))} p90 ${f0(pct(gains, 90))}`);
}
const pg = G.map((x) => x.wrapper.potential - overall(x.card));
console.log(`  generated potential - OVR: mean ${mean(pg).toFixed(1)}  p10 ${f0(pct(pg, 10))} p50 ${f0(pct(pg, 50))} p90 ${f0(pct(pg, 90))}   (potential is a mean-of-14 + 8..23, not tied to type)`);
