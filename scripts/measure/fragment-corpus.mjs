// B233 plan 3, step 1: capture a CORPUS of real Reborn games, so the three fragment rules can be compared offline on the SAME games.
// Nothing here changes a rule or buys anything: heroes play real seasons in the production automatic mode (fragments.js pays them as it does today), and every game's
// evidence is stored: the box line the engine recorded (min, pts, shooting, rebounds, assists, steals, blocks, turnovers, fouls, the shot-zone log, the chances his passes
// made), the game's Game Score and role, the team result, the garbage-time part (`decided`), and what the production rule actually paid (reasons).
// Groups: the 8 custom archetypes (the game's own buildOf classes them), `hist-shooter` (REAL bench players who shoot threes: a generated rookie that shoots first is classed
// a scorer, so a shooter can only be read from history) and `hist-bench` (a seeded draw of the other real bench players, as a control).
// Usage: FC_GROUP=defender FC_OUT=/tmp/fcorp node scripts/measure/fragment-corpus.mjs [heroes=8] [seasons=3]
import { writeFileSync } from "node:fs";
import { createRebornFromChoice } from "../../js/ui/reborn/creation.js";
import { newSpec } from "../../js/ui/reborn/customBuilder.js";
import { buildSeason, playGame } from "../../js/reborn/season.js";
import { benchPool, seasonForStartYear } from "../../js/reborn/identity.js";
import { REBORN_START_YEARS as YEARS } from "../../js/reborn/eras.js";
import { buildOf } from "../../js/reborn/tacticalStatus.js";
import { ROWS, cardFor } from "./lib/s5Hero.mjs";

const HEROES = Number(process.argv[2]) || 8;
const SEASONS = Number(process.argv[3]) || 3;
const GROUP = process.env.FC_GROUP;
const SEED = process.env.FC_SEED || "fc";   // another seed prefix = another set of heroes (the out-of-sample corpus for a frozen rule)
if (!GROUP) throw new Error("FC_GROUP is required (an archetype, hist-shooter or hist-bench)");
const HEIGHT = { playmaker: 188, scorer: 193, defender: 200, rebounder: 205, allround: 198, sniper: 196, rimProtector: 210, inside: 208 };

/** Real bench players who shoot: a third or more of their shots are threes, and they hit them (a shooter by what he did, not by a label). */
function shooters() {
  const out = [];
  for (const year of YEARS) {
    const season = seasonForStartYear(year);
    const picks = benchPool(ROWS, season).filter((r) => r.tpa >= 2 && r.fga > 0 && r.tpa / r.fga >= 0.4 && r.tp >= 0.36 && /^(PG|SG|SF)/.test(r.pos));
    for (const r of picks) out.push({ startYear: year, bref: r.bref });
  }
  return out;
}

function benchControl() {
  const out = [];
  for (const year of YEARS) for (const r of benchPool(ROWS, seasonForStartYear(year)).filter((_, i) => i % 9 === 0)) out.push({ startYear: year, bref: r.bref });
  return out;
}

function heroesOf() {
  // spread across the eras: every nth candidate, not the first ones (which would all be 1986)
  const spread = (xs) => xs.filter((_, i) => i % Math.max(1, Math.floor(xs.length / HEROES)) === 0).slice(0, HEROES);
  if (GROUP === "hist-shooter") return spread(shooters()).map((h, k) => ({ ...h, seed: `${SEED}-shoot-${k}`, destiny: "historical" }));
  if (GROUP === "hist-bench") return spread(benchControl()).map((h, k) => ({ ...h, seed: `${SEED}-bench-${k}`, destiny: "historical" }));
  if (!HEIGHT[GROUP]) throw new Error(`unknown group ${GROUP}`);
  return Array.from({ length: HEROES }, (_, k) => ({ seed: `${SEED}-${GROUP}-${k}`, destiny: "custom", startYear: 2001, archetype: GROUP }));
}

const pick = (line) => ({
  min: line.min, pts: line.pts, reb: line.reb, oreb: line.oreb, ast: line.ast, stl: line.stl, blk: line.blk, tov: line.tov,
  fgm: line.fgm, fga: line.fga, tpm: line.tpm, tpa: line.tpa, ftm: line.ftm, fta: line.fta, pf: line.pf, zones: line.zones ?? null, created: line.created ?? null,
});

async function playHero(h, k) {
  const choice = h.destiny === "custom"
    ? { startYear: h.startYear, destiny: "custom", spec: { ...newSpec({ archetype: h.archetype, origin: "rookie", heightCm: HEIGHT[h.archetype] }), name: `${SEED}-${h.archetype}-${k}`, age: 20 } }
    : { startYear: h.startYear, destiny: "historical", bref: h.bref };
  let cur = createRebornFromChoice({ seed: h.seed, rows: ROWS, choice });
  const games = [];
  for (let s = 1; s <= SEASONS; s++) {
    const season = { ...buildSeason(cur, ROWS), league: false };
    const card = cardFor(cur, season.year);
    const build = buildOf(card);
    while (season.index < season.games.length) {
      const g = await playGame(cur, season, ROWS, { skillTree: true, activeSkills: true, participation: { getMode: () => "auto" } });
      if (!g) break;
      cur = g.reborn;
      const r = g.report;
      if (!r?.line || r.line.min <= 0) continue;   // a DNP pays nothing and judges nothing
      games.push({
        group: GROUP, hero: k, name: cur.identity?.name ?? null, season: s, game: season.index, build, role: r.roleBefore, gs: r.gameScore, won: !!r.won, margin: r.margin ?? null,
        line: pick(r.line), decided: r.decided ?? null, paid: r.fragments?.reasons ?? [], po: !!r.po,
      });
    }
    // the next summer, as the game plays it (growth and ageing): the same flow season-growth.mjs uses
    const { settleContract, rolloverSeason } = await import("../../js/reborn/contract.js");
    const settled = settleContract(cur, { year: season.year });
    cur = rolloverSeason(settled.reborn, { year: season.year, players: ROWS }).reborn;
  }
  return games;
}

const heroes = heroesOf();
const all = [];
for (const [k, h] of heroes.entries()) all.push(...await playHero(h, k));
if (process.env.FC_OUT) writeFileSync(`${process.env.FC_OUT}/${GROUP}.json`, JSON.stringify(all));
console.log(`${GROUP}: ${heroes.length} heroes, ${all.length} played games, paid ${all.filter((g) => g.paid.includes("standout")).length} standout`);
