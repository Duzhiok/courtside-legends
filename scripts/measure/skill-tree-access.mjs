// B204 Task 3 audit: which skill-tree nodes can a hero actually get, at the start AND over a whole career? Read-only; changes no rule.
//   A) the starting pool: generated + historical heroes, the seven access states per node (skillAccess).
//   B) careers: 8 custom archetypes x 3 origins grown 12 seasons through the REAL growth machinery (like growth-career.mjs), a greedy buyer
//      who takes every node that is buyable that season (chain order), so a node behind a chain is judged on a hero who walked the chain.
// A node nobody ever reaches is the finding; a node only some builds reach is a specialist skill, which is by design.
// Usage: node scripts/measure/skill-tree-access.mjs [pool=300] [seasons=12]
import { readFileSync } from "node:fs";
import { buildCareerSpanIndex } from "../../js/data/careerArc.js";
import { createRebornFromChoice } from "../../js/ui/reborn/creation.js";
import { newSpec, reduceBuilder } from "../../js/ui/reborn/customBuilder.js";
import { buildPlayerCard, createRebornState } from "../../js/reborn/identity.js";
import { rolloverSeason } from "../../js/reborn/contract.js";
import { applyGameGrowth } from "../../js/reborn/training.js";
import { ARCHETYPES, CUSTOM_ATTRIBUTES } from "../../js/reborn/customPlayer.js";
import { ACCESS, SKILL_TREE, skillAccess } from "../../js/reborn/skillTree.js";

const ROWS = JSON.parse(readFileSync(new URL("../../js/data/roster.json", import.meta.url), "utf8")).players;
buildCareerSpanIndex(ROWS);
const POOL = Number(process.argv[2]) || 300;
const SEASONS = Number(process.argv[3]) || 12;
const HEIGHT = { playmaker: 188, scorer: 193, sniper: 198, defender: 200, rimProtector: 211, rebounder: 205, inside: 205, allround: 198 };
const ORIGIN_IDS = ["rookie", "topProspect", "generational"];
const STATES = [ACCESS.NOW, ACCESS.FUTURE, ACCESS.PREREQUISITE, ACCESS.POTENTIAL, ACCESS.BODY, ACCESS.EXCLUSIVE];
const pct = (n, d) => `${Math.round((100 * n) / d)}%`.padStart(4);

// ---- A) the starting pool ----
const pool = Array.from({ length: POOL }, (_, i) => {
  const r = createRebornState(`ret-${i}`, ROWS);
  return { r, card: buildPlayerCard(r.identity, ROWS, { growth: r.player.growth, season: r.identity.season }) };
});
console.log(`== A) starting pool: ${POOL} heroes (generated + historical), state of each node (percent of heroes)`);
console.log(`${"node".padEnd(22)} ${STATES.map((s) => s.slice(0, 6).padStart(6)).join(" ")}`);
const startRows = SKILL_TREE.map((node) => {
  const counts = Object.fromEntries(STATES.map((s) => [s, 0]));
  for (const { r, card } of pool) counts[skillAccess(r, card, node.id).state] = (counts[skillAccess(r, card, node.id).state] ?? 0) + 1;
  return { node, counts };
});
for (const { node, counts } of startRows) console.log(`T${node.tier} ${node.id.padEnd(19)} ${STATES.map((s) => pct(counts[s], POOL).padStart(6)).join(" ")}`);

