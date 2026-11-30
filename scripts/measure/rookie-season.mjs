// One rookie season (82 games) for three kinds of player, on the real engine and the real C2-C5 rules: what does a hero's year look like?
//   passive   plays what he is given: no training, never asks
//   trains    picks a training focus every week, nothing else
//   diligent  trains every week, hears the coach before asking (and asks only when the answer is a yes or a tryout), takes the tryout when
//             one is open, asks for a start when the coach would open a review
// Not modelled (the browser does them): the in-game decisions (Full control), skills and fragments. They add to what a hero gets; none
// of them is needed to read the role ladder, which is what this measures.
// Usage: node scripts/measure/rookie-season.mjs [heroes=16] [seedPrefix=rookie] [passive|trains|diligent] [none|follow|best|worst] [auto|key|high|full=full]
// The last argument turns Full control on and answers every question the game asks: follow (the coach's call when there is one, else keep
// reading), best (the option with the highest value the game itself computes), worst (the lowest: the floor, to see what decisions can cost).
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
const PREFIX = process.argv[3] || "rookie";
const FOCUS = { scorer: "shooting", playmaker: "playmaking", defender: "defense", big: "defense" };
const ROLES = ["dnp", "garbage", "bench", "rotation", "starter"];
const CHECKPOINTS = [10, 20, 40, 82];
const mean = (xs) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : 0);
const DECIDE = process.argv[5] || "none";
const MODE = process.argv[6] || "full"; // the participation mode the player has chosen (the game defaults to key)
const answer = (context) => {
  if (!context) return null;
  const valued = context.options.filter((o) => Number.isFinite(context.values?.[o]));
  if (DECIDE === "follow") return { choiceId: context.options.includes("follow") ? "follow" : "pass" };
  if (!valued.length) return { choiceId: "pass" };
  const pick = (a, b) => (DECIDE === "worst" ? context.values[a] <= context.values[b] : context.values[a] >= context.values[b]) ? a : b;
  return { choiceId: valued.reduce(pick) };
};
const f1 = (v) => (Math.round(v * 10) / 10).toFixed(1);

async function season(policy, i) {
  let reborn = createRebornState(`${PREFIX}-${i}`, ROWS);
  const year = reborn.identity.season;
  const base = { ...buildSeason(reborn, ROWS), league: false };
  const log = { asked: 0, trust: {}, role: {}, tryouts: 0, tryoutPassed: 0, asks: { grant: 0, tryout: 0, refuse: 0 }, reviews: { opened: 0, passed: 0, failed: 0, inconclusive: 0 }, lifted: 0, minutes: [], roleGames: Object.fromEntries(ROLES.map((r) => [r, 0])), type: null };
  for (let g = 0; g < 82; g++) {
    const week = Math.floor(g / REBORN_GAMES_PER_WEEK) + 1;
    const card = buildPlayerCard(reborn.identity, ROWS, { growth: reborn.player.growth, season: year });
    log.type ||= tryoutType(card);
    if (policy !== "passive" && reborn.player.training?.week !== week) reborn = chooseFocus(reborn, FOCUS[tryoutType(card)], week, null);
    if (policy === "diligent") {
      const facts = askContext(reborn, { rows: ROWS, year, week, card });
      const start = assessStart(facts);
      if (start.verdict === "review") { reborn = applyStart(reborn, { year, card, facts }).reborn; log.reviews.opened++; }
      else if (["grant", "tryout"].includes(assessAsk(facts).verdict)) { // he heard the coach first: only a yes or a tryout is worth the cooldown
        const out = applyAsk(reborn, { year, week, facts });
        reborn = out.reborn; log.asks[out.result.verdict]++;
      }
      if (!tryoutBlocker(reborn, { year, week })) {
        const t = await playTryout(reborn, { ...base, index: g }, ROWS, week);
        reborn = t.reborn; log.tryouts++; if (t.report.passed) log.tryoutPassed++;
      }
    }
    const asking = DECIDE !== "none" ? { participation: { getMode: () => MODE }, onTakeover: ({ context }) => { log.asked++; return answer(context); } } : {};
    const out = await playGame(reborn, { ...base, index: g }, ROWS, { trainingDone: reborn.player.training?.week === week, ...asking });
    reborn = out.reborn;
    const r = out.report;
    log.roleGames[r.roleBefore || r.roleAfter] = (log.roleGames[r.roleBefore || r.roleAfter] || 0) + 1;
    log.minutes.push(r.line.min);
    if (r.askBoost || r.tryoutBoost) log.lifted++;
    if (r.review) log.reviews[r.review.status]++;
    if (CHECKPOINTS.includes(g + 1)) { log.trust[g + 1] = reborn.player.coachTrust; log.role[g + 1] = roleForTrust(reborn.player.coachTrust); }
  }
  return log;
}

console.log(`rookie season, ${HEROES} heroes x 82 games per policy (real engine; no in-game decisions, no skills or fragments)\n`);
for (const policy of (process.argv[4] ? [process.argv[4]] : ["passive", "trains", "diligent"])) {
  const logs = [];
  for (let i = 0; i < HEROES; i++) logs.push(await season(policy, i));
  const share = (r) => `${f1((mean(logs.map((l) => l.roleGames[r] / 82)) * 100))}%`;
  console.log(`== ${policy}${DECIDE !== "none" ? ` + decisions: ${DECIDE}, ${MODE} mode (${f1(mean(logs.map((l) => l.asked)) / 82)} questions a game)` : ""}`);
  console.log(`  trust at 10/20/40/82 games: ${CHECKPOINTS.map((c) => f1(mean(logs.map((l) => l.trust[c])))).join(" / ")}`);
  console.log(`  role at game 82: ${ROLES.map((r) => `${r} ${logs.filter((l) => l.role[82] === r).length}`).join(", ")}`);
  console.log(`  games played as: ${ROLES.map((r) => `${r} ${share(r)}`).join(", ")}`);
  console.log(`  minutes: ${f1(mean(logs.map((l) => mean(l.minutes))))} per game; DNP-ish (<3 min) games: ${f1(mean(logs.map((l) => l.minutes.filter((m) => m < 3).length)))} of 82; 8+ minute games: ${f1(mean(logs.map((l) => l.minutes.filter((m) => m >= 8).length)))}`);
  if (policy === "diligent") {
    const sum = (k) => logs.reduce((s, l) => s + k(l), 0);
    console.log(`  tryouts: ${sum((l) => l.tryouts)} taken, ${sum((l) => l.tryoutPassed)} passed; asks granted ${sum((l) => l.asks.grant)}, sent to a tryout ${sum((l) => l.asks.tryout)}; games played lifted: ${f1(mean(logs.map((l) => l.lifted)))} per hero`);
    console.log(`  start reviews: ${sum((l) => l.reviews.opened)} opened, ${sum((l) => l.reviews.passed)} passed, ${sum((l) => l.reviews.failed)} failed, ${sum((l) => l.reviews.inconclusive)} inconclusive; heroes who ever opened one: ${logs.filter((l) => l.reviews.opened).length}/${HEROES}`);
  }
  console.log(`  types: ${["scorer", "playmaker", "defender", "big"].map((t) => `${t} ${logs.filter((l) => l.type === t).length}`).join(", ")}\n`);
}
