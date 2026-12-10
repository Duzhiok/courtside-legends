// B236 Phase 2: does a prospect's character survive ten seasons of the REAL growth machinery, and is potential realised at the real rate?
// Today's generated prospects against the latent-factor candidate, through the same Reborn pipeline (createRebornState -> applyGameGrowth per game ->
// rolloverSeason / developOffseason each summer). The season log is a synthetic stat line DERIVED FROM THE CARD (lib/growthCareer.mjs statLineOf), so the
// evidence development sees follows the type: that is an assumption of this measurement, not of the engine.
// Usage: node scripts/measure/prospect-growth-s2.mjs [heroesPerGenerator=24] [seasons=10] [startYears=1996,2016]
import { readFileSync } from "node:fs";
import { buildCareerSpanIndex } from "../../js/data/careerArc.js";
import { createRebornState, identityForGenerated, generatedProspects, seasonForStartYear } from "../../js/reborn/identity.js";
import { leagueLayout } from "../../js/reborn/franchises.js";
import { potentialOvr } from "../../js/ui/reborn/customProfile.js";
import { CUSTOM_ATTRIBUTES } from "../../js/reborn/customPlayer.js";
import { PROFILES, runCareer } from "./lib/growthCareer.mjs";
import { ovr } from "./lib/prospectMetrics.mjs";
import { archetypeOf } from "./lib/prospectModel.mjs";
import { realPopulations, makeCandidate, fitModel } from "./lib/prospectCandidate.mjs";

const ROWS = JSON.parse(readFileSync(new URL("../../js/data/roster.json", import.meta.url), "utf8")).players;
buildCareerSpanIndex(ROWS);
const N = Number(process.argv[2]) || 24, SEASONS = Number(process.argv[3]) || 10;
const YEARS = (process.argv[4] || "1996,2016").split(",").map(Number);
const PROFILE_KEYS = ["rotation, trains  ", "starter, AUTO     "];

const { R } = realPopulations(ROWS);
const model = fitModel(R.map((x) => ({ pos: x.pos, season: x.year, card: x.card })));
const candidate = makeCandidate(model);

const mean = (xs) => xs.reduce((s, x) => s + x, 0) / Math.max(1, xs.length);
const pct = (xs, p) => { const s = [...xs].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))]; };
const rankCorr = (a, b) => { // Spearman between two attribute vectors: does he still rank his own strengths the same way?
  const rank = (v) => { const o = v.map((x, i) => [x, i]).sort((p, q) => p[0] - q[0]); const r = []; o.forEach(([, i], k) => { r[i] = k; }); return r; };
  const ra = rank(a), rb = rank(b), n = a.length, m = (n - 1) / 2;
  const num = ra.reduce((s, x, i) => s + (x - m) * (rb[i] - m), 0), den = ra.reduce((s, x) => s + (x - m) ** 2, 0);
  return num / den;
};
const attrs = (card) => CUSTOM_ATTRIBUTES.map((k) => (Number.isFinite(card[k]) ? card[k] : 50));
const spread = (card) => { const v = attrs(card); return Math.max(...v) - Math.min(...v); };

// ---- the heroes: the same count and years for both generators
function heroes(kind) {
  const out = [];
  for (const startYear of YEARS) {
    const season = seasonForStartYear(startYear);
    const teams = leagueLayout(season).teamIds;
    if (kind === "today") {
      const all = generatedProspects("b236-growth", ROWS, startYear);
      all.slice(0, N).forEach((w, i) => out.push({ startYear, season, player: w.player, potential: w.potential, team: teams[i % teams.length] }));
    } else {
      for (let i = 0; i < N; i += 1) { const c = candidate(startYear - 1, i, "b236-growth"); out.push({ startYear, season, player: c.player, potential: c.potential, team: teams[i % teams.length] }); }
    }
  }
  return out;
}

function study(kind) {
  const results = {};
  for (const key of PROFILE_KEYS) {
    const rows = [];
    for (const h of heroes(kind)) {
      const reborn = createRebornState("b236-growth", ROWS, { startYear: h.startYear, identity: identityForGenerated(h.player, h.team, h.season, { potential: h.potential }) });
      const cards = runCareer({ reborn, rows: ROWS, profile: PROFILES[key], seasons: SEASONS });
      rows.push({ cards, cap: potentialOvr(cards[0]) });
    }
    results[key] = rows;
  }
  return results;
}

console.log(`${N} heroes per generator per start year (${YEARS.join(", ")}), ${SEASONS} seasons, through the real Reborn growth pipeline. OVR = formula.`);
console.log("REAL reference (rookies who stayed, survivors only): gain +4y mean 6.8 (p10 -3, p50 6, p90 19); +9y mean 7.1 (p10 -6, p50 7, p90 21).\n");
const ref = {};
for (const kind of ["today", "candidate"]) {
  const res = study(kind);
  for (const key of PROFILE_KEYS) {
    const rows = res[key];
    const o = (r, y) => ovr(r.cards[Math.min(y, r.cards.length - 1)]);
    const g4 = rows.map((r) => o(r, 4) - o(r, 0)), g9 = rows.map((r) => o(r, SEASONS - 1) - o(r, 0));
    const room = rows.map((r) => Math.max(1, r.cap - o(r, 0)));
    const used = rows.map((r, i) => g9[i] / room[i]);
    const rangeNow = mean(rows.map((r) => spread(r.cards[0]))), rangeEnd = mean(rows.map((r) => spread(r.cards.at(-1))));
    const rho = mean(rows.map((r) => rankCorr(attrs(r.cards[0]), attrs(r.cards.at(-1)))));
    const refMean = Object.fromEntries(CUSTOM_ATTRIBUTES.map((k) => [k, mean(rows.map((r) => r.cards[0][k] ?? 50))]));
    const same = mean(rows.map((r) => (archetypeOf(r.cards[0], refMean) === archetypeOf(r.cards.at(-1), refMean) ? 1 : 0)));
    ref[`${kind}|${key}`] = { g9 };
    console.log(`${kind.padEnd(9)} ${key.trim().padEnd(16)} OVR y1 ${mean(rows.map((r) => o(r, 0))).toFixed(1)} -> y5 ${mean(rows.map((r) => o(r, 4))).toFixed(1)} -> y${SEASONS} ${mean(rows.map((r) => o(r, SEASONS - 1))).toFixed(1)} | gain y5 mean ${mean(g4).toFixed(1)} (p10 ${pct(g4, 10)} p50 ${pct(g4, 50)} p90 ${pct(g4, 90)}) y${SEASONS} mean ${mean(g9).toFixed(1)} (p10 ${pct(g9, 10)} p50 ${pct(g9, 50)} p90 ${pct(g9, 90)})`);
    console.log(`${"".padEnd(26)} ceiling room ${mean(room).toFixed(1)}, used ${(100 * mean(used)).toFixed(0)}% | no gain at y5: ${(100 * g4.filter((x) => x <= 0).length / g4.length).toFixed(0)}% | range y1 ${rangeNow.toFixed(1)} -> y${SEASONS} ${rangeEnd.toFixed(1)} | own-attribute rank kept (rho) ${rho.toFixed(2)} | same archetype at the end ${(100 * same).toFixed(0)}%`);
  }
}
