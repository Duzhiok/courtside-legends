// A hero's whole career through the REAL growth machinery (awardGrowth per game, seasonDevelopment + rolloverSeason each summer, buildPlayerCard with
// aging and followRatings), fed a synthetic season log per profile. Prints OVR by career year against the real-data targets of growth-targets.mjs.
// Usage: node scripts/measure/growth-career.mjs [origin=rookie] [archetype=allround] [seasons=12]
import { readFileSync } from "node:fs";
import { overall } from "../../js/data/players.js";
import { buildCareerSpanIndex } from "../../js/data/careerArc.js";
import { createRebornFromChoice } from "../../js/ui/reborn/creation.js";
import { newSpec } from "../../js/ui/reborn/customBuilder.js";
import { buildPlayerCard } from "../../js/reborn/identity.js";
import { rolloverSeason } from "../../js/reborn/contract.js";
import { applyGameGrowth } from "../../js/reborn/training.js";
import { potentialOvr } from "../../js/ui/reborn/customProfile.js";

const ROWS = JSON.parse(readFileSync(new URL("../../js/data/roster.json", import.meta.url), "utf8")).players;
buildCareerSpanIndex(ROWS);
const origin = process.argv[2] || "rookie", archetype = process.argv[3] || "allround", SEASONS = Number(process.argv[4]) || 12;
const PROFILES = {
  "starter, trains   ": { mpg: 30, gs: 10, trains: true },
  "rotation, trains  ": { mpg: 20, gs: 7, trains: true },
  "bench, trains     ": { mpg: 8, gs: 3, trains: true },
  "never plays       ": { mpg: 1, gs: 0, trains: false },
  "starter, AUTO     ": { mpg: 30, gs: 10, trains: false },   // never touches training: the automatic path
};
function career(profile) {
  let reborn = createRebornFromChoice({ seed: "growth", rows: ROWS, choice: { startYear: 2001, destiny: "custom", spec: { ...newSpec({ archetype, origin }), name: "G", age: 19 } } });
  const out = [];
  let capOvr = null;
  for (let k = 0; k < SEASONS; k += 1) {
    const year = reborn.player.seasonYear;
    let card = buildPlayerCard(reborn.identity, ROWS, { growth: reborn.player.growth, season: year });
    out.push(overall(card));
    capOvr ??= potentialOvr(card);
    reborn.player.training = profile.trains ? { focus: "shooting", week: 1 } : undefined;
    const log = [];
    for (let g = 1; g <= 82; g += 1) {
      const trained = profile.trains && g % 4 === 0;
      const entry = { year, game: g, min: profile.mpg, pts: profile.mpg * 0.5, reb: profile.mpg * 0.17, ast: profile.mpg * 0.11, stl: profile.mpg * 0.033, blk: profile.mpg * 0.02, gs: profile.gs, ...(trained ? { trained: true } : {}) };
      log.push(entry);
      reborn = applyGameGrowth(reborn, { year, cards: [card], rows: ROWS, lines: [{ id: card.id, name: card.name, min: entry.min, score: entry.gs, practice: !!trained }] }).reborn;
      card = buildPlayerCard(reborn.identity, ROWS, { growth: reborn.player.growth, season: year });
    }
    reborn.player.seasonLog = log;
    reborn = rolloverSeason(reborn, { year, players: ROWS }).reborn;
  }
  return { out, capOvr };
}
console.log(`origin ${origin}, ${archetype}, age 19. OVR by career year (1 = first season); "cap" = OVR with every rating at its ceiling.`);
console.log("TARGETS from real rookies who stayed 7+ seasons: mean gain +9..+11 by year 5, best-of-years-2..9 median +17, p90 about +29 (low/mid rookies); +6 / +10 / +21 for high rookies.");
const LATE = SEASONS >= 19;
console.log(`${"profile".padEnd(19)} y1  y3  y5  y7  y9  y12 | gain@5  peak gain | cap${LATE ? "  | y15 y17 y20 (late career)" : ""}`);
for (const [name, profile] of Object.entries(PROFILES)) {
  const { out, capOvr } = career(profile);
  const at = (i) => String(out[Math.min(i, out.length - 1)] ?? "").padStart(3);
  console.log(`${name} ${at(0)} ${at(2)} ${at(4)} ${at(6)} ${at(8)} ${at(11)} | ${String(out[4] - out[0]).padStart(5)}   ${String(Math.max(...out) - out[0]).padStart(8)} | ${capOvr}${LATE ? `  | ${at(14)} ${at(16)} ${at(19)}` : ""}`);
}
