// B236 Phase 2: custom-player budget fairness against the generated rookies (v1 legacy, v2 production) and the real ones.
// The Custom Player origins were priced against TODAY's generated 1996 rookies (an ordinary rookie all-rounder ~ the rookie median). Where does each origin x archetype
// sit when the rookies it competes with are the generator v2's (era-faithful) or the real 1996 debut class? Percentile rank of the custom player's formula OVR in each population.
// Usage: node scripts/measure/custom-vs-candidate-s4.mjs [startYear=1996]
import { readFileSync } from "node:fs";
import { LEGACY_GENERATOR } from "../../js/engine/leagueDraft.js";
import { generatedProspects } from "../../js/reborn/identity.js";
import { completeProspectCard } from "../../js/data/prospectCard.js";
import { ARCHETYPES, buildCustomPlayer } from "../../js/reborn/customPlayer.js";
import { newSpec } from "../../js/ui/reborn/customBuilder.js";
import { buildCareerSpanIndex } from "../../js/data/careerArc.js";
import { ovr } from "./lib/prospectMetrics.mjs";
import { realPopulations } from "./lib/prospectCandidate.mjs";

const ROWS = JSON.parse(readFileSync(new URL("../../js/data/roster.json", import.meta.url), "utf8")).players;
buildCareerSpanIndex(ROWS);
const YEAR = Number(process.argv[2]) || 1996;

const { R } = realPopulations(ROWS);

// the populations a hero of this start year meets, as sorted OVR lists
const real = R.filter((x) => x.year >= YEAR - 2 && x.year <= YEAR + 2).map((x) => ovr(x.card)).sort((a, b) => a - b);
const today = [];
for (let n = 0; n < 20; n++) for (const w of generatedProspects(`fair-${n}`, ROWS, YEAR, { generator: LEGACY_GENERATOR })) today.push(ovr(completeProspectCard(w.player)));
today.sort((a, b) => a - b);
const cand = [];
for (let n = 0; n < 20; n++) for (const w of generatedProspects(`fair-${n}`, ROWS, YEAR)) cand.push(ovr(completeProspectCard(w.player)));   // v2: the default
cand.sort((a, b) => a - b);

const rank = (sorted, v) => Math.round((100 * sorted.filter((x) => x < v).length) / sorted.length);
const q = (sorted, p) => sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))];
console.log(`start ${YEAR}. Populations (rating-only OVR): real debut rookies ${YEAR - 2}-${YEAR + 2} (n ${real.length}) median ${q(real, 50)} p90 ${q(real, 90)} | today's generated median ${q(today, 50)} p90 ${q(today, 90)} | candidate median ${q(cand, 50)} p90 ${q(cand, 90)}\n`);
console.log("percentile of the custom player's OVR in: real debut class / today's (v1) class / v2 class");
for (const originId of ["undrafted", "rookie", "topProspect", "generational"]) {
  const cells = [];
  const ovrs = [];
  for (const archetype of Object.keys(ARCHETYPES)) {
    const spec = { ...newSpec({ archetype, origin: originId }), name: "F", age: 19 };
    const card = completeProspectCard(buildCustomPlayer(spec, { seed: "fair", startYear: YEAR }));
    const o = ovr(card); ovrs.push(o);
    cells.push(`${archetype} ${o} (${rank(real, o)}/${rank(today, o)}/${rank(cand, o)})`);
  }
  console.log(`${originId.padEnd(13)} OVR ${Math.min(...ovrs)}-${Math.max(...ovrs)} | ${cells.join(" | ")}`);
}
