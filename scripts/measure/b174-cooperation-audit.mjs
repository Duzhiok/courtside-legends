// B174 cooperation double-count audit (owner 2026-12-05: read-only audit +
// calibration measurement; do team chemistry, duo chemistry, combo skills
// and coach morale reward the same cooperation more than once? Goal:
// diminishing marginal returns. No parameter changes here.)
//
// Method: every real team-season's top-5-by-OVR starters (same construction
// as b174-chemistry-saturation.mjs). For each lineup, decompose the
// cooperation terms that teamChemistry / lineupFit add, and count how often
// the SAME underlying fact is paid through more than one channel:
//   1. same-franchise (+8) and same-era (+5) inside teamChemistry;
//   2. an active DUO_COMBOS combo: chem bonus here AND direct shot/pass
//      bonuses in js/data/skills.js (skillShotBonus / duoPassBonus paths);
//   3. ballSharingFit: chemDelta into teamChemistry AND fitDelta into
//      lineupFit (both consumed by sim.js shot/openness formulas);
//   4. point-guard organisation: chem term AND lineupFit term;
//   5. position fit: chem term AND lineupFit term (same average, two slopes);
//   6. chemistryMagnet: lineup average term AND extra point-guard term;
//   7. personality.team: chem average AND personalityOnPlay x1.03 per
//      team>80 player.
// Static consumption points (grep-verified 2026-12-10, see
// chemistry-design.md section 10): chem -> steal chance, turnover chance,
// openness, make prob; fit -> openness, make prob; morale -> make prob;
// mood -> make prob. This script measures the input-side stacking only.
//
// Usage: node scripts/measure/b174-cooperation-audit.mjs
// Deterministic: same roster.json prints the same totals (checksum at end).
import { readFileSync } from "node:fs";
import { overall, seasonToCard } from "../../js/data/players.js";
import { teamChemistry, lineupFit } from "../../js/engine/chemistry.js";
import { positionFitScore } from "../../js/data/franchises.js";
import { familyChemistryBonus } from "../../js/data/family.js";
import { ballSharingFit } from "../../js/data/intangibles.js";
import { activeDuoIds } from "../../js/data/skills.js";

const ROWS = JSON.parse(readFileSync(new URL("../../js/data/roster.json", import.meta.url), "utf8")).players;
const avg = (xs) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : 0);
const effPos = (p) => p.playPos || p.pos;
const f1 = (v) => (Math.round(v * 10) / 10).toFixed(1);
const pctOf = (n, d) => `${n}/${d} (${Math.round((n / d) * 100)}%)`;

const startersOf = (code, year) =>
  ROWS.filter((r) => r.team === code && r.season === year)
    .map(seasonToCard)
    .sort((a, b) => overall(b) - overall(a))
    .slice(0, 5);
const teamsOf = (year) => [...new Set(ROWS.filter((r) => r.season === year).map((r) => r.team))].sort();
const allYears = () => [...new Set(ROWS.map((r) => r.season))].sort((a, b) => a - b);

const lineups = [];
for (const year of allYears()) {
  for (const code of teamsOf(year)) {
    const five = startersOf(code, year);
    if (five.length === 5) lineups.push({ year, code, five });
  }
}

