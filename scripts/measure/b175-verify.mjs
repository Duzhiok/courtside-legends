// B175 verification: does a real 0 ever reach chemistry.js's
// `p.intangibles?.chemistryMagnet || 50` / `leadership || 50` reads?
// Checks every roster card via the real card build path (cardForRow ->
// attachIntangibles), the generated-prospect path (completeProspectCard,
// the fictional Reborn hero), and compares the `||` read against `??`
// on every card. Run: node scripts/measure/b175-verify.mjs
import { readFileSync } from "node:fs";
import { cardForRow, overall } from "../../js/data/players.js";
import { teamChemistry } from "../../js/engine/chemistry.js";
import { completeProspectCard } from "../../js/data/prospectCard.js";

const roster = JSON.parse(readFileSync("./js/data/roster.json", "utf8"));
const rows = roster.players;
console.log("roster rows:", rows.length);

let noInt = 0;
let zeroChem = 0;
let zeroLead = 0;
let minChem = 999;
let minLead = 999;
let maxChem = -1;
let maxLead = -1;
let orVsNullishDiff = 0;
for (const row of rows) {
  const card = cardForRow(row);
  const it = card.intangibles;
  if (!it) {
    noInt++;
    continue;
  }
  if (it.chemistryMagnet === 0) zeroChem++;
  if (it.leadership === 0) zeroLead++;
  minChem = Math.min(minChem, it.chemistryMagnet ?? 999);
  minLead = Math.min(minLead, it.leadership ?? 999);
  maxChem = Math.max(maxChem, it.chemistryMagnet ?? -1);
  maxLead = Math.max(maxLead, it.leadership ?? -1);
  // The exact read expressions in chemistry.js, || vs ??
  if ((it.chemistryMagnet || 50) !== (it.chemistryMagnet ?? 50)) orVsNullishDiff++;
  if ((it.leadership || 50) !== (it.leadership ?? 50)) orVsNullishDiff++;
}
console.log({ noInt, zeroChem, zeroLead, minChem, minLead, maxChem, maxLead, orVsNullishDiff });

// Generated prospect path (fictional Reborn hero, e.g. the #8 S0 Darius Brooks case)
const prospect = completeProspectCard({
  name: "Darius Brooks",
  pos: "PF",
  scoring: 72,
  defense: 71,
  rebound: 84,
  pass: 55,
  iq: 60,
  three: 40,
  team: "CHI",
});
console.log(
  "prospect intangibles:",
  prospect.intangibles === undefined
    ? "UNDEFINED (no intangibles attached)"
    : JSON.stringify(prospect.intangibles),
);
console.log(
  "prospect read || vs ??:",
  prospect.intangibles?.chemistryMagnet || 50,
  "vs",
  prospect.intangibles?.chemistryMagnet ?? 50,
);

// teamChemistry over real starting fives (S0 method: top-5 by overall per team-season)
const byTeamSeason = new Map();
for (const row of rows) {
  const k = `${row.season}|${row.team}`;
  if (!byTeamSeason.has(k)) byTeamSeason.set(k, []);
  byTeamSeason.get(k).push(row);
}
let fives = 0;
let chemMin = 999;
let chemMax = -1;
for (const rs of byTeamSeason.values()) {
  const cards = rs.map(cardForRow).sort((a, b) => overall(b) - overall(a)).slice(0, 5);
  if (cards.length < 5) continue;
  const c = teamChemistry(cards);
  chemMin = Math.min(chemMin, c);
  chemMax = Math.max(chemMax, c);
  fives++;
}
console.log("starting fives measured:", fives, "chem range:", chemMin, "-", chemMax);
