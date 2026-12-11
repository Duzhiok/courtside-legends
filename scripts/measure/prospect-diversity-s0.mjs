// B236 Phase 0 (read-only): how different are two generated rookies, compared with two real rookies?
//   R = real debut rookies: a man's FIRST season in roster.json (1986-2024), who really played (>= 20 games, >= 10 mpg). The main yardstick.
//   T = every real rotation season (>= 15 mpg, >= 30 games): the auxiliary one (it mixes ages, so it carries career-stage and survivor bias).
//   G = generated prospects (js/engine/leagueDraft.js generatedProspect, completed by completeProspectCard): the thing under audit.
// Usage: node scripts/measure/prospect-diversity-s0.mjs [classesPerYear=12] [rookieMinGames=20] [rookieMinMpg=10]
import { readFileSync } from "node:fs";
import { seasonToCard } from "../../js/data/players.js";
import { completeProspectCard } from "../../js/data/prospectCard.js";
import { rookieClassForYear, LEGACY_GENERATOR } from "../../js/engine/leagueDraft.js";

const GEN = Number(process.env.GEN) || LEGACY_GENERATOR; // GEN=2: measure the production generator v2 instead of the legacy one
import { report, played } from "./lib/prospectMetrics.mjs";

const ROWS = JSON.parse(readFileSync(new URL("../../js/data/roster.json", import.meta.url), "utf8")).players;
const CLASSES = Number(process.argv[2]) || 12;
const YEARS = [1986, 1996, 2006, 2016, 2024];

// ---------------------------------------------------------------- the three populations
const firstSeason = new Map();
for (const r of ROWS) {
  const s = firstSeason.get(r.bref);
  if (s === undefined || r.season < s) firstSeason.set(r.bref, r.season);
}
const R_GP = Number(process.argv[3]) || 20, R_MPG = Number(process.argv[4]) || 10; // the yardstick's own threshold: argv 3 / 4, to check the conclusions do not hang on it
const rookieRows = ROWS.filter((r) => r.season === firstSeason.get(r.bref) && r.season >= 1986 && r.season <= 2024 && played(r, R_GP, R_MPG));
const R = rookieRows.map((r) => ({ row: r, pos: null, year: r.season, card: seasonToCard(r) })).filter((x) => x.card).map((x) => ({ ...x, pos: x.card.pos })); // the CARD's position (five the game plays with); the roster row only has a coarse SG/SF/C mix
const T = ROWS.filter((r) => played(r, 30, 15)).map((r) => ({ row: r, pos: null, year: r.season, card: seasonToCard(r) })).filter((x) => x.card).map((x) => ({ ...x, pos: x.card.pos }));
const G = [];
for (const year of YEARS) {
  for (let n = 0; n < CLASSES; n++) {
    for (const w of rookieClassForYear(year, { seed: `b236-${n}`, minimumSize: 30, players: [], generator: GEN })) G.push({ year, pos: w.pos, card: completeProspectCard(w.player), potential: w.potential });
  }
}


console.log(`R ${R.length} real debut rookies (1986-2024, >=${R_GP} gp, >=${R_MPG} mpg)   T ${T.length} real rotation seasons   G ${G.length} generated (${YEARS.length} years x ${CLASSES} classes x 30)\n`);
report({ R, T, G, ROWS });
