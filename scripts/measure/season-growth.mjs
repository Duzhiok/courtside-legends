// B204 Task 6: the whole-season growth feedback and the REAL economy, per build. Not pinned: trust, minutes, role, autonomy and the fragment income are whatever the game gives him.
// The hero is a custom rookie (customPlayer archetypes; the same seeds across the arms that share an archetype), played through real seasons on the real flow:
//   playGame (growth per game, fragments earned from the evidence) -> settleSkills (the awakening evidence, the proficiency) -> the buying policy below -> settleContract + rolloverSeason
//   in the summer (seasonDevelopment's growth and ageing). Nothing is set for him.
// Builds (the arm decides which tree branches a serious player spends on): none (spends nothing: the no-skills baseline) · scorer (paint, mid, three) · playmaker (playmaking) ·
//   defender (defense) · rebounder (rebound) · mixed (all six, cheapest first). none and mixed are the same allround rookies.
// The buying policy (a player who reads the tree): each fragment goes to the build's next node he can ever hold (prepareBlocker); a node whose gate, prerequisite, slot and price he
//   meets is bought the moment it is (unlock, the prepared fragments are part of the price). One target at a time, tier by tier: this is what the fragments are FOR, so the speed
//   is the economy's, not a thrifty player's.
// Modes: auto (the production autopilot, AUTO_STYLE as shipped) · active (asked at the High pace, answering with the autopilot's own read: a player who plays well but does not click wrong).
// Training: `active` is a diligent player and chooses a weekly focus (chooseFocus; every 4 games, the build's own focus, rotating for the all-rounder); `auto` never touches it (the
// automatic path, as growth-career.mjs's AUTO profile), so its OVR growth is the games' own: a floor. SG_TRAIN=0 turns the training off for `active` too.
// SG_PLAYOFFS=1 also plays the playoffs after the 82 games (enterPlayoffs completes the whole league first: several times slower) and records the run and the honours.
// SG_MODE=autodef is the automatic mode with the defense switch on (B216: the player's opt-in).
// Usage: SG_BUILD=playmaker SG_MODE=auto SG_OUT=/tmp/sg node scripts/measure/season-growth.mjs [heroes=6] [seasons=5]      one arm, rows to SG_OUT/<build>-<mode>.json
//        SG_LOAD=/tmp/sg node scripts/measure/season-growth.mjs                                                        the report
import { buySummerBoost, summerBoostBlocker, summerBoostPrice } from "../../js/reborn/summerBoost.js";
import { buyUpkeep, upkeepBlocker, upkeepPrice } from "../../js/reborn/upkeep.js";
import { chooseOffseason } from "../../js/reborn/development.js";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { overall } from "../../js/data/players.js";
import { createRebornFromChoice } from "../../js/ui/reborn/creation.js";
import { newSpec } from "../../js/ui/reborn/customBuilder.js";
import { buildSeason, playGame } from "../../js/reborn/season.js";
import { settleSkills } from "../../js/reborn/skillSettle.js";
import { settleContract, rolloverSeason } from "../../js/reborn/contract.js";
import { autoAnswer } from "../../js/reborn/agency.js";
import { fragmentLedger } from "../../js/reborn/fragments.js";
import { BRANCH_ORDER, SKILL_TREE } from "../../js/data/skillTree.js";
import { canUnlock, ownedTreeSkillIds, prepare, prepareBlocker, treeSkillIds, unlock } from "../../js/reborn/skillTree.js";
import { AWAKENING_RULES, awakenedSkillIds } from "../../js/career/player/signatureAwakening.js";
import { loadoutOf } from "../../js/reborn/loadout.js";
import { levelOf } from "../../js/reborn/proficiency.js";
import { expectedGameScore, roleForTrust } from "../../js/reborn/trust.js";
import { buildOf } from "../../js/reborn/tacticalStatus.js";
import { STANDOUT_MARGIN } from "../../js/reborn/fragments.js";
import { chooseFocus } from "../../js/reborn/training.js";
import { enterPlayoffs, playPlayoffGame } from "../../js/reborn/playoffFlow.js";
import { SKILL_PACKS, canRetainSkill, isLearnableSkill, skillSlotsFull } from "../../js/data/skills.js";
import { ROWS, cardFor, equipNode } from "./lib/s5Hero.mjs";

