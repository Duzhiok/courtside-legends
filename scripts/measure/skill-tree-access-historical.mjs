// B215 item 2: historical-player multi-season skill-tree eligibility (read-only; changes no rule).
// B204 Task 3 (skill-tree-access.mjs) audited custom Builds only; its part A starting pool mixed historical+fictional
// heroes from one era, unlabelled, season 1 only. This is the historical path, with the SAME yardsticks so the numbers
// compare: skillAccess states, the greedy buyer (tier order, buys every node whose state is `now` that season; fragment
// price and the 7 slots are NOT modelled, exactly as in Task 3 — this measures eligibility, not affordability/loadout),
// 12 seasons, and part D's calibration (season-1 state with the chain owned vs ever bought).
//
// Entry point is the game's own: a historical hero is a bench-pool row (mpg < 12, gp >= 10) of a start era
// (identity.js benchPool / identityForRow), and each later season's card is his REAL card for that season
// (buildPlayerCard; past his real career, his last real card aged). He has no ceilings.
//   H1 census: season-1 access states for EVERY bench-pool hero of every era (exact, no sampling).
//   H2 census: 12 seasons of real cards only, greedy buyer, no growth deltas — what the real career arc alone opens.
//   H3 sample: the full growth machinery (applyGameGrowth 82 games/season + rolloverSeason, the Task 3 part B loop
//      verbatim) on a deterministic OVR-quantile sample per era — what a played historical career reaches.
//   C  reference: Task 3 part B's 24 stock custom careers rerun through the same loop, for the per-hero distribution
//      Task 3 did not print. Its per-node reached counts must match skill-tree-access.mjs part B exactly.
// Usage: node scripts/measure/skill-tree-access-historical.mjs [perEra=24] [seasons=12] [custom=1]
import { readFileSync } from "node:fs";
import { buildCareerSpanIndex } from "../../js/data/careerArc.js";
import { overall } from "../../js/data/players.js";
import { createRebornFromChoice } from "../../js/ui/reborn/creation.js";
import { newSpec } from "../../js/ui/reborn/customBuilder.js";
import { benchPool, buildPlayerCard, createRebornState, identityForRow, REBORN_START_YEARS } from "../../js/reborn/identity.js";
import { rolloverSeason } from "../../js/reborn/contract.js";
import { applyGameGrowth } from "../../js/reborn/training.js";
import { ARCHETYPES } from "../../js/reborn/customPlayer.js";
import { ACCESS, SKILL_TREE, skillAccess } from "../../js/reborn/skillTree.js";

const ROWS = JSON.parse(readFileSync(new URL("../../js/data/roster.json", import.meta.url), "utf8")).players;
buildCareerSpanIndex(ROWS);
const PER_ERA = Number(process.argv[2]) || 24;
const SEASONS = Number(process.argv[3]) || 12;
const WITH_CUSTOM = process.argv[4] !== "0";
const STATES = [ACCESS.OWNED, ACCESS.NOW, ACCESS.FUTURE, ACCESS.PREREQUISITE, ACCESS.POTENTIAL, ACCESS.BODY, ACCESS.EXCLUSIVE];
const PERMANENT = new Set([ACCESS.POTENTIAL, ACCESS.BODY, ACCESS.EXCLUSIVE]);
const TIER_ORDER = [...SKILL_TREE].sort((a, b) => a.tier - b.tier);
const pct = (n, d) => (d ? `${Math.round((100 * n) / d)}%` : "-");
const quant = (sorted, f) => sorted[Math.min(sorted.length - 1, Math.max(0, Math.round(f * (sorted.length - 1))))];
const dist = (values) => {
  const s = [...values].sort((a, b) => a - b);
  return `med ${quant(s, 0.5)} p10 ${quant(s, 0.1)} p90 ${quant(s, 0.9)} min ${s[0]} max ${s[s.length - 1]}`;
};
const chainOf = (node) => {
  const chain = [];
  for (let up = node.requires; up; up = SKILL_TREE.find((n) => n.id === up)?.requires) chain.push(up);
  return chain;
};

