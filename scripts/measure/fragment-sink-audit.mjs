// B219 A: fragment-sink audit (read-only measurement; no production rule changed).
// Reuses season-growth.mjs's real-season flow (custom rookies age 20, Automatic mode, nothing pinned:
// trust/minutes/role/income are whatever the game gives) and its build arms, but records spend PER SINK
// under two buying policies:
//   tree = season-growth's policy (summer boost first when affordable, then every fragment into the
//          build's next tree node: unlock when possible, else prepare 1 at a time). No weekly sinks.
//   max  = a diligent maximal spender: weekly focus chosen every week; each week buys intensive (3) +
//          specialisation/aim (2) + study (2) whenever a legal target exists and the balance covers it;
//          summer boost, legacy jersey (10/season) and career honours bought when available; tree unlocks
//          when possible; preparation only from surplus (balance >= 20, so it cannot starve next week's
//          expiring weekly sinks). Mentor study shares the study slot/cost, so it adds no capacity and
//          is not exercised (it also needs the mentor experiment + an offseason pick).
// Usage: FSA_BUILD=scorer FSA_POLICY=max FSA_OUT=/tmp/fsa node scripts/measure/fragment-sink-audit.mjs [heroes=8] [seasons=5]
//        FSA_LOAD=/tmp/fsa node scripts/measure/fragment-sink-audit.mjs   (the report)
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRebornFromChoice } from "../../js/ui/reborn/creation.js";
import { newSpec } from "../../js/ui/reborn/customBuilder.js";
import { buildSeason, playGame } from "../../js/reborn/season.js";
import { settleSkills } from "../../js/reborn/skillSettle.js";
import { settleContract, rolloverSeason } from "../../js/reborn/contract.js";
import { fragmentLedger, buyIntensive, intensiveBlocker, buySpecialization, specializableSkills, buyLegacyJersey, legacyBlocker, buyUnlock, unlockBlocker } from "../../js/reborn/fragments.js";
import { BRANCH_ORDER, SKILL_TREE } from "../../js/data/skillTree.js";
import { canUnlock, ownedTreeSkillIds, prepare, prepareBlocker, unlock } from "../../js/reborn/skillTree.js";
import { aimable, buyAim } from "../../js/reborn/aim.js";
import { buyStudy, studyBlocker, studyTargets } from "../../js/reborn/study.js";
import { buySummerBoost, summerBoostBlocker, summerBoostPrice } from "../../js/reborn/summerBoost.js";
import { chooseFocus } from "../../js/reborn/training.js";
import { awakenedSkillIds } from "../../js/career/player/signatureAwakening.js";
import { loadoutOf } from "../../js/reborn/loadout.js";
import { levelOf } from "../../js/reborn/proficiency.js";
import { ROWS, cardFor, equipNode } from "./lib/s5Hero.mjs";

const HEROES = Number(process.argv[2]) || 8;
const SEASONS = Number(process.argv[3]) || 5;
const HEIGHT = { playmaker: 188, scorer: 193, defender: 200, rebounder: 205, allround: 198 };
const BUILDS = {
  scorer: { arch: "scorer", branches: ["paint", "mid", "three"], focus: "shooting" },
  playmaker: { arch: "playmaker", branches: ["playmaking"], focus: "playmaking" },
  defender: { arch: "defender", branches: ["defense"], focus: "defense" },
  rebounder: { arch: "rebounder", branches: ["rebound"], focus: "defense" },
  mixed: { arch: "allround", branches: BRANCH_ORDER, focus: "shooting" },
  none: { arch: "allround", branches: [], focus: "shooting" },
};
const SINKS = ["tree", "prep", "intensive", "specialize", "aim", "study", "summer", "legacy", "honours"];
const HONOURS = ["title:reborn", "frame:reborn", "title:awakened", "title:rival", "title:champion"];
const mean = (xs) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : 0);
const targetsOf = (branches) => SKILL_TREE.filter((n) => branches.includes(n.branch)).sort((a, b) => a.tier - b.tier || branches.indexOf(a.branch) - branches.indexOf(b.branch));

