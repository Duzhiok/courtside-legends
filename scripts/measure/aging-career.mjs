// One hero's OVR from 20 to 38 through the real growth pipeline (awardGrowth every game, carriedDeltas at each rollover, buildPlayerCard with
// aging): "idle" never trains, "trained" plays 30 minutes in all 82 games every season and trains the balanced trio.
// Usage: node scripts/measure/aging-career.mjs [archetype=all_round] [origin=rookie]
import { readFileSync } from "node:fs";
import { overall } from "../../js/data/players.js";
import { buildCareerSpanIndex } from "../../js/data/careerArc.js";
import { createRebornFromChoice } from "../../js/ui/reborn/creation.js";
import { newSpec } from "../../js/ui/reborn/customBuilder.js";
import { buildPlayerCard } from "../../js/reborn/identity.js";
import { awardGrowth } from "../../js/career/playerGrowth.js";
// a custom hero has no next real card, so Reborn carries ALL of his growth (reborn/contract.js growthCarryShare)
import { carriedDeltas } from "../../js/engine/developmentRules.js";
import { AGING_CLASS } from "../../js/reborn/aging.js";

const ROWS = JSON.parse(readFileSync(new URL("../../js/data/roster.json", import.meta.url), "utf8")).players;
buildCareerSpanIndex(ROWS);
const archetype = process.argv[2] || "all_round";
// The finer classes (aging.js) read as the three groups this report has always shown.
const GROUP = { wind: "engine", engine: "engine", legs: "engine", skill: "skill", craft: "craft", mind: "craft", shooting: "craft", body: null };
const origin = process.argv[3] || "rookie";
const reborn = createRebornFromChoice({ seed: "aging", rows: ROWS, choice: { startYear: 2001, destiny: "custom", spec: { ...newSpec({ archetype, origin }), name: "Aging" } } });
const id = reborn.identity;
const trajectory = (trained) => {
  const out = [];
  let entry = null;
  for (let season = id.season; season <= id.season + 18; season += 1) {
    const growth = { [id.bref]: { year: season, xp: 0, levels: 0, deltas: entry ? carriedDeltas(entry, season - 1, 1) : {} } };
    let card = buildPlayerCard(id, ROWS, { growth, season });
    const row = { age: card.age, ovr: overall(card), engine: 0, skill: 0, craft: 0 };
    for (const [attribute, klass] of Object.entries(AGING_CLASS)) {
      const group = GROUP[klass];
      if (group) row[group] += card[attribute] / Object.entries(AGING_CLASS).filter(([, k]) => GROUP[k] === group).length;
    };
    out.push(row);
    entry = growth[id.bref];
    if (trained) {
      const lines = Array.from({ length: 82 }, () => ({ id: card.id, name: card.name, min: 30, score: 8 }));
      const after = awardGrowth({ growth, plans: {}, year: season, players: [card], lines });
      entry = after.growth[id.bref] || entry;
    }
  }
  return out;
};
const idle = trajectory(false), trained = trajectory(true);
console.log(`archetype ${archetype}, origin ${origin}, starts at age ${idle[0].age}`);
console.log("age   idle OVR  trained OVR   (trained) engine skill craft");
idle.forEach((row, i) => console.log(`${String(row.age).padEnd(5)} ${String(row.ovr).padStart(8)} ${String(trained[i].ovr).padStart(11)}   ${trained[i].engine.toFixed(0).padStart(14)} ${trained[i].skill.toFixed(0).padStart(5)} ${trained[i].craft.toFixed(0).padStart(5)}`));