const HEROES = Number(process.argv[2]) || 6;
const SEASONS = Number(process.argv[3]) || 5;
const HEIGHT = { playmaker: 188, scorer: 193, defender: 200, rebounder: 205, allround: 198, sniper: 196, rimProtector: 210, inside: 208 };
const BUILDS = {
  none: { arch: "allround", branches: [] },
  scorer: { arch: "scorer", branches: ["paint", "mid", "three"] },
  playmaker: { arch: "playmaker", branches: ["playmaking"] },
  defender: { arch: "defender", branches: ["defense"] },
  rebounder: { arch: "rebounder", branches: ["rebound"] },
  mixed: { arch: "allround", branches: BRANCH_ORDER },
  // The twins: the same rookies as the build of the same name, who never spend a fragment (the awakenings still come). build - twin is what the tree's purchases did for that archetype.
  scorer0: { arch: "scorer", branches: [] },
  playmaker0: { arch: "playmaker", branches: [] },
  defender0: { arch: "defender", branches: [] },
  rebounder0: { arch: "rebounder", branches: [] },
  // B219 B: the archetypes the six arms above do not cover, without purchases, so the income can be read for every Build the game itself classifies (tacticalStatus.buildOf).
  sniper0: { arch: "sniper", branches: [] },
  rimProtector0: { arch: "rimProtector", branches: [] },
  inside0: { arch: "inside", branches: [] },
};
// auto = the production automatic mode (autoStyle's defaults: the hero's own moves yes, the defense no); autodef = the same with the player's opt-in to the defense switch (B216).
const AUTO_MODES = { auto: null, autodef: { defense: true } };
const MODES = ["auto", "active"];
const FOCUS = { none: ["shooting", "defense", "playmaking"], scorer: ["shooting"], playmaker: ["playmaking"], defender: ["defense"], rebounder: ["defense"], mixed: ["shooting", "defense", "playmaking"], scorer0: ["shooting"], playmaker0: ["playmaking"], defender0: ["defense"], rebounder0: ["defense"] };
const TRAIN = process.env.SG_TRAIN !== "0";
const PLAYOFFS = process.env.SG_PLAYOFFS === "1";
const START_BALANCE = Number(process.env.SG_START_BAL) || 0;
const UPKEEP = process.env.SG_UPKEEP === "1";   // B234 P1: from 28 the hero takes the Maintenance plan and buys the upkeep each summer (the veteran sink), so the balance in the old years is what a player who uses every exit has left
const SUMMER = process.env.SG_SUMMER === "1";   // B234 B: a player who buys the bigger summer FIRST, as soon as the balance covers its age price (the worst case for crowding out the tree)
const mean = (xs) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : 0);
const isSignature = (id) => !!SKILL_PACKS[id]?.signature && SKILL_PACKS[id]?.kind === "offense";

/** The targets, in the order a player who reads the tree goes for them: tier by tier, branches in the build's own order. */
const targetsOf = (branches) => SKILL_TREE.filter((n) => branches.includes(n.branch)).sort((a, b) => a.tier - b.tier || branches.indexOf(a.branch) - branches.indexOf(b.branch));

/** Spend what is in the ledger (mutates nothing: returns the next state, and what it cost). */
function spend(reborn, year, branches, season, game, log) {
  let cur = reborn;
  for (let guard = 0; guard < 40; guard++) {
    const card = cardFor(cur, year);
    const owned = new Set(ownedTreeSkillIds(cur, card));
    const next = targetsOf(branches).find((n) => !owned.has(n.id) && prepareBlocker(cur, card, n.id) === null);
    if (!next) break;
    const before = fragmentLedger(cur).balance;
    if (canUnlock(cur, card, next.id) === null) {
      cur = unlock(cur, card, next.id, { via: "tree", season: year, game });
      log.bought.push({ id: next.id, tier: next.tier, season, game, via: "tree" });
      log.spent += before - fragmentLedger(cur).balance;
      if (isSignature(next.id)) equipNode(cur, year, next.id);
    } else if (before >= 1) {
      cur = prepare(cur, card, next.id);
      log.spent += 1;
      log.prepared += 1;
    } else break;
  }
  return cur;
}

const optsFor = (cur, mode, trains, week) => (mode in AUTO_MODES
  ? { skillTree: true, activeSkills: true, participation: { getMode: () => "auto" }, autoStyle: AUTO_MODES[mode] }
  : { skillTree: true, activeSkills: true, trainingDone: trains && cur.player.training?.week === week, participation: { getMode: () => "high" }, onTakeover: async ({ context }) => autoAnswer(context, context.playerState?.iq) });

