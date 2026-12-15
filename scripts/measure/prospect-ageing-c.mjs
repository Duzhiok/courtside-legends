// B236 slice C: type-aware Career ageing. The same cohort, seeds and yardstick as slice B
// (prospect-potential-b.mjs section 3: 2400 generated prospects, draft years 2026/2031, 15 summers through
// advancePlayerOneYear, formula OVR), plus the type split slice C has to prove: athletic-leaning vs
// skill-leaning men (terciles of athletic-minus-skill at the draft) must age differently, growth must
// concentrate in a man's own strengths, and slice B's acceptance numbers (peak mean, stars, sd) must not
// regress. Run before and after slice C for the before/after pair.
// Usage: node scripts/measure/prospect-ageing-c.mjs [classes=40] [years=15]
import { completeProspectCard } from "../../js/data/prospectCard.js";
import { advancePlayerOneYear } from "../../js/engine/develop.js";
import { rookieClassForYear, PROSPECT_GENERATOR } from "../../js/engine/leagueDraft.js";
import { ovr } from "./lib/prospectMetrics.mjs";
import { seededStream } from "./lib/prospectModel.mjs";

const CLASSES = Number(process.argv[2]) || 40, YEARS = Number(process.argv[3]) || 15;
const DRAFT_YEARS = [2026, 2031];
const ATTRS = ["scoring", "three", "mid", "paint", "pass", "defense", "rebound", "steal", "block", "speed", "strength", "stamina", "iq", "clutch"];
// The two families slice C separates (mirrors js/reborn/aging.js classes: wind/engine/legs vs shooting/craft/mind).
const ATHLETIC = ["speed", "stamina", "steal", "rebound"];
const SKILL = ["three", "iq", "pass", "mid"];

const mean = (xs) => xs.reduce((s, x) => s + x, 0) / Math.max(1, xs.length);
const sd = (xs) => { const m = mean(xs); return Math.sqrt(mean(xs.map((x) => (x - m) ** 2))); };
const attrs = (c) => ATTRS.map((k) => (Number.isFinite(c[k]) ? c[k] : 50));
const fam = (c, keys) => mean(keys.map((k) => c[k]));
const rankCorr = (a, b) => { const rk = (v) => { const o = v.map((x, i) => [x, i]).sort((p, q) => p[0] - q[0]); const r = []; o.forEach(([, i], k) => { r[i] = k; }); return r; }; const ra = rk(a), rb = rk(b), m = (a.length - 1) / 2; return ra.reduce((s, x, i) => s + (x - m) * (rb[i] - m), 0) / ra.reduce((s, x) => s + (x - m) ** 2, 0); };

const cohort = [];
for (const year of DRAFT_YEARS) {
  for (let n = 0; n < CLASSES; n++) {
    for (const w of rookieClassForYear(year, { seed: `s3-${n}`, minimumSize: 30, players: [], generator: PROSPECT_GENERATOR })) {
      cohort.push(completeProspectCard(structuredClone(w.player)));
    }
  }
}
const start = cohort.map((c) => ({ ...c, age: c.age ?? 20 }));
console.log(`${start.length} generated prospects (draft years ${DRAFT_YEARS.join(", ")}, generator v${PROSPECT_GENERATOR}, ceilings on ${start.filter((c) => c.ceilings).length}), ${YEARS} summers through advancePlayerOneYear. OVR = formula.`);
console.log(`draft age mean ${mean(start.map((c) => c.age)).toFixed(1)}`);

const rng = seededStream("s3-v2");
const byYear = [start];
for (let y = 1; y < YEARS; y++) byYear.push(byYear[y - 1].map((p) => advancePlayerOneYear(p, { rng })));

