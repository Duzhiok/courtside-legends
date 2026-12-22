// GM2-S2 (B275) measurement: on REAL simulated seasons, how often does a title-minded star ask "what is the plan" (team really losing)?
// Too often = harassment; never = dead feature. User club = a real club on the engine's own rotation, played to game 70, no moves by the user.
// Reports per season: did anyone ever ask, at which game, the club's record then, and how many seasons had a top-3 man with a title focus at all.
// Usage: node scripts/measure/gm2-reinforce.mjs [seeds=24] [years=1996,2004,2014]
import { overall } from "../../js/data/players.js";
import { simUserNextGame } from "../../js/engine/season.js";
import { reinforceConcerns, LOCKER_RULE, PLAN_TALK } from "../../js/career/lockerRoom.js";
import { playerNeeds } from "../../js/engine/playerNeeds.js";
import { realSeason } from "./lib/realSeason.mjs";

const SEEDS = Number(process.argv[2]) || 24;
const YEARS = (process.argv[3] || "1996,2004,2014").split(",").map(Number);

let seasons = 0;
let hadTitleStar = 0;
let asked = 0;
const askHistogram = {};
let askedTwiceOver = 0; // a second ask after the cooldown, with no answer given (worst case for nagging)
const firstAt = [];
// What a TYPICAL club faces: this harness's own user club is a random pool team and is often hopeless (1-19), so also count the whole league.
const leagueShare = { 20: [], 40: [] };
const isLosing = (r) => { const p = r.w / Math.max(1, r.w + r.l); return p < LOCKER_RULE.reinforce.winPct || ((r.streak ?? 0) <= LOCKER_RULE.reinforce.streak && p < 0.5); };
const records = [];
for (const year of YEARS) {
  for (let seed = 1; seed <= SEEDS; seed += 1) {
    const st = realSeason(year, seed);
    seasons += 1;
    const top = [...st.teams[st.userTeamId].players].sort((a, b) => overall(b) - overall(a)).slice(0, LOCKER_RULE.reinforce.askRank);
    if (top.some((p) => playerNeeds(p, { overall: overall(p) }).focus.includes("championship"))) hadTitleStar += 1;
    const lockerRoom = { talks: {}, promises: [] };
    const counted = new Set(); // each checkpoint counted once per season
    let asks = 0;
    for (;;) {
      const rec = st.standings[st.userTeamId];
      const games = rec.w + rec.l;
      if (leagueShare[games] && !counted.has(games)) {
        counted.add(games);
        const clubs = Object.values(st.standings);
        leagueShare[games].push(clubs.filter(isLosing).length / clubs.length);
      }
      const ask = reinforceConcerns(st, st.teams[st.userTeamId].players, lockerRoom)[0];
      if (ask) { // the user turns him down every time: the cooldown alone must stop the nagging
        asks += 1;
        lockerRoom.talks[ask.bref] = games;
        lockerRoom.talks[PLAN_TALK] = games;
        if (asks === 1) { firstAt.push(games); records.push(`${rec.w}-${rec.l}`); }
      }
      if (games >= 70 || !simUserNextGame(st)) break;
    }
    askHistogram[asks] = (askHistogram[asks] || 0) + 1;
    if (asks) asked += 1;
    if (asks > 1) askedTwiceOver += 1;
  }
}
const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0);
console.log(`${seasons} real seasons (${YEARS.join("/")} x ${SEEDS} seeds), user turns every ask down; rule: >=${LOCKER_RULE.reinforce.minTeamGames} games and (win% < ${LOCKER_RULE.reinforce.winPct} or streak <= ${LOCKER_RULE.reinforce.streak} under .500), a top-${LOCKER_RULE.reinforce.askRank} man with a title focus`);
console.log(`seasons with a title-focused top-3 man at all: ${hadTitleStar}/${seasons}`);
console.log(`seasons in which he ever asked: ${asked}/${seasons}   asked more than once (cooldown ${LOCKER_RULE.reinforce.cooldownGames}): ${askedTwiceOver}`);
console.log(`asks per season (user turns every one down, 70 games): ${JSON.stringify(askHistogram)}`);
for (const g of [20, 40]) console.log(`share of ALL clubs in the league that count as "really losing" at game ${g}: mean ${(100 * mean(leagueShare[g])).toFixed(0)}%  (n=${leagueShare[g].length} seasons)`);
console.log(`first ask at game: mean ${mean(firstAt).toFixed(1)}  (n=${firstAt.length})   records then: ${records.slice(0, 12).join(", ")}`);