async function playHero(buildName, mode, k) {
  const { arch, branches } = BUILDS[buildName];
  const spec = { ...newSpec({ archetype: arch, origin: process.env.SG_ORIGIN || "rookie", heightCm: HEIGHT[arch] }), name: `SG-${arch}-${k}`, age: 20 };
  let cur = createRebornFromChoice({ seed: `sg-${arch}-${k}`, rows: ROWS, choice: { startYear: 2001, destiny: "custom", spec } });
  if (START_BALANCE) cur.player.fragments = { ...fragmentLedger(cur), balance: START_BALANCE };   // B234: an heir arriving with a legacy fund
  const rows = [];
  const seen = new Set();
  for (let s = 1; s <= SEASONS; s++) {
    const season = { ...buildSeason(cur, ROWS), league: false };
    const year = season.year;
    const ovr0 = overall(cardFor(cur, year));
    const log = { bought: [], spent: 0, prepared: 0, earned: 0, evidence: [], reasons: {}, gaps: [] };
    while (season.index < season.games.length) {
      const balanceBefore = fragmentLedger(cur).balance;
      const week = Math.floor(season.index / 4) + 1;
      const trains = mode === "active" && TRAIN;
      if (trains && cur.player.training?.week !== week) cur = chooseFocus(cur, FOCUS[buildName][(week - 1) % FOCUS[buildName].length], week);
      const opts = optsFor(cur, mode, trains, week);
      const g = await playGame(cur, season, ROWS, opts);
      if (!g) break;
      cur = g.reborn;
      log.earned += fragmentLedger(cur).balance - balanceBefore;
      // B219 B: where the income comes from, and how far each played game's Game Score is from what his role is expected to make (the standout bar is +STANDOUT_MARGIN).
      for (const why of g.report?.fragments?.reasons || []) log.reasons[why] = (log.reasons[why] || 0) + 1;
      const last = (cur.player.seasonLog || []).at(-1);
      if (last && last.min > 0 && !last.po && Number.isFinite(last.gs) && g.report?.roleBefore) log.gaps.push(Math.round((last.gs - expectedGameScore(g.report.roleBefore)) * 10) / 10);
      settleSkills(cur, g.report, cardFor);
      // Skills that arrived by the evidence (an awakening, free) rather than by his purchase: noticed by the set difference.
      for (const id of [...awakenedSkillIds(cur.player.awakening), ...treeSkillIds(cur)]) if (!seen.has(id)) { seen.add(id); if (!log.bought.some((b) => b.id === id)) log.evidence.push({ id, season: s, game: season.index }); }
      if (SUMMER && !fragmentLedger(cur).summerBoost) {
        const age = cardFor(cur, year).age;
        if (summerBoostBlocker(cur, { applies: true, age }) === null) { cur = buySummerBoost(cur, { applies: true, age }); log.spent += summerBoostPrice(age); log.boughtSummer = (log.boughtSummer || 0) + 1; }
      }
      cur = spend(cur, year, branches, s, season.index, log);
    }
    if (UPKEEP) {
      const age = cardFor(cur, year).age;
      if (age >= 28) {
        cur = chooseOffseason(cur, "maintain");
        if (upkeepBlocker(cur, { plan: cur.player.offseasonPlan, age }) === null) { cur = buyUpkeep(cur, { plan: cur.player.offseasonPlan, age }); log.spent += upkeepPrice(age); }
      }
    }
    const po = { status: null, games: 0, round: 0, title: 0, finalsLoss: 0 };
    if (PLAYOFFS) {
      const honorsBefore = (cur.honors || []).length;
      cur = await enterPlayoffs(cur, ROWS, { year });
      po.status = cur.playoffs?.status;
      for (let guard = 0; guard < 40 && cur.playoffs?.status === "active"; guard++) {
        const out = await playPlayoffGame(cur, ROWS, optsFor(cur, mode, false, 0));
        if (!out) break;
        cur = out.reborn;
        settleSkills(cur, out.report, cardFor);
        po.games += 1;
        po.round = Math.max(po.round, out.report.po?.round || out.report.playoffs?.round || 0);
      }
      po.status = cur.playoffs?.status;
      for (const h of (cur.honors || []).slice(honorsBefore)) { if (h.type === "champion") po.title += 1; else po.finalsLoss += 1; }
    }
    const entries = (cur.player.seasonLog || []).filter((e) => e.year === year && e.min > 0 && !e.po);
    const min = entries.reduce((t, e) => t + e.min, 0) || 1;
    const margin = entries.length ? entries.reduce((t, e) => t + ((e.ptsFor ?? 0) - (e.ptsAgainst ?? 0)), 0) / entries.length : 0;
    const per36 = (key) => (entries.reduce((t, e) => t + (e[key] || 0), 0) / min) * 36;
    const card = cardFor(cur, year);
    const xp = loadoutOf(cur.player).xp || {};
    const owned = ownedTreeSkillIds(cur, card);
    rows.push({
      build: buildName, mode, hero: k, season: s, games: entries.length, margin, mpg: min / Math.max(1, entries.length), wins: (cur.player.seasonLog || []).filter((e) => e.year === year && e.won && !e.po).length, po,
      pts: per36("pts"), reb: per36("reb"), ast: per36("ast"), stl: per36("stl"), blk: per36("blk"), tov: per36("tov"),
      trust: cur.player.coachTrust, role: roleForTrust(cur.player.coachTrust), autonomy: cur.player.autonomy ?? 0,
      reasons: log.reasons, gaps: log.gaps, standoutMargin: STANDOUT_MARGIN, kind: buildOf(card), arch: BUILDS[buildName].arch,
      summer: log.boughtSummer || 0, ovr0, ovr1: overall(card), earned: log.earned, spent: log.spent, prepared: log.prepared, balance: fragmentLedger(cur).balance,
      bought: log.bought, evidence: log.evidence, ownedTree: owned.length, ownedAll: [...new Set([...owned, ...awakenedSkillIds(cur.player.awakening)])].length,
      topLevel: Math.max(1, ...Object.values(xp).map((v) => levelOf(v))),
      // B219 C: an awakening whose evidence is complete and whose ratings and body allow it, held back by NOTHING but the full card (the free skill waiting for a slot).
      waitSlots: (cur.player.awakening?.ready || []).map((r) => r.skillId).filter((id) => {
        const rule = AWAKENING_RULES.find((x) => x.skillId === id);
        return rule && skillSlotsFull(card) && isLearnableSkill(id) && rule.abilityMet(card) && canRetainSkill(card, id);
      }),
    });
    const settled = settleContract(cur, { year });
    cur = rolloverSeason(settled.reborn, { year, players: ROWS }).reborn;
  }
  return rows;
}

