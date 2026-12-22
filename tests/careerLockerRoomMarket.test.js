// The reinforcement promise reads the season's OWN transaction log. This runs it against the REAL market (signFreeAgent on a real
// historical season), so the log's shape and the promise's reading of it cannot drift apart unnoticed.
import test from "node:test";
import assert from "node:assert/strict";
import { historicalSeasonState } from "./helpers/historicalSeasonState.js";
import { createLeagueCareer } from "../js/modes/leagueCareer.js";
import { lockerBoard, makePromise, settleLockerRoom } from "../js/modes/careerLockerRoom.js";
import { signFreeAgent, ensureSeasonMarket, cutPlayer, playerSalary } from "../js/engine/seasonMarket.js";
import { overall } from "../js/data/players.js";

function losingCareer() {
  const season = historicalSeasonState(2004, 1);
  ensureSeasonMarket(season);
  season.phase = "regular";
  season.standings[season.userTeamId] = { ...season.standings[season.userTeamId], w: 5, l: 15, streak: 0 };
  // The best man on the roster is a title-minded veteran (what playerNeeds reads), whoever he is.
  // Ties in overall break by bref, exactly as the rule ranks them.
  const best = [...season.teams[season.userTeamId].players].sort((a, b) => overall(b) - overall(a) || String(a.bref).localeCompare(String(b.bref)))[0];
  best.age = 33;
  best.intangibles = { ...(best.intangibles || {}), winningImpact: 100 };
  // This club starts over the hard cap: the real cut (not an edit) opens room, so the later signing is the market's own.
  [...season.teams[season.userTeamId].players].filter((p) => p !== best).sort((a, b) => playerSalary(b) - playerSalary(a)).slice(0, 3)
    .forEach((p) => cutPlayer(season, p.id, "en"));
  season.tradeLog = [];
  // He is playing his usual minutes (an unplayed real season would read as a man who never plays, and that is a different talk).
  season.playerSeason = {};
  for (const player of season.teams[season.userTeamId].players) season.playerSeason[`${season.userTeamId}:${player.id}`] = { stats: { gp: 20, min: 20 * 30 } };
  return { career: createLeagueCareer({ kind: "franchise", role: "GM", careerId: "mk", season }), star: best };
}

test("a real signFreeAgent is read as an arrival (bar lowered to the man signed, so only the log reading is on trial)", () => {
  const { career, star } = losingCareer();
  const made = makePromise(career, star.bref);
  const season = made.season;
  const before = season.tradeLog.length;
  // The first free agent the real market lets us sign (cap and roster rules are the market's, not ours).
  const signed = [...season.freeAgents].sort((a, b) => overall(b) - overall(a)).find((fa) => signFreeAgent(season, fa.id, "en").ok);
  assert.ok(signed, "the real market let someone sign");
  assert.equal(season.tradeLog.length, before + 1);
  assert.equal(season.tradeLog.at(-1).type, "sign");
  const bar = made.management.lockerRoom.promises[0].check.minOvr;
  const [entry] = [...lockerBoard(made).open, ...lockerBoard(made).settled];
  assert.equal(entry.status, overall(signed) >= bar ? "fulfilled" : "open", "the bar decides, and only the bar");
  made.management.lockerRoom.promises[0].check.minOvr = overall(signed);
  const [settled] = lockerBoard(made).settled;
  assert.equal(settled.status, "fulfilled", "the real log entry counted as an arrival");
  assert.equal(settleLockerRoom(made).management.lockerRoom.kept, 1);
});

test("with the real market untouched, the same promise runs out and is broken", () => {
  const { career, star } = losingCareer();
  const made = makePromise(career, star.bref);
  made.season.standings[made.season.userTeamId].w += 6; // twelve more games played, none of them a signing
  made.season.standings[made.season.userTeamId].l += 6;
  assert.equal(lockerBoard(made).settled[0].status, "broken");
});
