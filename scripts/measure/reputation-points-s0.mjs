// B115(4) Hall-of-Fame RP S0: what the existing post-game drops +
// promotion settlements actually pay, so RP tiers can be priced from
// real income — all on real code/constants, nothing re-implemented.
//
//   (A) Account-XP income: XP_TABLE constants under three weekly play
//       patterns (casual / regular / grinder) — pure arithmetic, no sim.
//   (B) Reborn seasons: 6 real full seasons (seeds rp-s1..s3 x trust
//       25/80, same harness as endorsement-s0), counting the settlement
//       sources a Reborn season actually pays (season 200 / playoff 150 /
//       championship 500). Per-game XP is NOT paid for Reborn games —
//       app.js only pays per-game XP for quick (+25) / sandbox (+15);
//       story events pay 30 each but are not driven in this harness,
//       reported as 0 with the gap noted.
//   (C) Gold-challenge promotion settlement: title-run gold from the
//       real careerResultReward (rounds 1..5, c.round starts 1 and +1
//       per round won, app.js:5611) + ranked expected gold/game +
//       milestone gold — pure arithmetic over real constants.
//
// Candidate RP rates (measurement inputs, not decisions):
//   RP-A: 1 RP per 10 account XP (every mode counts).
//   RP-B: settlement-only — per-game XP + season/playoff/championship
//         XP + gold-challenge gold + ranked gold/milestone gold, each
//         at 1 RP per 10 units (daily login/task/challenge XP excluded:
//         they are not "赛后掉落与晋级结算").
//   RP-C: Reborn-season slice only (season 200 + playoff 150 +
//         championship 500, /10) — what one Reborn career pays per season.
//
// Usage: node scripts/measure/reputation-points-s0.mjs [seeds...]
// Deterministic: same args print the same totals (checksum at the end).
import { readFileSync } from "node:fs";
import { buildSeason, playGame, REBORN_GAMES_PER_WEEK } from "../../js/reborn/season.js";
import { createRebornState } from "../../js/reborn/identity.js";
import { chooseFocus } from "../../js/reborn/training.js";
import { enterPlayoffs, playPlayoffGame } from "../../js/reborn/playoffFlow.js";
import { xpForLevel } from "../../js/data/accountLevel.js";
import { careerResultReward } from "../../js/engine/careerEconomy.js";

const ROWS = JSON.parse(readFileSync(new URL("../../js/data/roster.json", import.meta.url), "utf8")).players;
const seeds = process.argv.slice(2).length ? process.argv.slice(2) : ["rp-s1", "rp-s2", "rp-s3"];
const TRUSTS = [25, 80];

const avg = (xs) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : 0);
const f1 = (v) => (Math.round(v * 10) / 10).toFixed(1);

// ---- (A) weekly XP under three play patterns (XP_TABLE, accountLevel.js) ----
const XP = {
  login: 10, dailyTask: 20, challenge: 40,
  quick: 25, playground: 15, ranked: 50, myTeamGame: 40, friend: 20,
  season: 200, playoff: 150, championship: 500, rebornLifetime: 800, careerEvent: 30,
};
const PATTERNS = {
  casual: { login: 7, tasks: 14, challenge: 3, quick: 3, ranked: 0, myTeam: 0 },
  regular: { login: 7, tasks: 14, challenge: 7, quick: 3, ranked: 5, myTeam: 0 },
  grinder: { login: 7, tasks: 14, challenge: 7, quick: 5, ranked: 10, myTeam: 10 },
};
function weeklyXp(p) {
  return p.login * XP.login + p.tasks * XP.dailyTask + p.challenge * XP.challenge
    + p.quick * XP.quick + p.ranked * XP.ranked + p.myTeam * XP.myTeamGame;
}
function weeklyGold(p) {
  // Ranked: 40 win / 12 loss (account.js recordRankedResult) -> 26/game at 50%.
  // Milestone: +50 gold per 10 lifetime ranked wins (dailyTasks.js:28).
  const rankedGold = p.ranked * 26;
  const milestoneGold = Math.floor(p.ranked * 0.5 / 10) * 50;
  return { rankedGold, milestoneGold, total: rankedGold + milestoneGold };
}
function weeklyRpB(p) {
  // Settlement-only: per-game XP + ranked gold + milestone gold, 1 RP / 10 units.
  const gameXp = p.quick * XP.quick + p.ranked * XP.ranked + p.myTeam * XP.myTeamGame;
  const g = weeklyGold(p);
  return (gameXp + g.total) / 10;
}
function weeksTo(rpPerWeek, target) {
  return rpPerWeek > 0 ? (target / rpPerWeek).toFixed(1) : "—";
}
function xpToLevel(target) {
  let total = 0;
  for (let l = 1; l < target; l++) total += xpForLevel(l);
  return total;
}