async function playHero(buildName, policy, k) {
  const { arch, branches, focus } = BUILDS[buildName];
  const spec = { ...newSpec({ archetype: arch, origin: "rookie", heightCm: HEIGHT[arch] }), name: `SG-${arch}-${k}`, age: 20 };
  let cur = createRebornFromChoice({ seed: `sg-${arch}-${k}`, rows: ROWS, choice: { startYear: 2001, destiny: "custom", spec } });
  const rows = [];
  for (let s = 1; s <= SEASONS; s++) {
    const season = { ...buildSeason(cur, ROWS), league: false };
    const year = season.year;
    const spend = Object.fromEntries(SINKS.map((x) => [x, 0]));
    const buys = Object.fromEntries(SINKS.map((x) => [x, 0]));
    let earned = 0, games = 0;
    const startBalance = fragmentLedger(cur).balance;
    const pay = (sink, next) => { const d = fragmentLedger(cur).balance - fragmentLedger(next).balance; spend[sink] += d; buys[sink] += 1; cur = next; };
    while (season.index < season.games.length) {
      const week = Math.floor(season.index / 4) + 1;
      if (policy === "max" && cur.player.training?.week !== week) {
        try { cur = chooseFocus(cur, focus, week); } catch { /* focus already set */ }
      }
      const opts = { skillTree: true, activeSkills: true, participation: { getMode: () => "auto" }, trainingDone: policy === "max" && cur.player.training?.week === week };
      const g = await playGame(cur, season, ROWS, opts);
      if (!g) break;
      cur = g.reborn;
      games += 1;
      earned += g.report?.fragments?.earned || 0;
      settleSkills(cur, g.report, cardFor);
      const card = cardFor(cur, year);
      const age = card.age;
      if (policy === "max") {
        // Permanent tree unlocks before expiring weekly sinks (a diligent player does not starve the tree).
        for (let guard = 0; guard < 10; guard++) {
          const c2 = cardFor(cur, year);
          const owned = new Set(ownedTreeSkillIds(cur, c2));
          const next = targetsOf(branches).find((n) => !owned.has(n.id) && canUnlock(cur, c2, n.id) === null);
          if (!next) break;
          const before = fragmentLedger(cur).balance;
          cur = unlock(cur, c2, next.id, { via: "tree", season: year, game: season.index });
          spend.tree += before - fragmentLedger(cur).balance; buys.tree += 1;
          equipNode(cur, year, next.id);
        }
        // Weekly expiring sinks; priority rotates by week so attribution is not an artefact of order
        // (income trickles in 0-2 a game, so the first sink in a fixed order would eat everything).
        const weekly = [
          () => { if (intensiveBlocker(cur, week) === null) pay("intensive", buyIntensive(cur, week)); },
          () => {
            const specTarget = specializableSkills(cardFor(cur, year))[0];
            if (specTarget && fragmentLedger(cur).specialWeek !== week && fragmentLedger(cur).balance >= 2) {
              try { pay("specialize", buySpecialization(cur, week, cardFor(cur, year), specTarget.skillId)); } catch { /* blocked */ }
            }
            if (fragmentLedger(cur).specialWeek !== week && fragmentLedger(cur).balance >= 2) {
              const aim = aimable(cur, cardFor(cur, year))[0];
              if (aim) { try { pay("aim", buyAim(cur, week, cardFor(cur, year), aim.skillId)); } catch { /* blocked */ } }
            }
          },
          () => {
            if (fragmentLedger(cur).studyWeek !== week && fragmentLedger(cur).balance >= 2) {
              const t = studyTargets(cur, cardFor(cur, year));
              const target = t.practice[0] || t.learn[0];
              if (target && studyBlocker(cur, week, cardFor(cur, year), target) === null) pay("study", buyStudy(cur, week, cardFor(cur, year), target));
            }
          },
        ];
        for (let i = 0; i < 3; i++) weekly[(week + i) % 3]();
        if (legacyBlocker(cur, year) === null) pay("legacy", buyLegacyJersey(cur, year, { week }).reborn);
        for (const id of HONOURS) if (unlockBlocker(cur, id) === null) pay("honours", buyUnlock(cur, id, year));
      }
      // Summer boost first (season-growth SG_SUMMER policy), both arms.
      if (!fragmentLedger(cur).summerBoost && summerBoostBlocker(cur, { applies: true, age }) === null) {
        const price = summerBoostPrice(age);
        cur = buySummerBoost(cur, { applies: true, age });
        spend.summer += price; buys.summer += 1;
      }
      // Tree: unlock when possible; prepare with every fragment (tree policy) or only surplus (max).
      for (let guard = 0; guard < 40; guard++) {
        const c2 = cardFor(cur, year);
        const owned = new Set(ownedTreeSkillIds(cur, c2));
        const next = targetsOf(branches).find((n) => !owned.has(n.id) && prepareBlocker(cur, c2, n.id) === null);
        if (!next) break;
        if (policy !== "max" && canUnlock(cur, c2, next.id) === null) {
          const before = fragmentLedger(cur).balance;
          cur = unlock(cur, c2, next.id, { via: "tree", season: year, game: season.index });
          spend.tree += before - fragmentLedger(cur).balance; buys.tree += 1;
          equipNode(cur, year, next.id);
        } else if (fragmentLedger(cur).balance >= (policy === "max" ? 20 : 1)) {
          cur = prepare(cur, c2, next.id);
          spend.prep += 1; buys.prep += 1;
        } else break;
      }
    }
    const card = cardFor(cur, year);
    const xp = loadoutOf(cur.player).xp || {};
    const endBalance = fragmentLedger(cur).balance;
    const totalSpend = SINKS.reduce((t, x) => t + spend[x], 0);
    rows.push({
      build: buildName, policy, hero: k, season: s, age: card.age, games, earned, spend, buys,
      startBalance, endBalance, refunds: endBalance - startBalance - earned + totalSpend,
      ownedAll: [...new Set([...ownedTreeSkillIds(cur, card), ...awakenedSkillIds(cur.player.awakening)])].length,
      topLevel: Math.max(1, ...Object.values(xp).map((v) => levelOf(v))),
    });
    const settled = settleContract(cur, { year });
    cur = rolloverSeason(settled.reborn, { year, players: ROWS }).reborn;
  }
  return rows;
}

