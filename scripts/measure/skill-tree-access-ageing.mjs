// B215 item 1: what would subtracting body ageing from reachablePoints do? (read-only; changes no rule)
// reachablePoints (js/reborn/skillTree.js) sums developmentBudget(age) to the skill's age limit (cap 33), split across
// the ratings to raise, and deliberately does NOT subtract ageing, because it feeds a hard "no fragments" verdict
// (future vs potential/body). This measures the counterfactual with the SAME yardsticks as B204 Task 3
// (skill-tree-access.mjs part B/C/D) and B215 item 2 (skill-tree-access-historical.mjs H3/C): greedy buyer, 12
// seasons, season-1 own state (chain owned) vs ever bought. Custom stock+tuned (36 careers, Task 3 B+C) and the
// historical OVR-quantile sample (24/era, 168 careers, item 2 H3) are rerun verbatim; the historical season-1 flip
// count is also taken on the full 577-hero census (no careers, flips only).
//
// The deduction, defined from the game's own numbers:
//   gain_i = reachablePoints(card, id, raising) + agingTotal(attr_i, age, horizon)   [agingTotal <= 0]
// i.e. per-attribute: the same budget share as today, minus that attribute's expected decline (js/reborn/aging.js
// classes) over the same horizon reachablePoints already uses (skill age limit, cap 33). The grown card then follows
// atCeilings semantics exactly (never past a ceiling, never below today's rating: the deduction only shrinks the
// upside, it does not push a rating under where it stands today).
//   V0 = production today.  V1 = full-horizon deduction above (judged at the horizon).
//   V2 = peak-net sensitivity: gain_i = max over t in [age, horizon] of (budget(age..t)/|raising| + agingTotal(attr, age, t)),
//        the best net rating reachable at SOME birthday before the limit, since a skill only has to be bought once,
//        at its peak, not held at the horizon. V1 and V2 bracket the design space; neither is production.
// Gross vs net in the real pipeline: developmentBudget is GROSS points. buildPlayerCard ages the base card first
// (ageCard) and applies growth deltas on top, so ageing is NOT netted out of the budget anywhere; developOffseason
// buys rating steps at stepCost with those points and never subtracts decline. The one offset is opt-in: the
// `maintain` summer plan holds back MAINTENANCE_RELIEF (30%) of next season's body-class decline, free. The audit
// harness runs no summer plan (auto), so no relief is assumed here; a production deduction could credit it, which
// would shrink V1's body-class deductions by up to ~30% for maintain choosers only.
// Also still generous in both variants, as today: budget points are treated as rating points 1:1 (stepCost charges
// up to 4 points for an elite step), the whole budget is assumed aimed at this one node, and lines already met today
// are not decayed in the grown card (only the ratings to raise move, exactly as atCeilings does today).
// Usage: node scripts/measure/skill-tree-access-ageing.mjs [perEra=24] [seasons=12]
import { readFileSync } from "node:fs";
import { buildCareerSpanIndex } from "../../js/data/careerArc.js";
import { overall } from "../../js/data/players.js";
import { followRatings } from "../../js/data/prospectCard.js";
import { canRetainSkill, isLearnableSkill, meetsHardGates, retentionGatesFor } from "../../js/data/skills.js";
import { createRebornFromChoice } from "../../js/ui/reborn/creation.js";
import { newSpec, reduceBuilder } from "../../js/ui/reborn/customBuilder.js";
import { benchPool, buildPlayerCard, createRebornState, identityForRow, REBORN_START_YEARS } from "../../js/reborn/identity.js";
import { rolloverSeason } from "../../js/reborn/contract.js";
import { applyGameGrowth } from "../../js/reborn/training.js";
import { AGING_CLASS, agingTotal } from "../../js/reborn/aging.js";
import { developmentBudget } from "../../js/reborn/development.js";
import { ARCHETYPES, CUSTOM_ATTRIBUTES } from "../../js/reborn/customPlayer.js";
import { ACCESS, SKILL_TREE, aimAttributes, gateMet, reachablePoints, skillAccess } from "../../js/reborn/skillTree.js";

