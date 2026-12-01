// Explain one saved Reborn hero's summer: his season's per-36 production against the typical rotation player, the weights the points follow, and what was bought.
// Usage: node scripts/measure/dev-explain.mjs path/to/reborn.json   (the `reborn` object of a root save)
import { readFileSync } from "node:fs";
import { buildCareerSpanIndex } from "../../js/data/careerArc.js";
import { buildPlayerCard } from "../../js/reborn/identity.js";
import { seasonEvidence, spendWeights, developOffseason } from "../../js/reborn/development.js";
import { focusAttributes } from "../../js/reborn/training.js";

const ROWS = JSON.parse(readFileSync(new URL("../../js/data/roster.json", import.meta.url), "utf8")).players;
buildCareerSpanIndex(ROWS);
const reborn = JSON.parse(readFileSync(process.argv[2], "utf8"));
const year = reborn.player.seasonYear;
const card = buildPlayerCard(reborn.identity, ROWS, { growth: reborn.player.growth, season: year });
const evidence = seasonEvidence(reborn.player.seasonLog, year);
const weights = spendWeights(card, evidence, card.age);
console.log(`${card.name} ${card.pos} age ${card.age}, ${evidence.games} games, ${evidence.mpg.toFixed(1)} mpg, avg game score ${evidence.avgScore.toFixed(1)}`);
console.log("per 36:", Object.entries(evidence.per36).map(([k, v]) => `${k} ${v.toFixed(1)}`).join("  "), "  (typical: pts 16, reb 6, ast 4, stl 1.2, blk 0.8)");
console.log("ratings:", ["scoring", "three", "mid", "paint", "defense", "rebound", "pass", "speed", "strength", "stamina", "iq", "clutch", "steal", "block"].map((a) => `${a} ${card[a]}`).join("  "));
console.log("weights:", Object.entries(weights).sort((a, b) => b[1] - a[1]).map(([a, w]) => `${a} ${(w * 100).toFixed(1)}`).join("  "));
const dev = developOffseason({ card, log: reborn.player.seasonLog, year, focus: reborn.player.training?.focus ? focusAttributes(reborn.player.training.focus) : [] });
console.log("bought:", dev.points, "points ->", JSON.stringify(dev.spent));
