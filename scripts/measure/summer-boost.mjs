// B234 B, measurement 1: what would a growth multiplier buy in a REAL career summer? A hero lives his career through the real growth machinery
// (as growth-career.mjs does); before every rollover the SAME card and season log go through developOffseason at several multipliers (read-only,
// the save is untouched). Reports by age band: points given, rating steps bought, points stranded by ceilings (unspent), and how much of the
// extra budget turned into steps. Usage: node scripts/measure/summer-boost.mjs [seasons=14] [origin=rookie]
import { readFileSync } from "node:fs";
import { buildCareerSpanIndex } from "../../js/data/careerArc.js";
import { createRebornFromChoice } from "../../js/ui/reborn/creation.js";
import { newSpec } from "../../js/ui/reborn/customBuilder.js";
import { buildPlayerCard } from "../../js/reborn/identity.js";
import { rolloverSeason } from "../../js/reborn/contract.js";
import { applyGameGrowth } from "../../js/reborn/training.js";
import { developOffseason } from "../../js/reborn/development.js";
import { ARCHETYPES } from "../../js/reborn/customPlayer.js";

const ROWS = JSON.parse(readFileSync(new URL("../../js/data/roster.json", import.meta.url), "utf8")).players;
buildCareerSpanIndex(ROWS);
const SEASONS = Number(process.argv[2]) || 14, origin = process.argv[3] || "rookie";
const MULTS = [1, 1.1, 1.2, 1.4];
const BANDS = [[19, 21], [22, 24], [25, 27], [28, 30], [31, 40]];
const bandOf = (age) => BANDS.findIndex(([lo, hi]) => age >= lo && age <= hi);
const acc = BANDS.map(() => MULTS.map(() => ({ n: 0, points: 0, steps: 0, unspent: 0 })));

for (const archetype of Object.keys(ARCHETYPES)) {
  let reborn = createRebornFromChoice({ seed: `sb-${archetype}`, rows: ROWS, choice: { startYear: 2001, destiny: "custom", spec: { ...newSpec({ archetype, origin }), name: "S", age: 19 } } });
  for (let k = 0; k < SEASONS; k += 1) {
    const year = reborn.player.seasonYear;
    let card = buildPlayerCard(reborn.identity, ROWS, { growth: reborn.player.growth, season: year });
    reborn.player.training = { focus: "shooting", week: 1 };
    const log = [];
    for (let g = 1; g <= 82; g += 1) {
      const trained = g % 4 === 0;
      log.push({ year, game: g, min: 28, pts: 14, reb: 5, ast: 3, stl: 1, blk: 0.5, gs: 10, ...(trained ? { trained: true } : {}) });
      reborn = applyGameGrowth(reborn, { year, cards: [card], rows: ROWS, lines: [{ id: card.id, name: card.name, min: 28, score: 10, practice: trained }] }).reborn;
      card = buildPlayerCard(reborn.identity, ROWS, { growth: reborn.player.growth, season: year });
    }
    reborn.player.seasonLog = log;
    const b = bandOf(card.age);
    if (b >= 0) MULTS.forEach((m, i) => {
      const r = developOffseason({ card, log, year, focus: ["shooting"], plan: reborn.player.offseasonPlan, bank: reborn.player.development?.bank, multiplier: m });
      const a = acc[b][i]; a.n += 1; a.points += r.points; a.steps += Object.values(r.deltas).reduce((s, v) => s + v, 0); a.unspent += r.unspent;
    });
    reborn = rolloverSeason(reborn, { year, players: ROWS }).reborn;
  }
}
console.log(`origin ${origin}; ${Object.keys(ARCHETYPES).length} archetypes x ${SEASONS} seasons, a starter who trains. Per summer averages: points given / rating steps bought / points stranded by ceilings.`);
console.log("age band  n    " + MULTS.map((m) => `x${m}`.padEnd(22)).join(""));
BANDS.forEach(([lo, hi], b) => {
  const base = acc[b][0];
  console.log(`${`${lo}-${hi}`.padEnd(9)} ${String(base.n).padEnd(4)} ` + MULTS.map((m, i) => { const a = acc[b][i]; const f = (v) => (v / Math.max(1, a.n)).toFixed(1); return `${f(a.points)}/${f(a.steps)}/${f(a.unspent)}`.padEnd(22); }).join(""));
});