const ROWS = JSON.parse(readFileSync(new URL("../../js/data/roster.json", import.meta.url), "utf8")).players;
buildCareerSpanIndex(ROWS);
const PER_ERA = Number(process.argv[2]) || 24;
const SEASONS = Number(process.argv[3]) || 12;
const PERMANENT = new Set([ACCESS.POTENTIAL, ACCESS.BODY, ACCESS.EXCLUSIVE]);
const TIER_ORDER = [...SKILL_TREE].sort((a, b) => a.tier - b.tier);
const pct = (n, d) => (d ? `${Math.round((100 * n) / d)}%` : "-");
const quant = (sorted, f) => sorted[Math.min(sorted.length - 1, Math.max(0, Math.round(f * (sorted.length - 1))))];
const dist = (values, digits = 1) => {
  const s = [...values].sort((a, b) => a - b);
  const fmt = (x) => x.toFixed(digits);
  return `med ${fmt(quant(s, 0.5))} p10 ${fmt(quant(s, 0.1))} p90 ${fmt(quant(s, 0.9))} min ${fmt(s[0])} max ${fmt(s[s.length - 1])}`;
};
const chainOf = (node) => {
  const chain = [];
  for (let up = node.requires; up; up = SKILL_TREE.find((n) => n.id === up)?.requires) chain.push(up);
  return chain;
};

// ---- the counterfactual own-state (ownAccess in skillTree.js, with a per-attribute gain) ----
const horizonOf = (card, skillId) => Math.min(retentionGatesFor(card, skillId).find((g) => g.key === "age")?.need ?? 33, 33);
function gainsFor(card, node, mode) {
  const raising = aimAttributes(card, node.id) || [];
  const age = Math.floor(Number(card?.age) || 26);
  const horizon = horizonOf(card, node.id);
  const share = reachablePoints(card, node.id, raising);
  const gains = {};
  for (const attr of raising) {
    if (mode === "V0") gains[attr] = share;
    else if (mode === "V1") gains[attr] = share + agingTotal(attr, age, horizon);
    else { // V2 peak-net
      let best = 0;
      let budget = 0;
      for (let t = age; t <= horizon; t += 1) {
        best = Math.max(best, budget / Math.max(1, raising.length) + agingTotal(attr, age, t));
        budget += developmentBudget(t);
      }
      gains[attr] = best;
    }
  }
  return { raising, age, horizon, share, gains };
}
function ownState(card, node, mode) {
  const id = node.id;
  if (!isLearnableSkill(id)) return ACCESS.EXCLUSIVE;
  if (!meetsHardGates(card, id)) {
    return retentionGatesFor(card, id).some((g) => g.key === "height" && !g.met) ? ACCESS.BODY : ACCESS.EXCLUSIVE;
  }
  if (gateMet(card, node) && canRetainSkill(card, id)) return ACCESS.NOW;
  const { raising, gains } = gainsFor(card, node, mode);
  const grown = { ...card };
  for (const attr of raising) {
    const have = Number(card?.[attr]);
    if (!Number.isFinite(have)) continue;
    grown[attr] = Math.max(have, Math.min(have + gains[attr], Math.min(99, Number(card?.ceilings?.[attr] ?? 99))));
  }
  followRatings(grown, card);
  if (gateMet(grown, node) && canRetainSkill(grown, id)) return ACCESS.FUTURE;
  const ageUnmet = retentionGatesFor(grown, id).some((g) => g.key === "age" && !g.met);
  return ageUnmet ? ACCESS.BODY : ACCESS.POTENTIAL;
}
// season-1 own states under all three variants (chain owned, the part D classification), plus deduction sizes
function season1(card) {
  const out = { V0: {}, V1: {}, V2: {}, detail: {} };
  for (const node of SKILL_TREE) {
    const chained = { ...card, skills: [...(card.skills || []), ...chainOf(node)] };
    for (const mode of ["V0", "V1", "V2"]) out[mode][node.id] = ownState(chained, node, mode);
    if (out.V0[node.id] === ACCESS.FUTURE) {
      const { raising, age, horizon, share } = gainsFor(chained, node, "V1");
      const deductions = raising.map((a) => -agingTotal(a, age, horizon));
      out.detail[node.id] = {
        age, horizon, raising: raising.length, share,
        meanDeduction: deductions.length ? deductions.reduce((s, x) => s + x, 0) / deductions.length : 0,
        maxDeduction: deductions.length ? Math.max(...deductions) : 0,
      };
    }
  }
  return out;
}