// ---- the frame: every bench-pool hero of every start era ----
const eras = REBORN_START_YEARS.map((startYear) => {
  const season = startYear + 1;
  const heroes = benchPool(ROWS, season).map((row) => {
    const identity = identityForRow(row, season);
    const reborn = createRebornState(`hist-${startYear}-${row.bref}`, ROWS, { startYear, identity });
    const card = buildPlayerCard(identity, ROWS, { season });
    const realSeasons = Math.min(SEASONS, ROWS.filter((r) => r.bref === row.bref && Number(r.season) >= season).length);
    return { startYear, season, row, identity, reborn, card, age: card.age, ovr: overall(card), realSeasons };
  });
  return { startYear, season, heroes };
});
const allHeroes = eras.flatMap((e) => e.heroes);
console.log(`B215-2 historical skill-tree eligibility: ${allHeroes.length} bench-pool heroes, ${eras.length} eras, ${SEASONS} seasons, ${SKILL_TREE.length} nodes`);
console.log("\n== H0) frame (exact census of the game's historical entry pool)");
console.log(`${"era".padEnd(6)} ${"n".padStart(4)}  age med (range)     OVR med/p10/p90     real seasons in data (of 12, med)`);
for (const e of eras) {
  const ages = e.heroes.map((h) => h.age).sort((a, b) => a - b);
  const ovrs = e.heroes.map((h) => h.ovr).sort((a, b) => a - b);
  const real = e.heroes.map((h) => h.realSeasons).sort((a, b) => a - b);
  console.log(`${e.startYear} ${String(e.heroes.length).padStart(4)}  ${quant(ages, 0.5)} (${ages[0]}-${ages[ages.length - 1]})`.padEnd(28)
    + `${quant(ovrs, 0.5)}/${quant(ovrs, 0.1)}/${quant(ovrs, 0.9)}`.padEnd(20) + `${quant(real, 0.5)}`);
}

// ---- H1) season-1 states, census ----
for (const h of allHeroes) {
  h.startStates = Object.fromEntries(SKILL_TREE.map((node) => [node.id, skillAccess(h.reborn, h.card, node.id).state]));
  // calibration classification, as Task 3 part D: the node's own state with its chain owned
  h.startOwn = Object.fromEntries(SKILL_TREE.map((node) => [
    node.id,
    skillAccess(h.reborn, { ...h.card, skills: [...(h.card.skills || []), ...chainOf(node)] }, node.id).state,
  ]));
}
console.log("\n== H1) season-1 states per hero (census): nodes by state, distribution over heroes");
for (const e of eras) {
  const line = STATES.map((s) => `${s} ${dist(e.heroes.map((h) => Object.values(h.startStates).filter((v) => v === s).length)).split(" ").slice(0, 2).join(" ")}`).join(" · ");
  console.log(`${e.startYear} (n=${e.heroes.length}): ${line}`);
}
console.log(`\nseason-1 state of each node, pooled census (percent of ${allHeroes.length} heroes)`);
console.log(`${"node".padEnd(22)} ${STATES.map((s) => s.slice(0, 6).padStart(6)).join(" ")}`);
for (const node of SKILL_TREE) {
  const counts = Object.fromEntries(STATES.map((s) => [s, allHeroes.filter((h) => h.startStates[node.id] === s).length]));
  console.log(`T${node.tier} ${node.id.padEnd(19)} ${STATES.map((s) => pct(counts[s], allHeroes.length).padStart(6)).join(" ")}`);
}