const TIER = Object.fromEntries(SKILL_TREE.map((n) => [n.id, n.tier]));
function report(rows) {
  const arms = {};
  for (const r of rows) (arms[`${r.build}/${r.mode}`] ||= []).push(r);
  const keys = Object.keys(arms).sort();
  console.log("== season-growth: real seasons, nothing pinned. Per arm and season (mean over heroes).");
  console.log("arm                 s  n  mpg  trust role      auton  win%  marg  pts36 reb36 ast36 stl36 blk36 | ovr0 ovr+  | earned spent  bal  | skills(tree/all) topLv");
  for (const key of keys) {
    for (let s = 1; s <= SEASONS; s++) {
      const rs = arms[key].filter((r) => r.season === s);
      if (!rs.length) continue;
      const m = (k, d = 1, w = 5) => mean(rs.map((r) => r[k])).toFixed(d).padStart(w);
      const win = (100 * mean(rs.map((r) => r.wins / Math.max(1, r.games)))).toFixed(0).padStart(4);
      const roles = {}; for (const r of rs) roles[r.role] = (roles[r.role] || 0) + 1;
      const role = Object.entries(roles).sort((a, b) => b[1] - a[1])[0][0].padEnd(9);
      console.log(`${key.padEnd(19)} ${s}  ${String(rs.length).padStart(2)} ${m("mpg", 1, 4)} ${m("trust", 0, 5)} ${role} ${m("autonomy", 0, 5)} ${win} ${m("margin", 1, 5)}   ${m("pts")} ${m("reb")} ${m("ast")} ${m("stl")} ${m("blk")} | ${m("ovr0", 0, 4)} ${(mean(rs.map((r) => r.ovr1 - r.ovr0))).toFixed(1).padStart(5)} | ${m("earned", 1, 6)} ${m("spent", 1, 5)} ${m("balance", 1, 4)} | ${m("ownedTree", 1, 4)}/${m("ownedAll", 1, 4)} ${m("topLevel", 1, 4)}`);
    }
  }
  console.log("\n== reachability by the end of the last season: share of heroes who hold a node of each tier, and the season each tier first arrived (mean over those who got it)");
  console.log("arm                 T1 by   T2 by   T3 by   | via purchase / via evidence (nodes per hero) | prestudy fragments per hero");
  for (const key of keys) {
    const heroes = [...new Set(arms[key].map((r) => r.hero))];
    const cell = (tier) => {
      const firsts = [];
      for (const h of heroes) {
        const events = arms[key].filter((r) => r.hero === h).flatMap((r) => [...r.bought, ...r.evidence].filter((e) => TIER[e.id] === tier).map(() => r.season));
        if (events.length) firsts.push(Math.min(...events));
      }
      return `${String(Math.round((100 * firsts.length) / heroes.length)).padStart(3)}% s${firsts.length ? mean(firsts).toFixed(1) : " - "}`;
    };
    const bought = mean(heroes.map((h) => arms[key].filter((r) => r.hero === h).reduce((t, r) => t + r.bought.length, 0)));
    const evid = mean(heroes.map((h) => arms[key].filter((r) => r.hero === h).reduce((t, r) => t + r.evidence.length, 0)));
    const prep = mean(heroes.map((h) => arms[key].filter((r) => r.hero === h).reduce((t, r) => t + r.prepared, 0)));
    console.log(`${key.padEnd(19)} ${cell(1)}  ${cell(2)}  ${cell(3)}  | ${bought.toFixed(1).padStart(5)} / ${evid.toFixed(1).padStart(4)}                            | ${prep.toFixed(1)}`);
  }
}

