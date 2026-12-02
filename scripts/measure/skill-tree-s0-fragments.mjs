// Skill tree S0: fragment earn rate over fixed-seed Reborn seasons (skill-tree-design.md §8).
// Fragments are the tree's only currency (T1 2 / T2 5 / T3 10 provisional; one 3-node chain = 17).
// Earn rules (js/reborn/fragments.js): ≤ 2/game, once per gameId — 1 for a standout line
// (Game Score ≥ expectedGameScore(role) + 3; expected is dnp 0 / garbage 2 / bench 4 / rotation 7 /
// starter 10), 1 for a rivalry win. playGame already credits them; this script only reads
// report.fragments, so it measures the real economy, not a re-implementation.
// Policies mirror scripts/measure/rookie-season.mjs (same driver, same seeds):
//   passive   no training, never asks — the floor
//   trains    a training focus every week, nothing else
//   diligent  trains + asks only on yes/tryout + tryouts + start reviews
// Not modelled: in-game decisions (Full control) and skills. They add to what a hero gets; none
// of them is needed to read the earn rate, which is what this measures.
// Usage: node scripts/measure/skill-tree-s0-fragments.mjs [heroes=16] [seedPrefix=s0] [passive|trains|diligent]
// Deterministic: same args print the same totals (checksum at the end).
import { readFileSync } from "node:fs";
import { buildPlayerCard, createRebornState } from "../../js/reborn/identity.js";
import { buildSeason, playGame, REBORN_GAMES_PER_WEEK } from "../../js/reborn/season.js";
import { applyAsk, askContext, assessAsk } from "../../js/reborn/ask.js";
import { applyStart, assessStart } from "../../js/reborn/start.js";
import { chooseFocus } from "../../js/reborn/training.js";
import { playTryout } from "../../js/reborn/tryout.js";
import { tryoutBlocker, tryoutType } from "../../js/reborn/tryoutRules.js";
import { roleForTrust } from "../../js/reborn/trust.js";

const ROWS = JSON.parse(readFileSync(new URL("../../js/data/roster.json", import.meta.url), "utf8")).players;
const HEROES = Number(process.argv[2]) || 16;
const PREFIX = process.argv[3] || "s0";
const FOCUS = { scorer: "shooting", playmaker: "playmaking", defender: "defense", big: "defense" };
const mean = (xs) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : 0);
const median = (xs) => {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
};
const f1 = (v) => (Math.round(v * 10) / 10).toFixed(1);

async function season(policy, i) {
  let reborn = createRebornState(`${PREFIX}-${i}`, ROWS);
  const year = reborn.identity.season;
  const base = { ...buildSeason(reborn, ROWS), league: false };
  const log = { fragments: 0, standout: 0, rivalry: 0, twoFrag: 0, zeroFrag: 0, played: 0, games: 0, finalRole: null, finalTrust: 0 };
  for (let g = 0; g < 82; g++) {
    const week = Math.floor(g / REBORN_GAMES_PER_WEEK) + 1;
    const card = buildPlayerCard(reborn.identity, ROWS, { growth: reborn.player.growth, season: year });
    if (policy !== "passive" && reborn.player.training?.week !== week) reborn = chooseFocus(reborn, FOCUS[tryoutType(card)], week, null);
    if (policy === "diligent") {
      const facts = askContext(reborn, { rows: ROWS, year, week, card });
      const start = assessStart(facts);
      if (start.verdict === "review") reborn = applyStart(reborn, { year, card, facts }).reborn;
      else if (["grant", "tryout"].includes(assessAsk(facts).verdict)) reborn = applyAsk(reborn, { year, week, facts }).reborn;
      if (!tryoutBlocker(reborn, { year, week })) reborn = (await playTryout(reborn, { ...base, index: g }, ROWS, week)).reborn;
    }
    const out = await playGame(reborn, { ...base, index: g }, ROWS, { trainingDone: reborn.player.training?.week === week });
    reborn = out.reborn;
    const r = out.report;
    log.games++;
    if (r.line.min > 0) log.played++;
    log.fragments += r.fragments.earned;
    if (r.fragments.reasons.includes("standout")) log.standout++;
    if (r.fragments.reasons.includes("rivalry-win")) log.rivalry++;
    if (r.fragments.earned === 2) log.twoFrag++;
    if (r.fragments.earned === 0) log.zeroFrag++;
  }
  log.finalRole = roleForTrust(reborn.player.coachTrust);
  log.finalTrust = reborn.player.coachTrust;
  // Cross-check: the ledger balance must equal the summed per-game earnings (no spending in this script).
  log.balance = reborn.player.fragments?.balance ?? 0;
  return log;
}

const policies = process.argv[4] ? [process.argv[4]] : ["passive", "trains", "diligent"];
console.log(`skill-tree S0: fragment earn rate, ${HEROES} heroes x 82 games per policy (real engine; no in-game decisions, no skills, no spending)\n`);
let checksum = 0;
for (const policy of policies) {
  const logs = [];
  for (let i = 0; i < HEROES; i++) logs.push(await season(policy, i));
  const bad = logs.filter((l) => l.balance !== l.fragments);
  if (bad.length) console.log(`  !! BALANCE MISMATCH on ${bad.length} heroes (ledger != summed earnings)`);
  const per = (k) => logs.map((l) => l[k]);
  const frags = per("fragments");
  checksum += frags.reduce((s, x) => s + x, 0);
  console.log(`== ${policy}`);
  console.log(`  fragments/season: mean ${f1(mean(frags))}, median ${f1(median(frags))}, min ${Math.min(...frags)}, max ${Math.max(...frags)}`);
  console.log(`  standout games/season: ${f1(mean(per("standout")))}; rivalry-win games: ${f1(mean(per("rivalry")))}; 2-fragment games: ${f1(mean(per("twoFrag")))}; 0-fragment games: ${f1(mean(per("zeroFrag")))} of 82`);
  console.log(`  played games (min > 0): ${f1(mean(per("played")))} of 82; standout frequency among played: ${(100 * mean(per("standout")) / Math.max(1, mean(per("played")))).toFixed(1)}%`);
  console.log(`  pace at provisional costs (mean rate): one T1 node (2) every ${(2 / Math.max(0.01, mean(frags))).toFixed(2)} seasons; one 3-node chain (17) every ${(17 / Math.max(0.01, mean(frags))).toFixed(2)} seasons; chains/season ${(mean(frags) / 17).toFixed(2)}`);
  for (const role of ["starter", "rotation", "bench", "garbage", "dnp"]) {
    const sub = logs.filter((l) => l.finalRole === role);
    if (sub.length) console.log(`  final role ${role}: ${sub.length} heroes, ${f1(mean(sub.map((l) => l.fragments)))} fragments/season (median ${f1(median(sub.map((l) => l.fragments)))}), trust ${f1(mean(sub.map((l) => l.finalTrust)))}`);
  }
  console.log("");
}
console.log(`checksum (total fragments across all heroes/policies): ${checksum}`);