let checksum = 0;
const agg = {
  sameTeam: 0, sameEra: 0, bothConst: 0,
  duoLineups: 0, duoChemBonus: [], familyBonus: [],
  ballBoth: 0, ballChem: [], ballFit: [],
  pgChem: 0, pgFitTerm: [],
  posChemTerm: [], posFitTerm: [],
  magnetAvgTerm: [], magnetPgExtra: 0,
  teamFirstPlayers: 0, chemAtCapWithDuo: 0, chemAtCap: 0,
  constShareOfRaw: [],
};
for (const { five } of lineups) {
  const chem = teamChemistry(five);
  const fit = lineupFit(five, null, null);
  checksum = (checksum + chem * 7 + fit * 11) % 1000000007;

  const teams = five.map((p) => p.franchiseId || p.team);
  const maxSame = Math.max(...Object.values(teams.reduce((o, t) => ((o[t] = (o[t] || 0) + 1), o), {})));
  const eras = five.map((p) => Math.floor((p.season || 2000) / 10));
  const maxEra = Math.max(...Object.values(eras.reduce((o, t) => ((o[t] = (o[t] || 0) + 1), o), {})));
  if (maxSame >= 3) agg.sameTeam += 1;
  if (maxEra >= 3) agg.sameEra += 1;
  if (maxSame >= 3 && maxEra >= 3) agg.bothConst += 1;

  const duos = activeDuoIds(five);
  if (duos.length) {
    agg.duoLineups += 1;
    agg.duoChemBonus.push(Math.min(14, 5 + duos.length * 3));
    if (chem >= 95) agg.chemAtCapWithDuo += 1;
  }
  if (chem >= 95) agg.chemAtCap += 1;
  agg.familyBonus.push(familyChemistryBonus(five));

  const ball = ballSharingFit(five, {});
  if (ball.chemDelta !== 0 && ball.fitDelta !== 0) agg.ballBoth += 1;
  agg.ballChem.push(ball.chemDelta);
  agg.ballFit.push(ball.fitDelta);

  const point = five.find((p) => effPos(p) === "PG") || five.find((p) => effPos(p) === "SG");
  const pointOrg = point ? Math.max(point.pass || 0, (point.raw?.apg || 0) * 8) : 0;
  if (point && pointOrg >= 72) {
    agg.pgChem += 1;
    if (((point.intangibles?.chemistryMagnet ?? 50) - 50) * 0.08 !== 0) agg.magnetPgExtra += 1;
  }
  const pg = five.find((p) => effPos(p) === "PG");
  if (pg) agg.pgFitTerm.push((Math.max(pg.pass || 50, (pg.raw?.apg || 0) * 8) - 55) * 0.12);

  const posFit = avg(five.map((p) => positionFitScore(p.pos, p.playPos || p.pos, p)));
  agg.posChemTerm.push((posFit - 80) * 0.15);
  agg.posFitTerm.push((posFit - 70) * 0.28);

  const magnets = avg(five.map((p) => p.intangibles?.chemistryMagnet ?? 50));
  agg.magnetAvgTerm.push((magnets - 50) * 0.22);

  agg.teamFirstPlayers += five.filter((p) => (p.personality?.team ?? 50) > 80).length;
}

const n = lineups.length;
console.log(`---- B174 cooperation double-count audit: ${n} real team-season starter lineups`);
console.log(`1. same-franchise +8 fires: ${pctOf(agg.sameTeam, n)}; same-era +5 fires: ${pctOf(agg.sameEra, n)}; both (+13 constant): ${pctOf(agg.bothConst, n)}`);
console.log(`2. active DUO combo: ${pctOf(agg.duoLineups, n)} of lineups, chem bonus mean +${f1(avg(agg.duoChemBonus))} (on top of the +13 above, and skills.js pays the same combo again in shot/pass bonuses); of duo lineups already at the 95 cap: ${pctOf(agg.chemAtCapWithDuo, agg.duoLineups)}`);
console.log(`   family bonus: nonzero in ${pctOf(agg.familyBonus.filter((x) => x !== 0).length, n)}, mean ${f1(avg(agg.familyBonus))}`);
console.log(`3. ballSharingFit pays both chem and fit in the same lineup: ${pctOf(agg.ballBoth, n)}; mean chemDelta ${f1(avg(agg.ballChem))}, mean fitDelta ${f1(avg(agg.ballFit))}`);
console.log(`4. PG organisation chem term fires: ${pctOf(agg.pgChem, n)}; lineupFit PG term mean ${f1(avg(agg.pgFitTerm))} over ${agg.pgFitTerm.length} lineups with a PG`);
console.log(`5. position-fit term: chem mean ${f1(avg(agg.posChemTerm))}, fit mean ${f1(avg(agg.posFitTerm))} (same average, two slopes, both consumed)`);
console.log(`6. chemistryMagnet lineup term mean ${f1(avg(agg.magnetAvgTerm))}; extra PG-magnet term also fires in ${pctOf(agg.magnetPgExtra, n)}`);
console.log(`7. personality.team>80 players (personalityOnPlay x1.03 each, on top of the chem average): ${agg.teamFirstPlayers} player-slots, ${f1(agg.teamFirstPlayers / n)} per lineup`);
console.log(`   chem at 95 cap overall: ${pctOf(agg.chemAtCap, n)}`);
console.log(`checksum ${checksum}`);
