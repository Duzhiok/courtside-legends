// Steal-skill eligibility audit (READ-ONLY, B201 / Task A): thief, glove, lockdown. Nothing here changes a rule; it only counts.
//   node scripts/measure/steal-skill-paths-audit.mjs
// Two questions kept apart on purpose:
//   "qualifies"  = the skill's own stat bar is met (the rules' own numbers) - the body/age gate may still shut him out;
//   "producer"   = he REALLY takes the ball: his season steals per 36 minutes reach the awakening evidence bar (thief 2.0, lockdown 1.5; fouls are not in the roster, so
//                  lockdown's "<= 3 fouls" half is unchecked and its producer count is an upper bound). A second path only deserves discussion for people who are producers.
// Cards come from the game's own seasonToCard; canRetainSkill / unmetAthleticGates are the game's own rules. Population: 1980+, 40+ games, 15+ mpg.
import { readFileSync } from "node:fs";
import { seasonToCard } from "../../js/data/players.js";
import { canRetainSkill, unmetAthleticGates } from "../../js/data/skills.js";
import { generatedProspects } from "../../js/reborn/identity.js";
import { completeProspectCard } from "../../js/data/prospectCard.js";

const ALL = JSON.parse(readFileSync(new URL("../../js/data/roster.json", import.meta.url), "utf8")).players;
const rows = ALL.filter((r) => r.season >= 1980 && r.gp >= 40 && (r.mpg ?? 0) >= 15);
const seasons = rows.map((r) => ({ r, c: seasonToCard(r), stl36: ((r.spg ?? 0) * 36) / r.mpg }));
const SKILLS = {
  thief: { stat: (c) => c.steal >= 62, label: "steal >= 62 (awakening)", bar: 2.0 },
  glove: { stat: (c) => c.steal >= 50, label: "steal >= 50 (tree gate)", bar: 2.0 },
  lockdown: { stat: (c) => c.defense >= 66, label: "defense >= 66 (awakening)", bar: 1.5 },
};
// Candidate second paths, COUNTED ONLY. Each keeps the age gate; none is proposed here.
const PATHS = {
  "anticipation (steal>=72 & defense>=65, no speed floor)": (c) => c.steal >= 72 && c.defense >= 65,
  "body + technique (200cm+ & defense>=70 & steal>=62)": (c) => c.heightCm >= 200 && c.defense >= 70 && c.steal >= 62,
  "perimeter pressure (defense>=72 & speed>=55 & steal>=62)": (c) => c.defense >= 72 && c.speed >= 55 && c.steal >= 62,
};
const pct = (a, b) => (b ? `${Math.round((a / b) * 100)}%` : "-");
const cls = (c) => (c.heightCm >= 208 ? "208+" : c.heightCm >= 200 ? "200-207" : "<200");
const ageOk = (c, id) => !unmetAthleticGates(c, id).some((g) => g.key === "age");

console.log(`population: ${seasons.length} player-seasons\n`);
console.log("what the rules say today (a slow, ordinary 28-year-old, speed 40 / athleticism 40):");
for (const id of Object.keys(SKILLS)) console.log(`  ${id.padEnd(9)} retained: ${canRetainSkill({ age: 28, speed: 40, steal: 80, defense: 80, athleticism: 40, heightCm: 200, skills: [] }, id)}`);

for (const [id, def] of Object.entries(SKILLS)) {
  const q = seasons.filter(({ c }) => def.stat(c));
  const out = q.filter(({ c }) => !canRetainSkill(c, id));
  const producers = q.filter((s) => s.stl36 >= def.bar);
  const outProducers = producers.filter(({ c }) => !canRetainSkill(c, id));
  const gates = {};
  for (const { c } of out) for (const g of unmetAthleticGates(c, id)) gates[g.key] = (gates[g.key] || 0) + 1;
  console.log(`\n== ${id}: ${def.label}`);
  console.log(`  qualifies ${q.length}; shut out by body/age ${out.length} (${pct(out.length, q.length)}) gates ${JSON.stringify(gates)}`);
  console.log(`  producers (>= ${def.bar} stl/36) ${producers.length}; of them shut out ${outProducers.length} (${pct(outProducers.length, producers.length)})`);
  const by = {};
  for (const s of out) { const k = cls(s.c); by[k] = by[k] || { out: 0, prod: 0 }; by[k].out += 1; if (s.stl36 >= def.bar) by[k].prod += 1; }
  console.log(`  shut out by height class (all / producers): ${Object.entries(by).map(([k, v]) => `${k} ${v.out}/${v.prod}`).join("  ")}`);
  for (const [name, path] of Object.entries(PATHS)) {
    const freed = out.filter(({ c }) => path(c) && ageOk(c, id));
    const freedProd = freed.filter((s) => s.stl36 >= def.bar);
    console.log(`  path ${name}: frees ${String(freed.length).padStart(3)}, ${String(freedProd.length).padStart(3)} are producers (precision ${pct(freedProd.length, freed.length)}, covers ${pct(freedProd.length, outProducers.length)} of the shut-out producers)`);
  }
  const named = outProducers.filter(({ c }) => ageOk(c, id)).sort((a, b) => b.stl36 - a.stl36).slice(0, id === "lockdown" ? 0 : 8);
  for (const { r, c, stl36 } of named) console.log(`    shut out, real producer: ${r.name} ${r.season} ${c.heightCm}cm spg ${r.spg} (${stl36.toFixed(1)}/36) steal ${Math.round(c.steal)} def ${Math.round(c.defense)} speed ${Math.round(c.speed)}`);
}

// The cheapest counterfactual: is it a path problem, or a speed floor that misses by a point or two? Only people the SPEED line alone shuts out (athleticism and age fine).
console.log("\nspeed-floor sweep (counted only): of those shut out by speed alone, how many a lower floor would free, and how many of them are real producers");
for (const [id, base] of [["thief", 66], ["glove", 68]]) {
  const def = SKILLS[id];
  const onlySpeed = seasons.filter(({ c }) => def.stat(c) && !canRetainSkill(c, id) && unmetAthleticGates(c, id).every((g) => g.key === "speed"));
  const prodAll = onlySpeed.filter((s) => s.stl36 >= def.bar).length;
  const line = [base - 2, base - 4, base - 6, base - 10].map((f) => {
    const freed = onlySpeed.filter(({ c }) => c.speed >= f);
    const prod = freed.filter((s) => s.stl36 >= def.bar).length;
    return `floor ${f}: frees ${freed.length} (${prod} producers, ${pct(prod, freed.length)})`;
  });
  console.log(`  ${id} (floor ${base}): speed-only shut out ${onlySpeed.length}, ${prodAll} producers | ${line.join(" | ")}`);
}

// Generated heroes (the fictional prospects) - the same card the game would build.
let n = 0; const keep = { thief: 0, glove: 0, lockdown: 0 }, tall = { n: 0, thief: 0 };
for (let s = 0; s < 40; s += 1) for (const y of [1985, 1996, 2008, 2020]) {
  for (const g of generatedProspects(`gp-${s}`, ALL, y)) {
    const card = completeProspectCard({ ...g.player });
    n += 1; const t = (card.heightCm || 0) >= 208; if (t) tall.n += 1;
    for (const id of Object.keys(keep)) if (SKILLS[id].stat(card) && canRetainSkill(card, id)) { keep[id] += 1; if (t && id === "thief") tall.thief += 1; }
  }
}
console.log(`\ngenerated prospects: ${n} (${tall.n} are 208cm+); stat qualifies AND can keep: ${JSON.stringify(keep)}; 208cm+ thieves ${tall.thief}`);
