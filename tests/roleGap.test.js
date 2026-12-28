/**
 * B401: the role-gap signal the contract reads. A man is judged against the men at his own team rank in the same league this same season, not
 * against a fixed table. Pins: the league baseline, the 0.6 line (and its edge), an era whose rotation is different, a man who never got on the floor,
 * a man who is hurt, a man nothing is asked of, a league too small to say, and corrupt input.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { ROLE_GAP, minutesGap, rankBaseline, roleGap } from "../js/career/lockerRoom.js";
import { career, usual, withFocus, withLeagueMinutes } from "./helpers/lockerRoomFixture.js";

const ROOM = (c) => c.season.teams.T3.players;
const league = (options = {}, pace) => withLeagueMinutes(career({ games: 40, left: 42, wins: 24, ...options }), pace ? { pace } : {});

test("the baseline is the league's median minutes per game at each team rank, from every club's own rows", () => {
  const c = league();
  assert.deepEqual(rankBaseline(c.season), Array.from({ length: 10 }, (_, rank) => usual(rank)));
  assert.equal(ROLE_GAP.line, 0.6);
  assert.ok(Object.isFrozen(ROLE_GAP));
});

test("a league too small to say what a rank gets has no baseline, so nobody is judged", () => {
  const small = career({ games: 40, left: 42, wins: 24, minutes: { 2: 1 } }); // four clubs: under ROLE_GAP.minSample
  assert.ok(rankBaseline(small.season).every((m) => m === null));
  assert.equal(roleGap(small.season, ROOM(small)[2], 2), null);
});

test("a man who has played little (injured or traded in) does not set what a rank gets", () => {
  const c = league();
  for (const key of Object.keys(c.season.playerSeason)) if (!key.startsWith("T3:")) c.season.playerSeason[key].stats.gp = ROLE_GAP.minGames - 1;
  assert.ok(rankBaseline(c.season).every((m) => m === null));
});

test("short is a ratio under 0.6 of what his rank gets: the edge is not short", () => {
  const at = (mpg) => {
    const c = league({ minutes: { 2: mpg } }); // rank 2 gets 30 in this league
    return roleGap(c.season, ROOM(c)[2], 2);
  };
  assert.equal(at(18).short, false, "18 / 30 = 0.60 exactly: not under the line");
  assert.equal(at(17.9).short, true);
  assert.equal(at(30).short, false);
  const low = at(12);
  assert.deepEqual([low.wanted, low.actual, Math.round(low.ratio * 100)], [30, 12, 40]);
});

test("it follows the league: the same 12 minutes is fine in a league whose rank-6 men get 16, and short where they get 24", () => {
  const slow = [30, 30, 30, 30, 30, 22, 16, 16, 5, 5];
  const fast = [30, 30, 30, 30, 30, 22, 24, 24, 5, 5];
  const a = league({ minutes: { 6: 12 } }, slow);
  const b = league({ minutes: { 6: 12 } }, fast);
  assert.equal(roleGap(a.season, ROOM(a)[6], 6).short, false, "12 / 16 = 0.75");
  assert.equal(roleGap(b.season, ROOM(b)[6], 6).short, true, "12 / 24 = 0.50");
  // The fixed lines say nothing about either league: 12 is over the old trigger of 10 in both.
  assert.equal(minutesGap(a.season, ROOM(a)[6], 6).short, false);
  assert.equal(minutesGap(b.season, ROOM(b)[6], 6).short, false);
});

test("a young man who wants to grow and never gets on the floor reads 0 and is caught; a veteran at the same rank is not asked about at all", () => {
  const kid = withFocus("development", { not: ["championship"], base: 50, extra: { age: 20 } });
  const c = league({ minutes: { 9: 5 } });
  ROOM(c)[9] = { ...kid, id: ROOM(c)[9].id, bref: ROOM(c)[9].bref, name: ROOM(c)[9].name };
  delete c.season.playerSeason[`T3:${ROOM(c)[9].id}`]; // a DNP is not a game: he has no row at all
  const buried = roleGap(c.season, ROOM(c)[9], 9);
  assert.deepEqual([buried.actual, buried.short, buried.wanted], [0, true, 5]);
  const vet = league({ minutes: { 9: 0.5 } });
  assert.equal(roleGap(vet.season, { ...ROOM(vet)[9], age: 31 }, 9), null, "rank 10 and not a kid: nothing is asked of him");
});

test("a man who is hurt now is not neglected", () => {
  const c = league({ minutes: { 2: 1 } });
  assert.equal(roleGap(c.season, ROOM(c)[2], 2).short, true);
  assert.equal(roleGap(c.season, { ...ROOM(c)[2], injuredGames: 4 }, 2), null);
});

test("corrupt input never throws and judges nobody", () => {
  for (const season of [undefined, null, {}, { teams: "x", league: { teamIds: 7 } }, { teams: { A: { players: "no" } }, league: { teamIds: ["A", "B"] }, playerSeason: [] }]) {
    assert.deepEqual(rankBaseline(season), []);
    assert.equal(roleGap(season, {}, 0), null);
  }
  const c = league();
  for (const nobody of [null, undefined, "x", 7]) assert.equal(roleGap(c.season, nobody, 2), null, "no man, no judgement (never read as 0 minutes)");
  for (const rank of [null, -1, "2", NaN, 99]) assert.doesNotThrow(() => roleGap(c.season, ROOM(c)[2], rank));
});