// ---- H2) real cards only, 12 seasons, greedy buyer, census ----
function realCardCareer(h) {
  const owned = new Set();
  const first = {};
  const ownEverNow = new Set(); // chain-owned state `now` in some season, bought or not: the eligibility window itself
  let ownSeason12 = {};
  for (let k = 0; k < SEASONS; k += 1) {
    const card = buildPlayerCard(h.identity, ROWS, { season: h.season + k });
    for (const node of SKILL_TREE) {
      const state = skillAccess(h.reborn, { ...card, skills: [...(card.skills || []), ...chainOf(node)] }, node.id).state;
      if (state === ACCESS.NOW || state === ACCESS.OWNED) ownEverNow.add(node.id);
      if (k === SEASONS - 1) ownSeason12[node.id] = state;
    }
    for (const node of TIER_ORDER) {
      if (owned.has(node.id)) continue;
      const a = skillAccess(h.reborn, { ...card, skills: [...(card.skills || []), ...owned] }, node.id);
      if (a.state === ACCESS.NOW) { owned.add(node.id); first[node.id] = k + 1; }
    }
  }
  return { bought: owned, first, ownEverNow, ownSeason12 };
}
for (const h of allHeroes) h.real = realCardCareer(h);
console.log(`\n== H2) real-card arc only (no growth), ${SEASONS} seasons, greedy buyer, census`);
for (const e of eras) {
  const reached = SKILL_TREE.filter((node) => e.heroes.some((h) => h.real.bought.has(node.id))).length;
  console.log(`${e.startYear} (n=${e.heroes.length}): nodes bought per hero ${dist(e.heroes.map((h) => h.real.bought.size))} · nodes reached by anyone ${reached}/${SKILL_TREE.length}`);
}
console.log(`pooled (n=${allHeroes.length}): nodes bought per hero ${dist(allHeroes.map((h) => h.real.bought.size))}`);
for (const [label, test] of [["age <=22", (h) => h.age <= 22], ["age 23-26", (h) => h.age >= 23 && h.age <= 26], ["age 27-30", (h) => h.age >= 27 && h.age <= 30], ["age 31+", (h) => h.age >= 31]]) {
  const group = allHeroes.filter(test);
  console.log(`  ${label.padEnd(10)} n=${String(group.length).padStart(3)} bought ${dist(group.map((h) => h.real.bought.size))}`);
}
// 2016+ bench rows carry two rating scales side by side (OVR 40s and 66-78, see H0 p10 vs median): split them out.
for (const e of eras.filter((x) => x.startYear >= 2016)) {
  for (const [label, test] of [["OVR<55", (h) => h.ovr < 55], ["OVR>=55", (h) => h.ovr >= 55]]) {
    const group = e.heroes.filter(test);
    if (group.length) console.log(`  ${e.startYear} ${label.padEnd(8)} n=${String(group.length).padStart(3)} bought ${dist(group.map((h) => h.real.bought.size))}`);
  }
}
console.log(`\nper node: bought by % of heroes (pooled census; era range), median first season among buyers`);
for (const node of SKILL_TREE) {
  const buyers = allHeroes.filter((h) => h.real.bought.has(node.id));
  const eraPcts = eras.map((e) => Math.round((100 * e.heroes.filter((h) => h.real.bought.has(node.id)).length) / e.heroes.length));
  const firsts = buyers.map((h) => h.real.first[node.id]).sort((a, b) => a - b);
  console.log(`T${node.tier} ${node.id.padEnd(19)} ${pct(buyers.length, allHeroes.length).padStart(4)}  eras ${Math.min(...eraPcts)}-${Math.max(...eraPcts)}%  first-season med ${firsts.length ? quant(firsts, 0.5) : "-"}`);
}
const neverReal = SKILL_TREE.filter((node) => !allHeroes.some((h) => h.real.bought.has(node.id)));
console.log(`never bought on real cards by any of ${allHeroes.length} heroes: ${neverReal.map((n) => n.id).join(", ") || "none"}`);
calibration("H2 real-card census", allHeroes.map((h) => ({ start: h.startOwn, bought: h.real.bought })));
// windows: a node eligible (chain-owned `now`) in season 1 but permanent by season 12, and the reverse
let closed = 0, openedLate = 0, heroNodes = 0;
for (const h of allHeroes) for (const node of SKILL_TREE) {
  heroNodes += 1;
  if (h.startOwn[node.id] === ACCESS.NOW && PERMANENT.has(h.real.ownSeason12[node.id])) closed += 1;
  if (PERMANENT.has(h.startOwn[node.id]) && h.real.ownEverNow.has(node.id)) openedLate += 1;
}
console.log(`eligibility windows over ${heroNodes} hero-nodes: now in season 1 but permanent by season ${SEASONS}: ${closed} (${pct(closed, heroNodes)}); `
  + `permanent in season 1 but now in some later season: ${openedLate} (${pct(openedLate, heroNodes)})`);

