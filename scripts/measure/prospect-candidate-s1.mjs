// B236 Phase 1/2 prototype: the latent-factor candidate against the real-rookie yardstick and against today's generator.
// Out-of-sample by default: the model is fitted on the real rookies with an even index, and judged against the odd ones (SPLIT=0 uses them all).
// Usage: [SHIFT=0] [PIN=65] [SPLIT=0] node scripts/measure/prospect-candidate-s1.mjs [classesPerYear=12]
//   TAIL_P/TAIL_K  a share TAIL_P of the prospects have their factors scaled by TAIL_K (the long right tail of real rookies)
//   SHIFT  add this to every attribute of every candidate (a location knob; the model's own location is era-faithful)
//   PIN    instead: shift so the candidate class median OVR is this (the owner's "keep a reasonable rookie strength" reading, e.g. 65 = today's median)
import { readFileSync } from "node:fs";
import { seasonToCard } from "../../js/data/players.js";
import { completeProspectCard } from "../../js/data/prospectCard.js";
import { rookieClassForYear } from "../../js/engine/leagueDraft.js";
import { CUSTOM_ATTRIBUTES } from "../../js/reborn/customPlayer.js";
import { clamp } from "../../js/core/seededRandom.js";
import { report, played, ovr } from "./lib/prospectMetrics.mjs";
import { fitModel, sampleVector, archetypeOf, seededStream, VARS } from "./lib/prospectModel.mjs";

const ROWS = JSON.parse(readFileSync(new URL("../../js/data/roster.json", import.meta.url), "utf8")).players;
const CLASSES = Number(process.argv[2]) || 12;
const SPLIT = process.env.SPLIT !== "0";
const TAIL = process.env.TAIL_P ? { p: Number(process.env.TAIL_P), k: Number(process.env.TAIL_K || 1.6) } : null; // TAIL_P=0.15 TAIL_K=1.6: a share of "specials"
const YEARS = [1986, 1996, 2006, 2016, 2024];
const POSITIONS = ["PG", "SG", "SF", "PF", "C"];

// ---- real populations (positions are the CARD's five, see prospect-diversity-s0.mjs)
const first = new Map();
for (const r of ROWS) if (!first.has(r.bref) || r.season < first.get(r.bref)) first.set(r.bref, r.season);
const withCard = (r) => { const card = seasonToCard(r); return card ? { row: r, card, pos: card.pos, year: r.season } : null; };
const allR = ROWS.filter((r) => r.season === first.get(r.bref) && r.season >= 1986 && r.season <= 2024 && played(r, 20, 10)).map(withCard).filter(Boolean);
const T = ROWS.filter((r) => played(r, 30, 15)).map(withCard).filter(Boolean);
const fitSet = SPLIT ? allR.filter((_, i) => i % 2 === 0) : allR;
const R = SPLIT ? allR.filter((_, i) => i % 2 === 1) : allR;

const model = fitModel(fitSet.map((x) => ({ pos: x.pos, season: x.year, card: x.card })));
console.log(`model fitted on ${fitSet.length} real rookies${SPLIT ? " (even index); yardstick R = the other " + R.length + " (odd index)" : " (all)"}`);
console.log(`variance explained by ${model.factors} shared factors: ${POSITIONS.map((p) => `${p} ${(100 * model.pos[p].explained).toFixed(0)}%`).join(", ")}`);
console.log(`model size: ${JSON.stringify(model).length} bytes (unrounded)\n`);

// ---- candidate generation
const POTENTIAL = (rng, ovr, age) => { // a first guess, to be calibrated in Phase 2 against realised growth: ceiling room, more for the young and the not-yet-good
  const room = 3 + 22 * rng() ** 1.6;
  const youth = 1 + 0.06 * (21 - age);
  const headroom = 1 - 0.35 * clamp((ovr - 55) / 30, -0.5, 1);
  return Math.round(ovr + Math.max(2, room * youth * headroom));
};
function candidate(year, index, seed, shift) {
  const rng = seededStream(`${seed}|generated-${year}-${index}`);
  const pos = POSITIONS[Math.floor(rng() * POSITIONS.length)];
  const x = sampleVector(model, pos, year + 1, rng, { shift, tail: TAIL });
  const player = { id: `cand-${year}-${index}`, bref: `cand-${year}-${index}`, name: "Candidate", season: year + 1, pos, age: 19 + Math.floor(rng() * 4) };
  VARS.forEach((k, j) => { player[k] = k === "heightCm" || k === "weightKg" ? Math.round(x[j]) : Math.round(clamp(x[j], 20, 99)); });
  const card = completeProspectCard(player);
  return { year, pos, card, potential: POTENTIAL(rng, ovr(card), player.age) };
}
const classOf = (year, n, shift) => Array.from({ length: 30 }, (_, i) => candidate(year, i, `s1-${n}`, shift));
const median = (xs) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];