// B219 C: how often is a free awakening stuck behind a full card? (the share of hero-seasons with one waiting, and of heroes still holding one when the run ends)
function stuckReport(rows) {
  const arms = {};
  for (const r of rows) (arms[`${r.build}/${r.mode}`] ||= []).push(r);
  console.log("\n== free awakenings waiting for a slot (evidence done, ratings and body allow it, only the full 7-skill card holds it back)");
  console.log("arm                 hero-seasons with one waiting | heroes holding one at the end | longest wait (seasons) mean");
  for (const key of Object.keys(arms).sort()) {
    const rs = arms[key];
    const heroes = [...new Set(rs.map((r) => r.hero))];
    const last = Math.max(...rs.map((r) => r.season));
    const endHolders = heroes.filter((h) => (rs.find((r) => r.hero === h && r.season === last)?.waitSlots || []).length > 0).length;
    const longest = heroes.map((h) => { let run = 0, best = 0; for (const r of rs.filter((x) => x.hero === h).sort((a, b) => a.season - b.season)) { run = (r.waitSlots || []).length ? run + 1 : 0; best = Math.max(best, run); } return best; });
    const withOne = rs.filter((r) => (r.waitSlots || []).length).length;
    console.log(`${key.padEnd(19)} ${String(withOne).padStart(3)}/${rs.length} (${Math.round((100 * withOne) / rs.length)}%)${" ".repeat(18)}| ${endHolders}/${heroes.length} (${Math.round((100 * endHolders) / heroes.length)}%)${" ".repeat(12)}| ${mean(longest).toFixed(1)}`);
  }
}

if (process.env.SG_LOAD) {
  const rows = [];
  for (const f of readdirSync(process.env.SG_LOAD).filter((n) => n.endsWith(".json"))) rows.push(...JSON.parse(readFileSync(`${process.env.SG_LOAD}/${f}`, "utf8")));
  report(rows);
  stuckReport(rows);
} else {
  const builds = process.env.SG_BUILD ? [process.env.SG_BUILD] : Object.keys(BUILDS);
  const modes = process.env.SG_MODE ? [process.env.SG_MODE] : MODES;
  for (const build of builds) {
    for (const mode of modes) {
      const rows = [];
      for (let k = 0; k < HEROES; k++) rows.push(...(await playHero(build, mode, k)));
      if (process.env.SG_OUT) writeFileSync(`${process.env.SG_OUT}/${build}-${mode}.json`, JSON.stringify(rows));
      else report(rows);
    }
  }
}
