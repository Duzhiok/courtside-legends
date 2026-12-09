// B201 audit (read-only): who really steals the ball and cannot hold the steal skills?
// For every rotation season in roster.json (>= 15 mpg, >= 30 games) the REAL evidence is steals per 36 (spg / mpg * 36). The skills
// (js/data/skills.js SKILL_ATHLETE_GATES + js/career/player/signatureAwakening.js abilityMet) ask for the CARD: steal >= 62 / defense >= 66, and
// speed / athleticism / age gates on top. This lists, per skill, how many real thieves the card turns away and BY WHICH gate, and who they are.
// "Eligible" here is canRetainSkill (the gate the awakening ability check uses), not "awakened": awakening still needs the in-game evidence.
// Usage: node scripts/measure/steal-eligibility.mjs [minStl36=2.0]
import { readFileSync } from "node:fs";
import { seasonToCard } from "../../js/data/players.js";
import { canRetainSkill, unmetAthleticGates } from "../../js/data/skills.js";
import { buildCareerSpanIndex, estimateAge } from "../../js/data/careerArc.js";

const ROWS = JSON.parse(readFileSync(new URL("../../js/data/roster.json", import.meta.url), "utf8")).players;
buildCareerSpanIndex(ROWS);
const MIN_STL36 = Number(process.argv[2]) || 2.0;
const stl36 = (r) => (Number(r.spg) / Number(r.mpg)) * 36;
const rotation = (r) => Number(r.mpg) >= 15 && Number(r.gp) >= 30;

const SKILL_GATE_SPEED = 66; // thief: SKILL_ATHLETE_GATES.thief.minSpeed (js/data/skills.js)
const SKILLS = [
  { id: "thief", ability: (c) => c.steal >= 62 },
  { id: "lockdown", ability: (c) => c.defense >= 66 },
  { id: "glove", ability: (c) => c.steal >= 50 },
];

const thieves = [];
for (const row of ROWS) {
  if (!rotation(row) || !(stl36(row) >= MIN_STL36)) continue;
  const card = seasonToCard(row);
  if (!card) continue;
  card.age = estimateAge(row); // an ESTIMATE (20 + years since his first season in the data); see aging-curves.mjs
  thieves.push({ row, card });
}
console.log(`real thieves: ${thieves.length} rotation seasons with >= ${MIN_STL36} steals/36 (of ${ROWS.filter(rotation).length} rotation seasons)\n`);

for (const { id, ability } of SKILLS) {
  let abilityOk = 0, held = 0;
  const byGate = {};
  const blocked = [];
  for (const t of thieves) {
    if (!ability(t.card)) continue;
    abilityOk += 1;
    if (canRetainSkill(t.card, id)) { held += 1; continue; }
    const gates = unmetAthleticGates(t.card, id).map((g) => g.key);
    const label = gates.join("+") || "identity/other";
    byGate[label] = (byGate[label] || 0) + 1;
    blocked.push({ t, label });
  }
  const noAbility = thieves.length - abilityOk;
  console.log(`${id}: ability met ${abilityOk}/${thieves.length} (card too low for the skill's own bar: ${noAbility}); can hold it ${held}; turned away by body/age ${blocked.length}`);
  console.log(`   by gate: ${Object.entries(byGate).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join(", ") || "none"}`);
  const seen = new Set();
  const top = blocked.sort((a, b) => stl36(b.t.row) - stl36(a.t.row)).filter(({ t }) => (seen.has(t.row.bref) ? false : seen.add(t.row.bref))).slice(0, 8);
  for (const { t, label } of top) {
    console.log(`   ${t.row.name} ${t.row.season} stl/36 ${stl36(t.row).toFixed(1)} steal ${Math.round(t.card.steal)} def ${Math.round(t.card.defense)} spd ${Math.round(t.card.speed)} age ${t.card.age} ${t.row.pos} -> ${label}`);
  }
  if (id === "thief") {
    // How far short is "speed" (the gate that does almost all the turning away), and would a second path (anticipation: high IQ and a high steal card) have a real man to admit?
    const speedOnly = blocked.filter(({ label }) => label === "speed");
    const short = (g) => speedOnly.filter(({ t }) => g(SKILL_GATE_SPEED - t.card.speed)).length;
    console.log(`   speed-only blocks ${speedOnly.length}: 1-3 short ${short((d) => d >= 1 && d <= 3)}, 4-8 short ${short((d) => d >= 4 && d <= 8)}, 9+ short ${short((d) => d >= 9)}`);
    const iqPath = blocked.filter(({ t }) => t.card.iq >= 70 && t.card.steal >= 70);
    console.log(`   of ALL ${blocked.length} turned away: IQ >= 70 and steal >= 70 (an anticipation path would admit): ${iqPath.length}; ${[...new Set(iqPath.map(({ t }) => t.row.name))].slice(0, 8).join(", ")}`);
  }
  console.log("");
}

