// Can an athlete become a technician? A 24-year-old built on speed, stamina and the rim plays fifteen seasons through the REAL machinery (per-game growth,
// the summer plan, aging with the per-attribute curves, followRatings), under different choices. Prints OVR and the attributes that matter at 30 / 33 / 36 / 38.
// The season log is the same athletic one every year: what changes between the rows is only what the player CHOSE.
// Usage: node scripts/measure/veteran-career.mjs [seasons=15]
import { readFileSync } from "node:fs";
import { overall } from "../../js/data/players.js";
import { buildCareerSpanIndex } from "../../js/data/careerArc.js";
import { createRebornFromChoice } from "../../js/ui/reborn/creation.js";
import { newSpec } from "../../js/ui/reborn/customBuilder.js";
import { buildPlayerCard } from "../../js/reborn/identity.js";
import { rolloverSeason } from "../../js/reborn/contract.js";
import { chooseOffseason } from "../../js/reborn/development.js";
import { applyGameGrowth } from "../../js/reborn/training.js";

const ROWS = JSON.parse(readFileSync(new URL("../../js/data/roster.json", import.meta.url), "utf8")).players;
buildCareerSpanIndex(ROWS);
const SEASONS = Number(process.argv[2]) || 15;
const ATHLETE = { speed: 88, stamina: 84, paint: 80, rebound: 74, steal: 76, block: 70, defense: 72, strength: 70, scoring: 72, three: 46, mid: 52, pass: 52, iq: 58, clutch: 55 };
const PROFILES = {
  "nothing special, plays AUTO     ": { trains: false },
  "maintenance from 29, AUTO       ": { trains: false, plan: (age) => (age >= 29 ? "maintain" : null) },
  "transition from 29, AUTO        ": { trains: false, plan: (age) => (age >= 29 ? "transition" : null) },
  "transition from 29, trains      ": { trains: true, plan: (age) => (age >= 29 ? "transition" : null) },
  "benched at 31 (never plays)     ": { trains: false, benchedFrom: 31 },
};
function career(profile) {
  const spec = { ...newSpec({ archetype: "allround", origin: "sandbox" }), name: "Athlete", age: 24, heightCm: 198, weightKg: 95 };
  spec.attrs = { ...ATHLETE };
  // The body is as good as it will get (and a 198 cm man's rebounding and blocks are capped by his height); the craft has room, which is what a transition needs.
  spec.ceilings = { ...ATHLETE, scoring: 80, three: 85, mid: 85, pass: 85, iq: 90, clutch: 85 };
  let reborn = createRebornFromChoice({ seed: "veteran", rows: ROWS, choice: { startYear: 2001, destiny: "custom", spec } });
  const rows = [];
  for (let k = 0; k < SEASONS; k += 1) {
    const year = reborn.player.seasonYear;
    let card = buildPlayerCard(reborn.identity, ROWS, { growth: reborn.player.growth, season: year });
    rows.push({ age: card.age, ovr: overall(card), card });
    const benched = profile.benchedFrom && card.age >= profile.benchedFrom;
    const mpg = benched ? 1 : 30;
    reborn.player.training = profile.trains ? { focus: "shooting", week: 1 } : undefined;
    const log = [];
    for (let g = 1; g <= 82; g += 1) {
      const trained = profile.trains && g % 4 === 0;
      const entry = { year, game: g, min: mpg, pts: mpg * 0.5, reb: mpg * 0.2, ast: mpg * 0.06, stl: mpg * 0.04, blk: mpg * 0.03, gs: benched ? 0 : 10, ...(trained ? { trained: true } : {}) };
      log.push(entry);
      reborn = applyGameGrowth(reborn, { year, cards: [card], rows: ROWS, lines: [{ id: card.id, name: card.name, min: entry.min, score: entry.gs, practice: !!trained }] }).reborn;
      card = buildPlayerCard(reborn.identity, ROWS, { growth: reborn.player.growth, season: year });
    }
    reborn.player.seasonLog = log;
    const direction = profile.plan?.(card.age);
    if (direction) reborn = chooseOffseason(reborn, direction);
    reborn = rolloverSeason(reborn, { year, players: ROWS }).reborn;
  }
  return rows;
}
const avg = (card, names) => Math.round(names.reduce((sum, a) => sum + card[a], 0) / names.length);
const BODY = ["speed", "stamina", "rebound", "steal"], CRAFT = ["three", "mid", "pass", "iq"];
console.log("An athlete (speed 88, stamina 84, rim 80; three 46, mid 52, pass 52, iq 58) from age 24 (the oldest a custom hero may start). OVR / body avg (speed, stamina, rebound, steal) / craft avg (three, mid, pass, iq).");
console.log(`${"".padEnd(31)}${[30, 33, 36, 38].map((age) => `age ${age}`.padEnd(15)).join("")}`);
for (const [name, profile] of Object.entries(PROFILES)) {
  const rows = career(profile);
  const at = (age) => rows.find((row) => row.age === age) || rows.at(-1);
  console.log(name + [30, 33, 36, 38].map((age) => { const r = at(age); return `${r.ovr} / ${avg(r.card, BODY)} / ${avg(r.card, CRAFT)}`.padEnd(15); }).join(""));
}