// ---- the Task 3 part B career loop, verbatim, for H3 and C ----
function grownCareer(reborn0) {
  let reborn = reborn0;
  const owned = new Set();
  const first = {};
  const start = {};
  for (let k = 0; k < SEASONS; k += 1) {
    const year = reborn.player.seasonYear;
    let card = buildPlayerCard(reborn.identity, ROWS, { growth: reborn.player.growth, season: year });
    if (k === 0) for (const node of SKILL_TREE) {
      start[node.id] = skillAccess(reborn, { ...card, skills: [...(card.skills || []), ...chainOf(node)] }, node.id).state;
    }
    for (const node of TIER_ORDER) {
      if (owned.has(node.id)) continue;
      const a = skillAccess(reborn, { ...card, skills: [...(card.skills || []), ...owned] }, node.id);
      if (a.state === ACCESS.NOW) { owned.add(node.id); first[node.id] = k + 1; }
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
  return { bought: owned, first, start };
}
function calibration(label, careers) {
  console.log(`\ncalibration (${label}): season-1 own state (chain owned) vs ever bought`);
  for (const state of [ACCESS.NOW, ACCESS.FUTURE, ACCESS.POTENTIAL, ACCESS.BODY, ACCESS.EXCLUSIVE]) {
    let n = 0, bought = 0;
    for (const c of careers) for (const node of SKILL_TREE) if (c.start[node.id] === state) { n += 1; bought += c.bought.has(node.id) ? 1 : 0; }
    if (n) console.log(`  ${state.padEnd(10)} ${String(n).padStart(6)} hero-nodes, later bought: ${pct(bought, n)} (${bought})`);
  }
  const wrong = {};
  for (const c of careers) for (const node of SKILL_TREE) {
    if (PERMANENT.has(c.start[node.id]) && c.bought.has(node.id)) wrong[node.id] = (wrong[node.id] || 0) + 1;
  }
  console.log(`  called permanent at season 1 but bought later, by node: ${Object.entries(wrong).sort((a, b) => b[1] - a[1]).map(([id, n]) => `${id} x${n}`).join(", ") || "none"}`);
}

// ---- H3) grown historical careers, OVR-quantile sample per era ----
console.log(`\n== H3) grown historical careers: ${PER_ERA} per era (OVR-quantile sample, extremes included), full growth machinery, greedy buyer`);
const sample = [];
for (const e of eras) {
  const sorted = [...e.heroes].sort((a, b) => a.ovr - b.ovr || String(a.row.bref).localeCompare(String(b.row.bref)));
  const picks = Array.from({ length: Math.min(PER_ERA, sorted.length) }, (_, i) => sorted[Math.round((i * (sorted.length - 1)) / (Math.min(PER_ERA, sorted.length) - 1))]);
  const careers = picks.map((h) => ({ hero: h, ...grownCareer(structuredClone(h.reborn)) }));
  sample.push(...careers);
  const reached = SKILL_TREE.filter((node) => careers.some((c) => c.bought.has(node.id))).length;
  console.log(`${e.startYear} (n=${careers.length}): nodes bought per hero ${dist(careers.map((c) => c.bought.size))} · nodes reached by anyone ${reached}/${SKILL_TREE.length}`
    + ` · same heroes on real cards only: med ${quant(careers.map((c) => c.hero.real.bought.size).sort((a, b) => a - b), 0.5)}`);
}
console.log(`pooled sample (n=${sample.length}): nodes bought per hero ${dist(sample.map((c) => c.bought.size))}`);
console.log(`\nper node: bought by x/${sample.length} sampled grown careers (era range of %)`);
for (const node of SKILL_TREE) {
  const buyers = sample.filter((c) => c.bought.has(node.id));
  const eraPcts = eras.map((e) => {
    const group = sample.filter((c) => c.hero.startYear === e.startYear);
    return Math.round((100 * group.filter((c) => c.bought.has(node.id)).length) / group.length);
  });
  console.log(`T${node.tier} ${node.id.padEnd(19)} ${`${buyers.length}/${sample.length}`.padStart(7)} ${pct(buyers.length, sample.length).padStart(4)}  eras ${Math.min(...eraPcts)}-${Math.max(...eraPcts)}%`);
}
const neverGrown = SKILL_TREE.filter((node) => !sample.some((c) => c.bought.has(node.id)));
console.log(`never bought by any sampled grown career: ${neverGrown.map((n) => n.id).join(", ") || "none"}`);
calibration("H3 grown sample", sample);

// ---- C) custom reference arm (Task 3 part B, same loop/seeds/specs) ----
if (WITH_CUSTOM) {
  const HEIGHT = { playmaker: 188, scorer: 193, sniper: 198, defender: 200, rimProtector: 211, rebounder: 205, inside: 205, allround: 198 };
  const careers = [];
  for (const archetype of Object.keys(ARCHETYPES)) for (const origin of ["rookie", "topProspect", "generational"]) {
    const spec = { ...newSpec({ archetype, origin, heightCm: HEIGHT[archetype] }), name: "G", age: 19 };
    const reborn = createRebornFromChoice({ seed: `acc-${archetype}-${origin}`, rows: ROWS, choice: { startYear: 2001, destiny: "custom", spec } });
    careers.push({ archetype, origin, ...grownCareer(reborn) });
  }
  console.log(`\n== C) custom reference: ${careers.length} stock careers (8 archetypes x 3 origins), same loop`);
  console.log(`nodes bought per hero ${dist(careers.map((c) => c.bought.size))} · total buys ${careers.reduce((s, c) => s + c.bought.size, 0)}`);
  for (const node of SKILL_TREE) {
    console.log(`T${node.tier} ${node.id.padEnd(19)} ${`${careers.filter((c) => c.bought.has(node.id)).length}/${careers.length}`.padStart(7)}`);
  }
  calibration("C custom stock", careers);
}