// ---- the Task 3 / item 2 career loop, verbatim (greedy buyer, 82 games, shooting focus, rollover) ----
function grownCareer(reborn0) {
  let reborn = reborn0;
  const owned = new Set();
  const first = {};
  let start = null;
  const snaps = [];
  for (let k = 0; k < SEASONS; k += 1) {
    const year = reborn.player.seasonYear;
    let card = buildPlayerCard(reborn.identity, ROWS, { growth: reborn.player.growth, season: year });
    if (k === 0) start = season1(card);
    if ([0, 4, 8, 11].includes(k)) { // audit-point snapshots: flip rate as the hero ages (nodes not yet bought, chain owned)
      const snap = season1(card);
      const row = { k, age: Math.floor(Number(card.age) || 0), future: 0, flipsV1: 0, flipsV2: 0, flipIdsV1: [], flipIdsV2: [] };
      for (const node of SKILL_TREE) {
        if (owned.has(node.id) || snap.V0[node.id] !== ACCESS.FUTURE) continue;
        row.future += 1;
        if (PERMANENT.has(snap.V1[node.id])) { row.flipsV1 += 1; row.flipIdsV1.push(node.id); }
        if (PERMANENT.has(snap.V2[node.id])) { row.flipsV2 += 1; row.flipIdsV2.push(node.id); }
      }
      snaps.push(row);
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
  return { bought: owned, first, start, snaps };
}

// ---- reporting helpers ----
function report(label, careers) {
  const heroNodes = careers.length * SKILL_TREE.length;
  console.log(`\n== ${label}: ${careers.length} careers x ${SKILL_TREE.length} nodes = ${heroNodes} hero-nodes`);
  for (const mode of ["V0", "V1", "V2"]) {
    const line = [ACCESS.NOW, ACCESS.FUTURE, ACCESS.POTENTIAL, ACCESS.BODY, ACCESS.EXCLUSIVE].map((state) => {
      let n = 0, bought = 0;
      for (const c of careers) for (const node of SKILL_TREE) if (c.start[mode][node.id] === state) { n += 1; bought += c.bought.has(node.id) ? 1 : 0; }
      return `${state} ${n} (bought ${bought}, ${pct(bought, n)})`;
    }).join(" · ");
    console.log(`  ${mode}: ${line}`);
  }
  for (const mode of ["V1", "V2"]) {
    let future = 0, flips = 0, flipBought = 0;
    const to = {};
    const byNode = {};
    const byAge = {};
    const flipBoughtByNode = {};
    for (const c of careers) for (const node of SKILL_TREE) {
      if (c.start.V0[node.id] !== ACCESS.FUTURE) continue;
      future += 1;
      const ageBand = c.start.detail[node.id].age <= 21 ? "<=21" : c.start.detail[node.id].age <= 26 ? "22-26" : c.start.detail[node.id].age <= 30 ? "27-30" : "31+";
      byAge[ageBand] ??= { future: 0, flips: 0, flipBought: 0 };
      byAge[ageBand].future += 1;
      if (PERMANENT.has(c.start[mode][node.id])) {
        flips += 1;
        to[c.start[mode][node.id]] = (to[c.start[mode][node.id]] || 0) + 1;
        byNode[node.id] = (byNode[node.id] || 0) + 1;
        byAge[ageBand].flips += 1;
        if (c.bought.has(node.id)) { flipBought += 1; byAge[ageBand].flipBought += 1; flipBoughtByNode[node.id] = (flipBoughtByNode[node.id] || 0) + 1; }
      }
    }
    console.log(`  ${mode} flips: ${flips}/${future} season-1 future verdicts (${pct(flips, future)}) -> ${Object.entries(to).map(([s, n]) => `${s} ${n}`).join(", ") || "none"}`);
    console.log(`    of the flipped: later bought (false refusals) ${flipBought}/${flips} (${pct(flipBought, flips)}), never bought in ${SEASONS} seasons (correct refusals) ${flips - flipBought}/${flips} (${pct(flips - flipBought, flips)})`);
    console.log(`    flips by node: ${Object.entries(byNode).sort((a, b) => b[1] - a[1]).map(([id, n]) => `${id} x${n}`).join(", ") || "none"}`);
    console.log(`    flips by season-1 age: ${["<=21", "22-26", "27-30", "31+"].filter((b) => byAge[b]).map((band) => `${band} ${byAge[band].flips}/${byAge[band].future} (bought ${byAge[band].flipBought})`).join(" · ")}`);
    console.log(`    false refusals by node: ${Object.entries(flipBoughtByNode).sort((a, b) => b[1] - a[1]).map(([id, n]) => `${id} x${n}`).join(", ") || "none"}`);
    // what share of everything the careers bought would the new refusal have wrongly refused at season 1?
    let boughtTotal = 0, boughtRefused = 0;
    for (const c of careers) for (const node of SKILL_TREE) if (c.bought.has(node.id)) {
      boughtTotal += 1;
      if (PERMANENT.has(c.start[mode][node.id])) boughtRefused += 1;
    }
    console.log(`    season-1 permanent verdicts among all later buys: ${mode} ${boughtRefused}/${boughtTotal} (${pct(boughtRefused, boughtTotal)})`);
  }
  const details = careers.flatMap((c) => Object.values(c.start.detail));
  console.log(`  deduction size over ${details.length} future hero-nodes: reachablePoints/rating ${dist(details.map((d) => d.share))}`);
  console.log(`    mean ageing deduction/rating ${dist(details.map((d) => d.meanDeduction))} · max-attribute deduction ${dist(details.map((d) => d.maxDeduction))}`);
  for (const k of [0, 4, 8, 11]) {
    const rows = careers.map((c) => c.snaps.find((x) => x.k === k)).filter(Boolean);
    if (!rows.length) continue;
    const ages = rows.map((r) => r.age).sort((a, b) => a - b);
    const future = rows.reduce((sum, r) => sum + r.future, 0);
    const f1 = rows.reduce((sum, r) => sum + r.flipsV1, 0);
    const f2 = rows.reduce((sum, r) => sum + r.flipsV2, 0);
    const boughtAfter = (ids) => careers.reduce((sum, c, i) => sum + rows[i][ids].filter((id) => c.first[id] && c.first[id] > k + 1).length, 0);
    console.log(`  audit point season ${k + 1} (age med ${quant(ages, 0.5)}, range ${ages[0]}-${ages[ages.length - 1]}): future ${future}, V1 flips ${f1} (${pct(f1, future)}, bought later ${boughtAfter("flipIdsV1")}), V2 flips ${f2} (${pct(f2, future)}, bought later ${boughtAfter("flipIdsV2")})`);
  }
  console.log(`    deduction as share of reachablePoints ${dist(details.filter((d) => d.share > 0).map((d) => d.meanDeduction / d.share), 2)} · ratings to raise ${dist(details.map((d) => d.raising), 0)} · horizon age ${dist(details.map((d) => d.horizon), 0)}`);
}

// ---- 0) how big is the deduction, in the game's own numbers (horizon 33) ----
console.log(`B215-1 reachablePoints ageing deduction: ${SEASONS}-season greedy-buyer ground truth, V0 today vs V1 full-horizon vs V2 peak-net`);
console.log("\n== 0) the deduction itself: budget to age 33 vs ageing decline by attribute class");
console.log(`${"start age".padEnd(10)} ${"budget".padStart(6)} ${"per rating (1/2/3 to raise)".padStart(28)}  ageing deduction to 33 by class (representative attribute)`);
const CLASS_REP = [["wind", "stamina"], ["engine", "rebound"], ["legs", "speed"], ["skill", "scoring"], ["body", "strength"], ["craft", "pass"], ["mind", "iq"], ["shooting", "three"]];
for (const age of [19, 22, 25, 27, 29, 31]) {
  let budget = 0;
  for (let a = age; a < 33; a += 1) budget += developmentBudget(a);
  const per = [1, 2, 3].map((n) => (budget / n).toFixed(1)).join(" / ");
  const ageing = CLASS_REP.map(([klass, attr]) => `${klass} ${(-agingTotal(attr, age, 33)).toFixed(1)}`).join(" · ");
  console.log(`${String(age).padEnd(10)} ${String(budget).padStart(6)} ${per.padStart(28)}  ${ageing}`);
}
console.log(`ageing classes: ${Object.entries(AGING_CLASS).map(([a, k]) => `${a}=${k}`).join(", ")}`);

// ---- 1) custom careers: Task 3 part B stock + part C tuned, verbatim ----
const HEIGHT = { playmaker: 188, scorer: 193, sniper: 198, defender: 200, rimProtector: 211, rebounder: 205, inside: 205, allround: 198 };
const ORIGIN_IDS = ["rookie", "topProspect", "generational"];
const custom = [];
for (const archetype of Object.keys(ARCHETYPES)) for (const origin of ORIGIN_IDS) {
  const spec = { ...newSpec({ archetype, origin, heightCm: HEIGHT[archetype] }), name: "G", age: 19 };
  const reborn = createRebornFromChoice({ seed: `acc-${archetype}-${origin}`, rows: ROWS, choice: { startYear: 2001, destiny: "custom", spec } });
  custom.push({ label: `${archetype}/${origin}`, ...grownCareer(reborn) });
}
const TUNED = [
  { name: "Athletic Finisher", archetype: "inside", heightCm: 207, attrs: { speed: 74, strength: 86, stamina: 70, paint: 80, rebound: 66 } },
  { name: "Chase-down wing", archetype: "defender", heightCm: 201, attrs: { speed: 86, stamina: 80, steal: 70, block: 66, defense: 70 } },
  { name: "Open-floor guard", archetype: "scorer", heightCm: 190, attrs: { speed: 88, stamina: 80, steal: 62, scoring: 70, paint: 66 } },
  { name: "Mutombo-type anchor", archetype: "rimProtector", heightCm: 218, attrs: { block: 90, strength: 80, paint: 62, rebound: 78 } },
];
for (const t of TUNED) for (const origin of ORIGIN_IDS) {
  let spec = { ...newSpec({ archetype: t.archetype, origin, heightCm: t.heightCm }), name: "G", age: 19 };
  for (const key of CUSTOM_ATTRIBUTES) if (!(key in t.attrs)) spec = reduceBuilder(spec, { type: "attr", key, value: 45 });
  for (const [key, value] of Object.entries(t.attrs)) spec = reduceBuilder(spec, { type: "attr", key, value });
  const reborn = createRebornFromChoice({ seed: `acc-${t.archetype}-${origin}`, rows: ROWS, choice: { startYear: 2001, destiny: "custom", spec } });
  custom.push({ label: `${t.name}/${origin}`, ...grownCareer(reborn) });
}
report("1) custom builds (Task 3 B stock 24 + C tuned 12, age 19)", custom);

// ---- 2) historical: census flips + item 2 H3 sample careers ----
const eras = REBORN_START_YEARS.map((startYear) => {
  const season = startYear + 1;
  const heroes = benchPool(ROWS, season).map((row) => {
    const identity = identityForRow(row, season);
    const reborn = createRebornState(`hist-${startYear}-${row.bref}`, ROWS, { startYear, identity });
    const card = buildPlayerCard(identity, ROWS, { season });
    return { startYear, season, row, identity, reborn, card, ovr: overall(card) };
  });
  return { startYear, season, heroes };
});
const allHeroes = eras.flatMap((e) => e.heroes);
let v0Mismatch = 0;
let v0Owned = 0;
for (const h of allHeroes) {
  h.start = season1(h.card);
  for (const node of SKILL_TREE) {
    const chained = { ...h.card, skills: [...(h.card.skills || []), ...chainOf(node)] };
    const prod = skillAccess(h.reborn, chained, node.id).state;
    if (prod === ACCESS.OWNED) v0Owned += 1; // innate on the real card: production says owned, the own-state says now/future
    else if (prod !== h.start.V0[node.id]) v0Mismatch += 1;
  }
}
console.log(`\n== 2a) historical census season-1 flips (${allHeroes.length} heroes, no careers: flips only)`);
console.log(`  replication check: V0 own-state vs production skillAccess (chain owned), mismatches ${v0Mismatch}/${allHeroes.length * SKILL_TREE.length} (${v0Owned} innate-owned hero-nodes excluded: production owned, own-state now)`);
for (const mode of ["V1", "V2"]) {
  let future = 0, flips = 0;
  const byNode = {};
  for (const h of allHeroes) for (const node of SKILL_TREE) {
    if (h.start.V0[node.id] !== ACCESS.FUTURE) continue;
    future += 1;
    if (PERMANENT.has(h.start[mode][node.id])) { flips += 1; byNode[node.id] = (byNode[node.id] || 0) + 1; }
  }
  console.log(`  ${mode} flips: ${flips}/${future} season-1 future verdicts (${pct(flips, future)}); by node: ${Object.entries(byNode).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([id, n]) => `${id} x${n}`).join(", ") || "none"}`);
}
const sample = [];
for (const e of eras) {
  const sorted = [...e.heroes].sort((a, b) => a.ovr - b.ovr || String(a.row.bref).localeCompare(String(b.row.bref)));
  const picks = Array.from({ length: Math.min(PER_ERA, sorted.length) }, (_, i) => sorted[Math.round((i * (sorted.length - 1)) / (Math.min(PER_ERA, sorted.length) - 1))]);
  for (const h of picks) sample.push({ label: `${e.startYear}/${h.row.bref}`, ...grownCareer(structuredClone(h.reborn)) });
}
report(`2b) historical grown sample (item 2 H3, ${PER_ERA}/era)`, sample);