function report(rows) {
  const arms = {};
  for (const r of rows) (arms[`${r.build}/${r.policy}`] ||= []).push(r);
  console.log("== B219 A fragment-sink audit: mean per hero-season. spend by sink; bal = end-of-season balance");
  console.log(`arm                 s  earn | ${SINKS.map((x) => x.padStart(10)).join("")} | total  bal  skills topLv`);
  for (const key of Object.keys(arms).sort()) {
    for (let s = 1; s <= SEASONS; s++) {
      const rs = arms[key].filter((r) => r.season === s);
      if (!rs.length) continue;
      const m = (f, d = 1, w = 5) => mean(rs.map(f)).toFixed(d).padStart(w);
      console.log(`${key.padEnd(19)} ${s}  ${m((r) => r.earned)} | ${SINKS.map((x) => m((r) => r.spend[x], 1, 10)).join("")} | ${m((r) => SINKS.reduce((t, x) => t + r.spend[x], 0))} ${m((r) => r.endBalance, 0, 4)}  ${m((r) => r.ownedAll)} ${m((r) => r.topLevel)}`);
    }
    const rs = arms[key];
    const heroes = [...new Set(rs.map((r) => r.hero))];
    const last = rs.filter((r) => r.season === SEASONS);
    console.log(`${key.padEnd(19)} ALL earn/season ${mean(rs.map((r) => r.earned)).toFixed(1)} spend/season ${mean(rs.map((r) => SINKS.reduce((t, x) => t + r.spend[x], 0))).toFixed(1)} refunds/season ${mean(rs.map((r) => r.refunds)).toFixed(1)} final balance mean ${mean(last.map((r) => r.endBalance)).toFixed(0)} median ${[...last].sort((a, b) => a.endBalance - b.endBalance)[Math.floor(last.length / 2)].endBalance} (n=${heroes.length} heroes)`);
  }
}

if (process.env.FSA_LOAD) {
  const rows = [];
  for (const f of readdirSync(process.env.FSA_LOAD).filter((n) => n.endsWith(".json"))) rows.push(...JSON.parse(readFileSync(`${process.env.FSA_LOAD}/${f}`, "utf8")));
  report(rows);
} else {
  const build = process.env.FSA_BUILD || "scorer";
  const policy = process.env.FSA_POLICY || "tree";
  const rows = [];
  for (let k = 0; k < HEROES; k++) { rows.push(...(await playHero(build, policy, k))); console.error(`${build}/${policy} hero ${k} done`); }
  if (process.env.FSA_OUT) { mkdirSync(process.env.FSA_OUT, { recursive: true }); writeFileSync(`${process.env.FSA_OUT}/${build}-${policy}.json`, JSON.stringify(rows)); }
  report(rows);
}
