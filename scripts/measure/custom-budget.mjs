// Where do real rookies sit? The numbers behind the Custom Player budget (docs/implementation/custom-player-design.md).
// Reads the 1996 bench pool (the players a Reborn career competes with) and the generated 1995 rookie class, and prints OVR and
// attribute-sum percentiles. Usage: node scripts/measure/custom-budget.mjs [seed=budget]
import { readFileSync } from "node:fs";
import { benchPool, generatedProspects, seasonForStartYear } from "../../js/reborn/identity.js";
import { seasonToCard, overall } from "../../js/data/players.js";
import { completeProspectCard } from "../../js/data/prospectCard.js";
import { CUSTOM_ATTRIBUTES } from "../../js/reborn/customPlayer.js";

const ROWS = JSON.parse(readFileSync(new URL("../../js/data/roster.json", import.meta.url), "utf8")).players;
const SEED = process.argv[2] || "budget";
const pct = (xs, p) => xs[Math.min(xs.length - 1, Math.floor((p / 100) * xs.length))];
const sum = (card) => CUSTOM_ATTRIBUTES.reduce((s, k) => s + (Number.isFinite(card[k]) ? card[k] : 50), 0);

function report(label, cards) {
  const ovr = cards.map(overall).sort((a, b) => a - b);
  const sums = cards.map(sum).sort((a, b) => a - b);
  console.log(`${label} n=${cards.length}`);
  console.log(`  OVR  p10 ${pct(ovr, 10)}  p25 ${pct(ovr, 25)}  p50 ${pct(ovr, 50)}  p75 ${pct(ovr, 75)}  p90 ${pct(ovr, 90)}  max ${ovr.at(-1)}`);
  console.log(`  SUM  p10 ${pct(sums, 10)}  p25 ${pct(sums, 25)}  p50 ${pct(sums, 50)}  p75 ${pct(sums, 75)}  p90 ${pct(sums, 90)}  max ${sums.at(-1)}`);
}

const season = seasonForStartYear(1996);
report("1996 bench pool", benchPool(ROWS, season).map(seasonToCard));
report("generated 1996 prospects", generatedProspects(SEED, ROWS, 1996).map((w) => completeProspectCard(w.player)));