console.log("(A) weekly account-XP income (XP_TABLE constants, no sim)");
for (const [name, p] of Object.entries(PATTERNS)) {
  const xp = weeklyXp(p);
  const g = weeklyGold(p);
  const rpA = xp / 10;
  const rpB = weeklyRpB(p);
  console.log(`  ${name}: XP/week ${xp} (login ${p.login * XP.login} + tasks ${p.tasks * XP.dailyTask} + challenge ${p.challenge * XP.challenge} + games ${p.quick * XP.quick + p.ranked * XP.ranked + p.myTeam * XP.myTeamGame}) | gold/week ¤${g.total} (ranked ¤${g.rankedGold} + milestone ¤${g.milestoneGold}) | RP-A/week ${f1(rpA)} | RP-B/week ${f1(rpB)} | weeks to 100/300/1000 RP: A ${weeksTo(rpA, 100)}/${weeksTo(rpA, 300)}/${weeksTo(rpA, 1000)}, B ${weeksTo(rpB, 100)}/${weeksTo(rpB, 300)}/${weeksTo(rpB, 1000)}`);
}
console.log(`  level curve (xpForLevel sums): Lv.10 needs ${xpToLevel(10).toLocaleString("en-US")} total XP, Lv.25 ${xpToLevel(25).toLocaleString("en-US")}, Lv.50 ${xpToLevel(50).toLocaleString("en-US")}, Lv.75 ${xpToLevel(75).toLocaleString("en-US")}, Lv.100 ${xpToLevel(100).toLocaleString("en-US")}`);
console.log(`  at RP-A (1 RP / 10 XP): Lv.50 account = ${f1(xpToLevel(50) / 10)} RP, Lv.100 = ${f1(xpToLevel(100) / 10)} RP — the level track already pays Hall-of-Fame titles at Lv.50/75/100 (accountLevel.js TITLE_TABLE)`);

// ---- (B) real Reborn seasons: what one season settles ----
async function runSeason(seed, trust) {
  let reborn = createRebornState(seed, ROWS);
  reborn.player.coachTrust = trust;
  const season = buildSeason(reborn, ROWS);
  const story = { standout: 0, rivalryWin: 0, takeover: 0, fragEarned: 0 };
  for (let g = 0; g < season.games.length; g++) {
    const week = Math.floor(season.index / REBORN_GAMES_PER_WEEK) + 1;
    if (reborn.player.training?.week !== week) reborn = chooseFocus(reborn, "shooting", week);
    const out = await playGame(reborn, season, ROWS, {});
    if (!out) break;
    reborn = out.reborn;
    const reasons = out.report?.fragments?.reasons || [];
    if (reasons.includes("standout")) story.standout += 1;
    if (reasons.includes("rivalry-win")) story.rivalryWin += 1;
    if (out.report?.takeover) story.takeover += 1;
    story.fragEarned += out.report?.fragments?.earned || 0;
  }
  const log = (reborn.player.seasonLog || []).filter((e) => !e.po);
  const wins = log.filter((e) => e.won).length;
  reborn = await enterPlayoffs(reborn, ROWS);
  let poGames = 0;
  for (;;) {
    const out = await playPlayoffGame(reborn, ROWS, {});
    if (!out) break;
    reborn = out.reborn;
    poGames += 1;
  }
  const honors = (reborn.honors || []).map((h) => h.type);
  const madePlayoffs = poGames > 0;
  const champion = honors.includes("champion");
  // Settlement XP this season actually pays (app.js:10902-10904; story
  // events pay 30 each but are not driven in this harness -> 0 here).
  const settleXp = XP.season + (madePlayoffs ? XP.playoff : 0) + (champion ? XP.championship : 0);
  return {
    seed, trust, games: log.length, wins, losses: log.length - wins, poGames,
    honors, madePlayoffs, champion, story,
    roleEnd: reborn.player.rotationRole, trustEnd: reborn.player.coachTrust,
    settleXp, rpC: settleXp / 10,
    pts: log.reduce((s, e) => s + (e.pts || 0), 0),
  };
}