const AT = [0, 2, 4, 7, 10, YEARS - 1];
console.log("\nyear of career: " + AT.map((y) => `y${y + 1}`.padStart(6)).join(""));
const row = (label, f) => console.log(`  ${label.padEnd(34)}` + AT.map((y) => String(f(byYear[y], byYear[0])).padStart(6)).join(""));
row("mean OVR", (c) => mean(c.map(ovr)).toFixed(1));
row("OVR sd (the cohort)", (c) => sd(c.map(ovr)).toFixed(1));
row("share OVR >= 75 (stars)", (c) => `${(100 * c.filter((p) => ovr(p) >= 75).length / c.length).toFixed(0)}%`);
row("share OVR < 45", (c) => `${(100 * c.filter((p) => ovr(p) < 45).length / c.length).toFixed(0)}%`);
row("within-player range", (c) => mean(c.map((p) => Math.max(...attrs(p)) - Math.min(...attrs(p)))).toFixed(1));
row("own-attribute rank kept", (c, c0) => mean(c.map((p, i) => rankCorr(attrs(c0[i]), attrs(p)))).toFixed(2));
row("athletic attrs (spd/stm/stl/reb)", (c) => mean(c.map((p) => fam(p, ATHLETIC))).toFixed(1));
row("skill attrs (3pt/iq/pass/mid)", (c) => mean(c.map((p) => fam(p, SKILL))).toFixed(1));
row("speed / stamina", (c) => `${mean(c.map((p) => p.speed)).toFixed(0)}/${mean(c.map((p) => p.stamina)).toFixed(0)}`);
row("three / iq / pass", (c) => `${mean(c.map((p) => p.three)).toFixed(0)}/${mean(c.map((p) => p.iq)).toFixed(0)}/${mean(c.map((p) => p.pass)).toFixed(0)}`.padStart(6));
const peakYear = byYear.reduce((best, c, y) => (mean(c.map(ovr)) > mean(byYear[best].map(ovr)) ? y : best), 0);
console.log(`  peak cohort mean OVR ${mean(byYear[peakYear].map(ovr)).toFixed(1)} at y${peakYear + 1} (slice B: 64.9; real rotation 2015-2024: mean 64.3, sd 6.4, 7% >= 75)`);

// Growth concentration: a man's own top-3 draft attributes vs his bottom-3, y1 -> y5.
{
  const top = [], bottom = [];
  byYear[0].forEach((p, i) => {
    const order = ATTRS.map((k) => [k, p[k]]).sort((a, b) => b[1] - a[1]);
    top.push(mean(order.slice(0, 3).map(([k]) => byYear[4][i][k] - p[k])));
    bottom.push(mean(order.slice(-3).map(([k]) => byYear[4][i][k] - p[k])));
  });
  console.log(`  growth y1->y5, own top-3 attrs ${mean(top).toFixed(1)} vs own bottom-3 ${mean(bottom).toFixed(1)}`);
}

// Ceilings honoured: no attribute ever above max(draft value, its ceiling).
{
  let violations = 0, worst = 0;
  byYear.forEach((c) => c.forEach((p, i) => {
    for (const k of ATTRS) {
      const cap = Math.max(byYear[0][i][k], Number(byYear[0][i].ceilings?.[k]) || 0);
      if (p[k] > cap) { violations += 1; worst = Math.max(worst, p[k] - cap); }
    }
  }));
  console.log(`  ceiling violations over ${YEARS} summers: ${violations} (worst +${worst})`);
}

// The type split: terciles of (athletic - skill) at the draft.
const lean = start.map((p, i) => [fam(p, ATHLETIC) - fam(p, SKILL), i]).sort((a, b) => a[0] - b[0]);
const third = Math.floor(lean.length / 3);
const groups = {
  "skill-leaning (bottom tercile)": lean.slice(0, third).map(([, i]) => i),
  "athletic-leaning (top tercile)": lean.slice(-third).map(([, i]) => i),
};
for (const [label, idx] of Object.entries(groups)) {
  const at = (y, f) => mean(idx.map((i) => f(byYear[y][i])));
  const means = byYear.map((_, y) => at(y, ovr));
  const pk = means.indexOf(Math.max(...means));
  console.log(`\n${label} n=${idx.length}, draft lean ${mean(idx.map((i) => fam(start[i], ATHLETIC) - fam(start[i], SKILL))).toFixed(1)}`);
  console.log("  year:        " + AT.map((y) => `y${y + 1}`.padStart(6)).join(""));
  console.log("  mean OVR     " + AT.map((y) => at(y, ovr).toFixed(1).padStart(6)).join(""));
  console.log("  athletic     " + AT.map((y) => at(y, (p) => fam(p, ATHLETIC)).toFixed(1).padStart(6)).join(""));
  console.log("  skill        " + AT.map((y) => at(y, (p) => fam(p, SKILL)).toFixed(1).padStart(6)).join(""));
  console.log(`  peak mean OVR ${means[pk].toFixed(1)} at y${pk + 1}; drop peak -> y${YEARS}: ${(means[pk] - means[YEARS - 1]).toFixed(1)}; OVR kept y${YEARS}/peak ${(100 * means[YEARS - 1] / means[pk]).toFixed(0)}%`);
  const peakAge = idx.map((i) => { const os = byYear.map((c) => ovr(c[i])); return start[i].age + os.indexOf(Math.max(...os)); });
  const still = (y, bar) => `${(100 * idx.filter((i) => ovr(byYear[y][i]) >= bar).length / idx.length).toFixed(0)}%`;
  console.log(`  individual peak age mean ${mean(peakAge).toFixed(1)}; share OVR >= 60 at y11 ${still(10, 60)}, y${YEARS} ${still(YEARS - 1, 60)}; share >= 55 at y${YEARS} ${still(YEARS - 1, 55)}`);
}