// ---- B) careers ----
function career(archetype, origin, spec = { ...newSpec({ archetype, origin, heightCm: HEIGHT[archetype] }), name: "G", age: 19 }) {
  let reborn = createRebornFromChoice({ seed: `acc-${archetype}-${origin}`, rows: ROWS, choice: { startYear: 2001, destiny: "custom", spec } });
  const owned = new Set();
  const first = {};
  const start = {}; // each node's state in season 1 for a hero who owns its chain: the classification the calibration judges
  const lastGaps = {};
  for (let k = 0; k < SEASONS; k += 1) {
    const year = reborn.player.seasonYear;
    let card = buildPlayerCard(reborn.identity, ROWS, { growth: reborn.player.growth, season: year });
    if (k === 0) for (const node of SKILL_TREE) {
      const chain = [];
      for (let up = node.requires; up; up = SKILL_TREE.find((n) => n.id === up)?.requires) chain.push(up);
      start[node.id] = skillAccess(reborn, { ...card, skills: [...(card.skills || []), ...chain] }, node.id).state;
    }
    // the greedy buyer: chain order, so a T2 is judged on a hero who already walked its T1
    for (const node of [...SKILL_TREE].sort((a, b) => a.tier - b.tier)) {
      if (owned.has(node.id)) continue;
      const a = skillAccess(reborn, { ...card, skills: [...(card.skills || []), ...owned] }, node.id);
      if (a.state === ACCESS.NOW) { owned.add(node.id); first[node.id] = k + 1; }
      else lastGaps[node.id] = a;
    }
    reborn.player.training = { focus: "shooting", week: 1 };
    const log = [];
    for (let g = 1; g <= 82; g += 1) {
      const trained = g % 4 === 0;
      log.push({ year, game: g, min: 30, pts: 15, reb: 5, ast: 3, stl: 1, blk: 0.6, gs: 10, ...(trained ? { trained: true } : {}) });
      reborn = applyGameGrowth(reborn, { year, cards: [card], rows: ROWS, lines: [{ id: card.id, name: card.name, min: 30, score: 10, practice: trained }] }).reborn;
      card = buildPlayerCard(reborn.identity, ROWS, { growth: reborn.player.growth, season: year });
    }
    reborn.player.seasonLog = log;
    reborn = rolloverSeason(reborn, { year, players: ROWS }).reborn;
  }
  return { first, start, lastGaps };
}
const careers = [];
for (const archetype of Object.keys(ARCHETYPES)) for (const origin of ORIGIN_IDS) careers.push({ archetype, origin, ...career(archetype, origin) });

console.log(`\n== B) careers: ${careers.length} custom heroes (${Object.keys(ARCHETYPES).length} archetypes x ${ORIGIN_IDS.length} origins), ${SEASONS} seasons, greedy buyer`);
console.log(`${"node".padEnd(22)} ${"reached".padStart(8)}  by which archetypes (best origin) / first career year`);
const verdicts = [];
for (const node of SKILL_TREE) {
  const hit = careers.filter((c) => c.first[node.id]);
  const byArch = {};
  for (const c of hit) byArch[c.archetype] = Math.min(byArch[c.archetype] ?? 99, c.first[node.id]);
  const list = Object.entries(byArch).map(([a, y]) => `${a}@${y}`).join(" ");
  const worst = !hit.length ? Object.entries(careers.reduce((m, c) => { const g = c.lastGaps[node.id]; for (const r of g?.reasons || []) m[`${g.state}:${r.key}${r.need != null ? ` ${r.have}/${r.need}` : ""}`] = (m[`${g.state}:${r.key}${r.need != null ? ` ${r.have}/${r.need}` : ""}`] || 0) + 1; return m; }, {})).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([k, n]) => `${k} (${n})`).join(", ") : "";
  verdicts.push({ node, hit: hit.length, archetypes: Object.keys(byArch).length });
  console.log(`T${node.tier} ${node.id.padEnd(19)} ${`${hit.length}/${careers.length}`.padStart(8)}  ${hit.length ? list : `NEVER. final-season blockers: ${worst}`}`);
}
const never = verdicts.filter((v) => !v.hit);
const narrow = verdicts.filter((v) => v.hit && v.archetypes <= 2);
console.log(`\nnever reached by any of ${careers.length} careers: ${never.map((v) => v.node.id).join(", ") || "none"}`);
console.log(`reached by at most 2 archetypes (specialist skills): ${narrow.map((v) => v.node.id).join(", ") || "none"}`);