let checksum = 0;
const all = [];
for (const trust of TRUSTS) {
  const perTrust = [];
  for (const seed of seeds) {
    const a = await runSeason(seed, trust);
    checksum = (checksum + a.pts * 31 + a.wins * 7 + a.story.standout * 13 + a.poGames * 17 + a.story.fragEarned * 3 + a.settleXp) % 1000000007;
    perTrust.push(a);
    all.push(a);
    console.log(`${seed} trust=${trust}: ${a.games} games ${a.wins}-${a.losses} po=${a.poGames} honors=[${a.honors.join(",") || "-"}] role=${a.roleEnd} | standout x${a.story.standout} frag x${a.story.fragEarned} | settle XP ${a.settleXp} (season 200${a.madePlayoffs ? " + playoff 150" : ""}${a.champion ? " + champion 500" : ""}) -> RP-C ${f1(a.rpC)}`);
  }
  console.log(`---- trust=${trust} (${perTrust.length} seasons): settle XP mean ${f1(avg(perTrust.map((a) => a.settleXp)))} (range ${Math.min(...perTrust.map((a) => a.settleXp))}–${Math.max(...perTrust.map((a) => a.settleXp))}); RP-C/season mean ${f1(avg(perTrust.map((a) => a.rpC)))} (range ${f1(Math.min(...perTrust.map((a) => a.rpC)))}–${f1(Math.max(...perTrust.map((a) => a.rpC)))}); champion ${perTrust.filter((a) => a.champion).length}/${perTrust.length}, playoffs ${perTrust.filter((a) => a.madePlayoffs).length}/${perTrust.length}`);
}

// ---- (C) gold-challenge promotion settlement (real careerResultReward) ----
const titleRun = [1, 2, 3, 4, 5].map((r) => careerResultReward({ youWin: true, round: r }));
const titleWinGold = titleRun.reduce((s, x) => s + x, 0);
const titleBonus = careerResultReward({ champion: true, round: 5 });
const titleTotal = titleWinGold + titleBonus;
const lossGold = careerResultReward({ youWin: false, round: 1 });
console.log(`\n(C) gold-challenge settlement (careerResultReward, rounds 1..5): per-win gold ${titleRun.join("+")} = ¤${titleWinGold}; champion bonus (r=5) ¤${titleBonus}; title run total ¤${titleTotal} (5 wins, no losses)`);
console.log(`  at 1 RP / ¤10 gold: title run = ${f1(titleTotal / 10)} RP; one won game (r=1) = ${f1(careerResultReward({ youWin: true, round: 1 }) / 10)} RP; one lost game = ${f1(lossGold / 10)} RP; ranked game (¤26 expected) = ${f1(2.6)} RP`);
console.log(`  scout pack: 28% chance per market refresh (SCOUT_PACK_CHANCE), ¤70–100 to open — not a per-game drop, so it pays no RP in any settlement口径`);
console.log(`  daily draw: 2 daily tasks unlock 1 free player card/day (dailyTasks.js) — a card, not gold/XP, so it pays no RP in any settlement口径`);

// ---- (B) summary: seasons to RP tiers at RP-C ----
const rpCs = all.map((a) => a.rpC);
const rpCMean = avg(rpCs);
console.log(`\n(B) summary (n=${all.length} rookie seasons): RP-C/season mean ${f1(rpCMean)} (range ${f1(Math.min(...rpCs))}–${f1(Math.max(...rpCs))}); standout mean ${f1(avg(all.map((a) => a.story.standout)))} (range ${Math.min(...all.map((a) => a.story.standout))}–${Math.max(...all.map((a) => a.story.standout))}); champion ${all.filter((a) => a.champion).length}/${all.length}`);
for (const target of [100, 300, 1000, 2500]) {
  console.log(`  RP-C: ${target} RP = ${(target / rpCMean).toFixed(1)} mean seasons (${(target / Math.max(...rpCs)).toFixed(1)} best-case champion seasons – ${(target / Math.min(...rpCs)).toFixed(1)} worst-case seasons); RP-A at regular play = ${(target / (weeklyXp(PATTERNS.regular) / 10)).toFixed(1)} weeks`);
}
console.log(`checksum ${checksum} (same args => same checksum)`);
