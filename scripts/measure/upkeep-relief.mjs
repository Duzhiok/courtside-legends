// B234 P1, veteran upkeep, measurement: what would a stronger `maintain` hold back? A hero lives a real career (as veteran-career.mjs: an athlete from 24, 30 minutes a night,
// plan `maintain` from 27), and before every rollover the SAME card and log go through developOffseason at several relief shares (read-only). Reports by age band the body
// points held back a summer (what the curve was about to take), the points it would not otherwise have, and the cost-free baseline. Usage: node scripts/measure/upkeep-relief.mjs [seasons=15]
import { readFileSync } from "node:fs";
import { buildCareerSpanIndex } from "../../js/data/careerArc.js";
import { createRebornFromChoice } from "../../js/ui/reborn/creation.js";
import { newSpec } from "../../js/ui/reborn/customBuilder.js";
import { buildPlayerCard } from "../../js/reborn/identity.js";
import { rolloverSeason } from "../../js/reborn/contract.js";
import { MAINTENANCE_RELIEF, chooseOffseason, developOffseason } from "../../js/reborn/development.js";
import { applyGameGrowth } from "../../js/reborn/training.js";

const ROWS = JSON.parse(readFileSync(new URL("../../js/data/roster.json", import.meta.url), "utf8")).players;
buildCareerSpanIndex(ROWS);
const SEASONS = Number(process.argv[2]) || 15;
const RELIEFS = [MAINTENANCE_RELIEF, 0.5, 0.7, 1];
const BANDS = [[27, 29], [30, 32], [33, 35], [36, 40]];
const bandOf = (age) => BANDS.findIndex(([lo, hi]) => age >= lo && age <= hi);
const acc = BANDS.map(() => RELIEFS.map(() => ({ n: 0, held: 0 })));
const ATHLETE = { speed: 88, stamina: 84, paint: 80, rebound: 74, steal: 76, block: 70, defense: 72, strength: 70, scoring: 72, three: 46, mid: 52, pass: 52, iq: 58, clutch: 55 };
const spec = { ...newSpec({ archetype: "allround", origin: "rookie" }), name: "V", age: 24, ...ATHLETE };

let reborn = createRebornFromChoice({ seed: "upkeep", rows: ROWS, choice: { startYear: 2001, destiny: "custom", spec } });
for (let k = 0; k < SEASONS; k += 1) {
  const year = reborn.player.seasonYear;
  let card = buildPlayerCard(reborn.identity, ROWS, { growth: reborn.player.growth, season: year });
  if (card.age >= 27) reborn = chooseOffseason(reborn, "maintain");
  const log = [];
  for (let g = 1; g <= 82; g += 1) {
    log.push({ year, game: g, min: 30, pts: 15, reb: 5, ast: 3, stl: 1, blk: 0.5, gs: 10 });
    reborn = applyGameGrowth(reborn, { year, cards: [card], rows: ROWS, lines: [{ id: card.id, name: card.name, min: 30, score: 10, practice: false }] }).reborn;
    card = buildPlayerCard(reborn.identity, ROWS, { growth: reborn.player.growth, season: year });
  }
  reborn.player.seasonLog = log;
  const b = bandOf(card.age);
  if (b >= 0) RELIEFS.forEach((relief, i) => {
    const r = developOffseason({ card, log, year, plan: reborn.player.offseasonPlan, bank: reborn.player.development?.bank, relief });
    const a = acc[b][i]; a.n += 1; a.held += Object.values(r.held).reduce((s, v) => s + v, 0);
  });
  reborn = rolloverSeason(reborn, { year, players: ROWS }).reborn;
}
console.log(`An athlete from 24 on plan "maintain" from 27, ${SEASONS} seasons. Body points held back per summer at relief share ${RELIEFS.join(" / ")} (the first is today's free one):`);
BANDS.forEach(([lo, hi], b) => console.log(`${`${lo}-${hi}`.padEnd(7)} n=${acc[b][0].n}  ` + RELIEFS.map((r, i) => (acc[b][i].held / Math.max(1, acc[b][i].n)).toFixed(1).padEnd(7)).join("")));