// ---- C) tuned builds: what the builder can really make for the skills the stock archetypes never reach ----
// A player who reads the tree and builds FOR a skill (the owner's "Athletic Finisher", a chase-down wing). Built through the builder's own reducer,
// so its budgets and body caps apply: if the builder cannot make the body the tree asks for, that is a rule conflict, not rarity.
const tunedCareers = [];
const TUNED = [
  { name: "Athletic Finisher", archetype: "inside", heightCm: 207, attrs: { speed: 74, strength: 86, stamina: 70, paint: 80, rebound: 66 }, goal: ["bully_step", "mountain_slam", "poster_slam"] },
  { name: "Chase-down wing", archetype: "defender", heightCm: 201, attrs: { speed: 86, stamina: 80, steal: 70, block: 66, defense: 70 }, goal: ["glove", "chase_down_block"] },
  { name: "Open-floor guard", archetype: "scorer", heightCm: 190, attrs: { speed: 88, stamina: 80, steal: 62, scoring: 70, paint: 66 }, goal: ["rim_rush", "giant_stride", "coast_to_coast"] },
  { name: "Mutombo-type anchor", archetype: "rimProtector", heightCm: 218, attrs: { block: 90, strength: 80, paint: 62, rebound: 78 }, goal: ["not_in_my_house"] },
];
console.log("\n== C) tuned builds made with the builder's own reducer (what the player can really make)");
for (const t of TUNED) {
  for (const origin of ORIGIN_IDS) {
    let spec = { ...newSpec({ archetype: t.archetype, origin, heightCm: t.heightCm }), name: "G", age: 19 };
    // The template spends the whole budget, so a player who builds for a body trades: everything he does not need drops to 45 first.
    for (const key of CUSTOM_ATTRIBUTES) if (!(key in t.attrs)) spec = reduceBuilder(spec, { type: "attr", key, value: 45 });
    for (const [key, value] of Object.entries(t.attrs)) spec = reduceBuilder(spec, { type: "attr", key, value });
    const got = Object.keys(t.attrs).map((k) => `${k} ${spec.attrs[k]}/${t.attrs[k]}`).join(" ");
    const made = Object.entries(t.attrs).every(([k, v]) => spec.attrs[k] >= v);
    const c = career(t.archetype, origin, spec);
    tunedCareers.push(c);
    const when = t.goal.map((id) => `${id}@${c.first[id] ?? "never"}`).join(" ");
    console.log(`${t.name.padEnd(20)} ${origin.padEnd(13)} built ${made ? "yes" : "NO "} (${got})  ->  ${when}`);
  }
}

// ---- D) calibration: does the season-1 answer match what careers then did? A node called potential / body that a career later bought is a wrong "no". ----
console.log("\n== D) calibration over all careers (stock + tuned): season-1 state of a node (chain owned) vs whether that career ever bought it");
const all = [...careers, ...tunedCareers];
for (const state of [ACCESS.NOW, ACCESS.FUTURE, ACCESS.POTENTIAL, ACCESS.BODY]) {
  let n = 0;
  let bought = 0;
  for (const c of all) for (const node of SKILL_TREE) if (c.start[node.id] === state) { n += 1; bought += c.first[node.id] ? 1 : 0; }
  console.log(`  ${state.padEnd(10)} ${String(n).padStart(5)} node-careers, later bought: ${n ? pct(bought, n) : "  - "}`);
}
// the wrong "no"s, by node: where the classification and the career disagree
const wrong = {};
for (const c of all) for (const node of SKILL_TREE) if ([ACCESS.POTENTIAL, ACCESS.BODY].includes(c.start[node.id]) && c.first[node.id]) wrong[node.id] = (wrong[node.id] || 0) + 1;
console.log(`  called potential/body at season 1 but bought later, by node: ${Object.entries(wrong).map(([id, n]) => `${id} x${n}`).join(", ") || "none"}`);
