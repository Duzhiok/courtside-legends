// Skill Opportunities: which awakening rules can a hero who PLAYS (a starter, trust 85) really earn in a stretch of games? The gate is the rule's own abilityMet() at the start;
// "earned" means the rule's evidence (3 of the last 5 games + a key game) completed within the stretch. Heroes with no minutes earn nothing by definition, so they are not the question.
// Usage: node scripts/measure/skill-reach.mjs [heroes=60] [games=30]   (SR_OFFSET=n starts the hero seeds at n, so shards can run side by side; SR_JSON=1 prints one machine line to add up)
import { readFileSync } from "node:fs";
import { AWAKENING_RULES, createAwakeningState, evidenceFromReport, normalizeAwakeningState, recordGame } from "../../js/career/player/signatureAwakening.js";
import { buildPlayerCard, createRebornState } from "../../js/reborn/identity.js";
import { buildSeason, playGame } from "../../js/reborn/season.js";

const ROWS = JSON.parse(readFileSync(new URL("../../js/data/roster.json", import.meta.url), "utf8")).players;
const HEROES = Number(process.argv[2]) || 60;
const GAMES = Number(process.argv[3]) || 30;
const OFFSET = Number(process.env.SR_OFFSET) || 0;
const ids = AWAKENING_RULES.map((r) => r.skillId);
const tally = Object.fromEntries(ids.map((id) => [id, { gated: 0, earned: 0, nights: 0, keyNights: 0, played: 0 }]));
let played = 0;
for (let h = 0; h < HEROES; h++) {
  const reborn = createRebornState(`sr-${OFFSET + h}`, ROWS);
  reborn.player.coachTrust = 85;
  const season = buildSeason(reborn, ROWS, { league: false });
  const card0 = buildPlayerCard(reborn.identity, ROWS, { growth: reborn.player.growth, season: season.year });
  let state = createAwakeningState();
  const gated = new Set(AWAKENING_RULES.filter((r) => r.abilityMet(card0)).map((r) => r.skillId));
  for (const id of gated) tally[id].gated += 1;
  const earned = new Set();
  for (let g = 0; g < GAMES; g++) {
    const { report } = await playGame(reborn, season, ROWS, {});
    const ev = evidenceFromReport(report);
    if (!(ev.min >= 8)) continue;
    played += 1;
    for (const r of AWAKENING_RULES) { tally[r.skillId].played += 1; if (r.qualifies(ev)) tally[r.skillId].nights += 1; if (r.keyGame(ev)) tally[r.skillId].keyNights += 1; }
    const card = buildPlayerCard(reborn.identity, ROWS, { growth: reborn.player.growth, season: season.year });
    const out = recordGame(state, { evidence: ev, card });
    state = out.state || out.next || state;
    for (const e of out.events || out.awakened || []) earned.add(e.skillId || e);
    for (const a of normalizeAwakeningState(state).awakened) earned.add(a.skillId);
  }
  for (const id of earned) if (gated.has(id)) tally[id].earned += 1;
}
if (process.env.SR_JSON) { console.log(`RESULT ${JSON.stringify({ heroes: HEROES, played, tally })}`); process.exit(0); }
console.log(`${HEROES} starters x ${GAMES} games (${played} games of 8+ minutes)`);
for (const r of AWAKENING_RULES) {
  const t = tally[r.skillId];
  console.log(`  ${r.skillId.padEnd(14)} gate met by ${String(t.gated).padStart(2)}/${HEROES}  earned by ${String(t.earned).padStart(2)} of them  | a qualifying night ${(100 * t.nights / Math.max(1, t.played)).toFixed(1)}%, a key night ${(100 * t.keyNights / Math.max(1, t.played)).toFixed(1)}% of games`);
}