let shift = Number(process.env.SHIFT) || 0;
if (process.env.PIN) { // bisection on one big sample: the same shift for every era, so eras keep their own relative strength
  const target = Number(process.env.PIN);
  let lo = -30, hi = 30;
  for (let i = 0; i < 24; i++) {
    const mid = (lo + hi) / 2;
    const m = median(YEARS.flatMap((y) => Array.from({ length: 6 }, (_, n) => classOf(y, `pin${n}`, mid)).flat()).map((c) => ovr(c.card)));
    if (m < target) lo = mid; else hi = mid;
  }
  shift = (lo + hi) / 2;
}
console.log(`candidate location shift: ${shift.toFixed(2)} on every attribute${process.env.PIN ? ` (pinned: class median OVR ${process.env.PIN})` : ""}\n`);
const C = YEARS.flatMap((y) => Array.from({ length: CLASSES }, (_, n) => classOf(y, n, shift)).flat());

// ---- today's generator, same classes, for the side-by-side
const G0 = [];
for (const year of YEARS) for (let n = 0; n < CLASSES; n++) for (const w of rookieClassForYear(year, { seed: `b236-${n}`, minimumSize: 30, players: [] })) G0.push({ year, pos: w.pos, card: completeProspectCard(w.player), potential: w.potential });

console.log("################ CANDIDATE vs real rookies (held out)");
report({ R, T, G: C, ROWS, gName: "candidate" });

// ---- what the candidate is made of: the project's archetypes as names
const ref = Object.fromEntries(CUSTOM_ATTRIBUTES.map((k) => [k, C.reduce((s, x) => s + (x.card[k] ?? 50), 0) / C.length]));
const refR = Object.fromEntries(CUSTOM_ATTRIBUTES.map((k) => [k, R.reduce((s, x) => s + (x.card[k] ?? 50), 0) / R.length]));
const share = (set, m) => { const c = {}; for (const x of set) { const id = archetypeOf(x.card, m); c[id] = (c[id] || 0) + 1; } return Object.entries(c).sort((a, b) => b[1] - a[1]).map(([id, n]) => `${id} ${((100 * n) / set.length).toFixed(0)}%`).join(", "); };
console.log("\n10. ARCHETYPE MIX (named by the project's ARCHETYPES, each against its own population's mean)");
console.log(`  real rookies : ${share(R, refR)}`);
console.log(`  candidate    : ${share(C, ref)}`);
const refG = Object.fromEntries(CUSTOM_ATTRIBUTES.map((k) => [k, G0.reduce((s, x) => s + (x.card[k] ?? 50), 0) / G0.length]));
console.log(`  today's      : ${share(G0, refG)}`);
const top = (set) => { const o = set.map((x) => ovr(x.card)).sort((a, b) => b - a); return `best of 30 ${o[0]}, p99 ${o[Math.floor(o.length * 0.01)]}, worst ${o.at(-1)}`; };
console.log(`\n11. TAILS (a class is 30 prospects): candidate ${top(C)} | real rookies ${top(R)} | today's ${top(G0)}`);

// what the creation screen shows: 20 prospects, the player picks the best. Best-of-20 OVR over many 20-draws of the candidate / today's / real rookies.
const best20 = (pool, rng) => Math.max(...Array.from({ length: 20 }, () => ovr(pool[Math.floor(rng() * pool.length)].card)));
const stream = seededStream("best20");
const dist = (pool) => { const b = Array.from({ length: 2000 }, () => best20(pool, stream)).sort((a, c) => a - c); return `median ${b[1000]}, p10 ${b[200]}, p90 ${b[1800]}`; };
console.log(`\n12. BEST OF 20 (the creation screen lists 20 and the player picks): candidate ${dist(C)} | real rookies ${dist(R)} | today's ${dist(G0)}`);
