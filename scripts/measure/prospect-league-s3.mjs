// B236 Phase 2: the CAREER-league path. A drafted generated rookie has no real later card, so every summer js/engine/develop.js advancePlayerOneYear sends him to
// declineWithoutHistory: the same arithmetic for every type, no ceiling (the draft clones prospect.player only: the potential never reaches the card).
// This runs a cohort of prospects through that REAL function for 15 years, today's generator against the latent-factor candidate.
// Usage: node scripts/measure/prospect-league-s3.mjs [classes=40] [years=15]
import { readFileSync } from "node:fs";
import { buildCareerSpanIndex } from "../../js/data/careerArc.js";
import { advancePlayerOneYear } from "../../js/engine/develop.js";
import { rookieClassForYear } from "../../js/engine/leagueDraft.js";
import { completeProspectCard } from "../../js/data/prospectCard.js";
import { CUSTOM_ATTRIBUTES } from "../../js/reborn/customPlayer.js";
import { ovr } from "./lib/prospectMetrics.mjs";
import { seededStream } from "./lib/prospectModel.mjs";
import { realPopulations, makeCandidate, fitModel } from "./lib/prospectCandidate.mjs";

const ROWS = JSON.parse(readFileSync(new URL("../../js/data/roster.json", import.meta.url), "utf8")).players;
buildCareerSpanIndex(ROWS);
const CLASSES = Number(process.argv[2]) || 40, YEARS = Number(process.argv[3]) || 15;
const DRAFT_YEARS = [2026, 2031]; // after the data (2025): the classes the Career league drafts are ALL generated

const { R, T } = realPopulations(ROWS);
const candidate = makeCandidate(fitModel(R.map((x) => ({ pos: x.pos, season: x.year, card: x.card }))));

const mean = (xs) => xs.reduce((s, x) => s + x, 0) / Math.max(1, xs.length);
const sd = (xs) => { const m = mean(xs); return Math.sqrt(mean(xs.map((x) => (x - m) ** 2))); };
const attrs = (c) => CUSTOM_ATTRIBUTES.map((k) => (Number.isFinite(c[k]) ? c[k] : 50));
const rankCorr = (a, b) => { const rk = (v) => { const o = v.map((x, i) => [x, i]).sort((p, q) => p[0] - q[0]); const r = []; o.forEach(([, i], k) => { r[i] = k; }); return r; }; const ra = rk(a), rb = rk(b), m = (a.length - 1) / 2; return ra.reduce((s, x, i) => s + (x - m) * (rb[i] - m), 0) / ra.reduce((s, x) => s + (x - m) ** 2, 0); };
const range = (c) => { const v = attrs(c); return Math.max(...v) - Math.min(...v); };

function cohort(kind) {
  const out = [];
  for (const year of DRAFT_YEARS) {
    for (let n = 0; n < CLASSES; n++) {
      if (kind === "today") for (const w of rookieClassForYear(year, { seed: `s3-${n}`, minimumSize: 30, players: [] })) out.push(completeProspectCard(w.player));
      else for (let i = 0; i < 30; i++) out.push(candidate(year, i, `s3-${n}`).card);
    }
  }
  return out.map((c) => ({ ...c, age: c.age ?? 20 }));
}

const AT = [0, 2, 4, 7, 10, YEARS - 1];
console.log(`${DRAFT_YEARS.length * CLASSES * 30} prospects per generator (draft years ${DRAFT_YEARS.join(", ")}, all generated), advanced ${YEARS} summers by advancePlayerOneYear (the Career league's own rule). OVR = formula.\n`);
console.log("year of career: " + AT.map((y) => `y${y + 1}`.padStart(6)).join(""));
for (const kind of ["today", "candidate"]) {
  const rng = seededStream(`s3-${kind}`);
  const start = cohort(kind);
  const byYear = [start];
  let cur = start;
  for (let y = 1; y < YEARS; y++) { cur = cur.map((p) => advancePlayerOneYear(p, { rng })); byYear.push(cur); }
  const row = (label, f) => console.log(`${kind.padEnd(10)} ${label.padEnd(26)}` + AT.map((y) => String(f(byYear[y], byYear[0])).padStart(6)).join(""));
  row("mean OVR", (c) => mean(c.map(ovr)).toFixed(1));
  row("OVR sd (the cohort)", (c) => sd(c.map(ovr)).toFixed(1));
  row("share OVR >= 75 (stars)", (c) => `${(100 * c.filter((p) => ovr(p) >= 75).length / c.length).toFixed(0)}%`);
  row("share OVR < 45", (c) => `${(100 * c.filter((p) => ovr(p) < 45).length / c.length).toFixed(0)}%`);
  row("within-player range", (c) => mean(c.map(range)).toFixed(1));
  row("own-attribute rank kept", (c, c0) => mean(c.map((p, i) => rankCorr(attrs(c0[i]), attrs(p)))).toFixed(2));
  const bigs = (c) => c.filter((p) => p.pos === "C");
  row("C: three / rebound / block", (c) => `${mean(bigs(c).map((p) => p.three)).toFixed(0)}/${mean(bigs(c).map((p) => p.rebound)).toFixed(0)}/${mean(bigs(c).map((p) => p.block)).toFixed(0)}`);
  const pgs = (c) => c.filter((p) => p.pos === "PG");
  row("PG: three / pass / strength", (c) => `${mean(pgs(c).map((p) => p.three)).toFixed(0)}/${mean(pgs(c).map((p) => p.pass)).toFixed(0)}/${mean(pgs(c).map((p) => p.strength)).toFixed(0)}`);
  console.log("");
}

// the yardstick: the real league's rotation players (every season 1986-2024 in the data)
const t = T.filter((x) => x.year >= 1986 && x.year <= 2024).map((x) => ovr(x.card));
console.log(`REAL rotation seasons (n ${t.length}): mean OVR ${mean(t).toFixed(1)}, sd ${sd(t).toFixed(1)}, share >= 75 ${(100 * t.filter((x) => x >= 75).length / t.length).toFixed(0)}%, share < 45 ${(100 * t.filter((x) => x < 45).length / t.length).toFixed(0)}%`);
const t2 = T.filter((x) => x.year >= 2015 && x.year <= 2024).map((x) => ovr(x.card));
console.log(`REAL rotation seasons 2015-2024 (n ${t2.length}): mean OVR ${mean(t2).toFixed(1)}, sd ${sd(t2).toFixed(1)}, share >= 75 ${(100 * t2.filter((x) => x >= 75).length / t2.length).toFixed(0)}%, share < 45 ${(100 * t2.filter((x) => x < 45).length / t2.length).toFixed(0)}%`);
console.log("(rotation players are the better half of a league: a league's bench sits below these; the comparison is of SHAPE and of how far above real the generated league sits)");