// ---- generated prospects: the other half of B201 (a fictional rookie has no real record, only a card)
import { generatedProspects } from "../../js/reborn/identity.js";
import { completeProspectCard } from "../../js/data/prospectCard.js";
const cards = [];
for (let n = 0; n < 40; n++) for (const w of generatedProspects(`b201-${n}`, ROWS, 1996)) cards.push(completeProspectCard(w.player));
const withSteal = cards.filter((c) => c.steal >= 62);
const row = (label, xs) => console.log(`   ${label}: ${xs.length}`);
console.log(`generated prospects: ${cards.length} cards (40 classes of 1996)`);
row("steal >= 62 (the thief's ability bar)", withSteal);
row("  ...and can hold thief (speed 66 / athleticism 58)", withSteal.filter((c) => canRetainSkill(c, "thief")));
row("  ...turned away by the body gates", withSteal.filter((c) => !canRetainSkill(c, "thief")));
const slow = withSteal.filter((c) => !canRetainSkill(c, "thief"));
console.log(`   the turned-away: IQ >= 70 ${slow.filter((c) => c.iq >= 70).length}, mean speed ${(slow.reduce((s, c) => s + c.speed, 0) / Math.max(1, slow.length)).toFixed(0)}, positions ${JSON.stringify(slow.reduce((m, c) => ((m[c.pos] = (m[c.pos] || 0) + 1), m), {}))}`);
row("defense >= 66 (lockdown, no body gate)", cards.filter((c) => c.defense >= 66));
// the yardstick for the line above: how common is a steal card >= 62 among REAL rotation players (not only the real thieves)?
const realCards = ROWS.filter(rotation).map((r) => seasonToCard(r)).filter(Boolean);
const realHigh = realCards.filter((c) => c.steal >= 62);
console.log(`   real rotation cards with steal >= 62: ${realHigh.length}/${realCards.length} (${((100 * realHigh.length) / realCards.length).toFixed(0)}%) vs generated ${((100 * withSteal.length) / cards.length).toFixed(0)}%`);
console.log(`   mean card steal: real rotation ${(realCards.reduce((s, c) => s + c.steal, 0) / realCards.length).toFixed(1)}, generated ${(cards.reduce((s, c) => s + c.steal, 0) / cards.length).toFixed(1)}; mean real steals/36 ${(realCards.length ? ROWS.filter(rotation).reduce((s, r) => s + stl36(r), 0) / realCards.length : 0).toFixed(2)}`);
// is the steal gap special, or are generated rookies simply stronger across the card?
import { CUSTOM_ATTRIBUTES } from "../../js/reborn/customPlayer.js";
const mean = (xs, k) => xs.reduce((s, c) => s + (Number.isFinite(c[k]) ? c[k] : 50), 0) / xs.length;
console.log("   attribute: real rotation -> generated (diff)");
console.log("   " + CUSTOM_ATTRIBUTES.map((k) => `${k} ${mean(realCards, k).toFixed(0)}->${mean(cards, k).toFixed(0)} (${(mean(cards, k) - mean(realCards, k)).toFixed(0)})`).join(", "));
