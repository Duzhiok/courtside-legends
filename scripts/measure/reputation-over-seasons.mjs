// GM8: is the team reputation EARNED by real play, not only by an injected save? A managed career with the contract rule plays whole seasons on the real engine:
// mid-season the user makes every promise a man honestly asks for (at most two open, as the rule allows), then the season, the playoffs, the draft and the whole
// offseason run (promises are judged by the real rollover). After each season: the record, the finish, the promise book and what the league would now say.
// Read-only. Math.random is seeded per (year, seed), so a rerun prints the same numbers.
// Two kinds of user: "honour" sets each promised man's target minutes above the promised line (the real way to keep it: the sim rotates by targetMinutes),
// "ignore" promises and then never touches the rotation (the control: what careless promising earns).
// Usage: node scripts/measure/reputation-over-seasons.mjs [seeds=2] [seasons=5] [honour|ignore=honour] [year=1996]
import { loadYear, withPlayedSeason } from "./lib/playedSeason.mjs";

const lc = await import("../../js/modes/leagueCareer.js");
const eng = await import("../../js/engine/season.js");
const locker = await import("../../js/modes/careerLockerRoom.js");
const { teamReputation } = await import("../../js/career/teamReputation.js");

const SEEDS = Number(process.argv[2] || 2);
const SEASONS = Number(process.argv[3] || 5);
const HONOUR = (process.argv[4] || "honour") === "honour";
const YEAR = Number(process.argv[5] || 1996);
const MID = 30; // games played before the user speaks to the men who asked

const userGames = (career) => { const r = career.season.standings[career.season.userTeamId]; return r.w + r.l; };
const promiseAll = (career) => {
  let next = career;
  for (let i = 0; i < 2; i += 1) {
    const ask = locker.lockerBoard(next).asked[0];
    if (!ask) break;
    try { next = locker.makePromise(next, ask.bref); } catch { break; }
  }
  if (HONOUR) {
    const roster = next.season.teams[next.season.userTeamId].players;
    for (const promise of locker.lockerRoomState(next).promises.filter((x) => x.status === "open" && x.check?.minMpg)) {
      const man = roster.find((card) => card.bref === promise.bref);
      if (man) man.targetMinutes = Math.min(40, Math.ceil(promise.check.minMpg) + 4);
    }
  }
  return next;
};

function playSeason(career) {
  const season = career.season;
  let spoke = false;
  for (let i = 0; i < 400 && season.phase === "regular"; i += 1) {
    if (!eng.simUserNextGame(season)) break;
    if (!spoke && userGames(career) >= MID) { career = promiseAll(career); spoke = true; }
  }
  eng.simAllPlayoffs(season);
  career.phase = "season_complete";
  return career;
}

function offseason(career) {
  let next = lc.prepareCareerOffseason(career);
  const mine = () => next.season.teams[next.season.userTeamId].players;
  for (let i = 0; i < 80 && next.management.draft.status === "in_progress"; i += 1) {
    next = lc.makeCareerDraftPick(next, next.management.draft.prospects[0].prospectId, mine().length >= 15 ? { waivePlayerId: mine()[0].id } : {});
  }
  return lc.completeCareerOffseason(next).career;
}

loadYear(YEAR);
const seen = {};
let anyEarned = 0;
let runs = 0;
for (let s = 0; s < SEEDS; s += 1) {
  withPlayedSeason(YEAR, s, 0, (first) => {
    let career = first;
    console.log(`\nseed ${s}, ${career.season.userTeamId}, user ${HONOUR ? "honours" : "ignores"} promises`);
    for (let n = 1; n <= SEASONS; n += 1) {
      career = playSeason(career);
      const row = career.season.standings[career.season.userTeamId];
      career = offseason(career);
      const state = locker.lockerRoomState(career);
      const history = career.management.seasonHistory;
      const reputation = teamReputation({ word: { kept: state.kept, broken: state.broken, forgiven: state.forgiven }, seasonHistory: history });
      for (const r of reputation) seen[r.id] = (seen[r.id] || 0) + 1;
      console.log(`  season ${n} (${career.season.year - 1}): ${row.w}-${row.l} finish ${history.at(-1)?.finish} | history ${history.length} | promises kept ${state.kept} broken ${state.broken} | reputation: ${reputation.map((r) => r.id).join(", ") || "(none)"}`);
      if (n === SEASONS) { runs += 1; if (reputation.length) anyEarned += 1; }
    }
  });
}
console.log(`\nafter ${SEASONS} seasons: ${anyEarned} of ${runs} careers earned a reputation; labels seen across all season-ends: ${JSON.stringify(seen)}`);
