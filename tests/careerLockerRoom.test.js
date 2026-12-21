import test from "node:test";
import assert from "node:assert/strict";
import { createLeagueCareer } from "../js/modes/leagueCareer.js";
import { declineTalk, lockerBoard, promiseMinutes, settleLockerRoom } from "../js/modes/careerLockerRoom.js";
import { LOCKER_RULE, minutesExpectation } from "../js/career/lockerRoom.js";

const STAT = ["scoring", "three", "mid", "paint", "pass", "defense", "rebound", "steal", "block", "speed", "strength", "stamina", "iq", "clutch"];
const card = (id, base) => ({
  id, bref: id, name: id, pos: "SF", age: 26, season: 2030, overall: base,
  ...Object.fromEntries(STAT.map((key) => [key, base])),
});

const usual = (i) => (i < 5 ? 30 : i < 8 ? 22 : 5);

/** A 10-man user team T3 (p0 is the best), `games` played, `left` still to play, with the given season minutes per man. */
function career({ games = 20, left = 60, minutes = {}, role = "GM_COACH" } = {}) {
  const ids = Array.from({ length: 4 }, (_, i) => `T${i}`);
  const mk = (id) => ({ id, name: id, players: Array.from({ length: 10 }, (_, i) => card(`${id}-p${i}`, 90 - i * 4)) });
  const playerSeason = {};
  for (let i = 0; i < 10; i += 1) {
    playerSeason[`T3:T3-p${i}`] = { stats: { gp: games, min: (minutes[i] ?? usual(i)) * games } };
  }
  return createLeagueCareer({
    kind: "franchise", role, careerId: "lk",
    season: {
      phase: "regular", year: 2030, userTeamId: "T3", league: { teamIds: ids },
      teams: Object.fromEntries(ids.map((id) => [id, mk(id)])),
      standings: Object.fromEntries(ids.map((id) => [id, { w: Math.ceil(games / 2), l: Math.floor(games / 2), pf: 0, pa: 0 }])),
      schedule: Array.from({ length: left }, () => ({ homeId: "T3", awayId: "T0", played: false })),
      playerSeason,
      freeAgents: [],
    },
  });
}

/** Play `n` more team games in which man i got `mpg[i]` minutes. Returns a new career. */
function play(c, n, mpg) {
  const next = structuredClone(c);
  const record = next.season.standings.T3;
  record.w += n;
  // Everyone keeps his usual pace unless `mpg` says otherwise (a man not mentioned must not look like he sat).
  for (let i = 0; i < 10; i += 1) next.season.playerSeason[`T3:T3-p${i}`].stats.min += (mpg[i] ?? usual(i)) * n;
  for (let i = 0; i < 10; i += 1) next.season.playerSeason[`T3:T3-p${i}`].stats.gp += n;
  next.season.schedule = next.season.schedule.slice(n);
  return next;
}
const asked = (c) => lockerBoard(c).asked.map((x) => x.bref);

test("a man asks to talk only when the real minutes fall well short of his rank", () => {
  assert.deepEqual(asked(career()), [], "everyone gets what his rank warrants");
  const c = career({ minutes: { 1: 14, 6: 8, 9: 0 } });
  assert.deepEqual(asked(c), ["T3-p1", "T3-p6"], "a starter on 14 and a rotation man on 8; the 10th man never asks");
  const t = lockerBoard(c).asked[0];
  assert.equal(t.wanted, minutesExpectation(1).expect);
  assert.ok(Math.abs(t.actual - 14) < 1e-9 && t.actual < minutesExpectation(1).trigger);
  assert.deepEqual(asked(career({ games: LOCKER_RULE.minTeamGames - 1, minutes: { 1: 2 } })), [], "too early: a few games are noise");
});

test("a promise is saved, starts his cooldown, and takes him off the board; the input career is untouched", () => {
  const c = career({ minutes: { 1: 14 } });
  const next = promiseMinutes(c, "T3-p1");
  const [promise] = lockerBoard(next).open;
  assert.equal(promise.bref, "T3-p1");
  assert.equal(promise.check.minMpg, 20); // expects 24, promised 24 - 4
  assert.deepEqual(asked(next), []);
  assert.equal(c.management.lockerRoom, undefined);
});

test("refusals: not asking, only the one who can set the rotation, too many open, a season too short for the window", () => {
  const c = career({ minutes: { 1: 14, 2: 14, 3: 14 } });
  assert.throws(() => promiseMinutes(c, "T3-p0"), /not asking/);
  assert.throws(() => promiseMinutes(career({ minutes: { 1: 14 }, role: "GM" }), "T3-p1"));
  const two = promiseMinutes(promiseMinutes(c, "T3-p1"), "T3-p2");
  assert.throws(() => promiseMinutes(two, "T3-p3"), /too-many/);
  assert.throws(() => promiseMinutes(career({ minutes: { 1: 14 }, left: LOCKER_RULE.windowGames - 1 }), "T3-p1"), /season-ending/);
});

test("turning him down is remembered: silent for the cooldown, then he raises it again if nothing changed", () => {
  const c = declineTalk(career({ minutes: { 1: 14 } }), "T3-p1");
  assert.deepEqual(asked(c), []);
  const soon = play(c, LOCKER_RULE.cooldownGames - 1, { 1: 14 });
  assert.deepEqual(asked(soon), []);
  const later = play(c, LOCKER_RULE.cooldownGames, { 1: 14 });
  assert.deepEqual(asked(later), ["T3-p1"]);
  assert.throws(() => declineTalk(c, "T3-p1"), /not asking/, "no second talk while the first one is cooling");
});

test("kept: judged on the window's real minutes, morale +4, counted once", () => {
  const made = promiseMinutes(career({ minutes: { 1: 14 } }), "T3-p1");
  const early = play(made, LOCKER_RULE.windowGames - 1, { 1: 35 });
  assert.equal(settleLockerRoom(early), early, "not due before the window is over: nothing changes");
  assert.equal(lockerBoard(early).open[0].progress.status, "open");
  const done = play(made, LOCKER_RULE.windowGames, { 1: 21 });
  const settled = settleLockerRoom(done);
  const [p] = lockerBoard(settled).settled;
  assert.equal(p.status, "fulfilled");
  assert.deepEqual(lockerBoard(settled).record, { kept: 1, broken: 0 });
  const card1 = settled.season.teams.T3.players.find((x) => x.bref === "T3-p1");
  assert.equal(card1.morale, 54);
  assert.equal(settleLockerRoom(settled), settled, "settling again is a no-op");
  assert.equal(done.season.teams.T3.players[1].morale, undefined, "the input is untouched");
});

test("broken: the same window with too few minutes costs morale -8; one promise, one outcome; attributes never move", () => {
  const made = promiseMinutes(career({ minutes: { 1: 14 } }), "T3-p1");
  const done = play(made, LOCKER_RULE.windowGames, { 1: 12 });
  const settled = settleLockerRoom(done);
  assert.equal(lockerBoard(settled).settled[0].status, "broken");
  assert.deepEqual(lockerBoard(settled).record, { kept: 0, broken: 1 });
  const card1 = settled.season.teams.T3.players.find((x) => x.bref === "T3-p1");
  assert.equal(card1.morale, 42);
  assert.equal(card1.scoring, done.season.teams.T3.players[1].scoring);
  assert.equal(card1.overall, done.season.teams.T3.players[1].overall);
});

test("morale stays inside 0-100, and a man who has left is void: no morale, no kept or broken", () => {
  const made = promiseMinutes(career({ minutes: { 1: 14 } }), "T3-p1");
  const done = play(made, LOCKER_RULE.windowGames, { 1: 12 });
  done.season.teams.T3.players[1].morale = 3;
  assert.equal(settleLockerRoom(done).season.teams.T3.players[1].morale, 0);
  const gone = structuredClone(done);
  gone.season.teams.T3.players.splice(1, 1);
  const settled = settleLockerRoom(gone);
  assert.equal(lockerBoard(settled).settled[0].status, "void");
  assert.deepEqual(lockerBoard(settled).record, { kept: 0, broken: 0 });
});

test("a man with an open promise does not ask again, and an old save without locker-room state reads as empty", () => {
  const made = promiseMinutes(career({ minutes: { 1: 14, 2: 14 } }), "T3-p1");
  assert.deepEqual(asked(made), ["T3-p2"]);
  const old = career();
  assert.equal(old.management.lockerRoom, undefined);
  assert.equal(settleLockerRoom(old), old);
  assert.deepEqual(lockerBoard(old).record, { kept: 0, broken: 0 });
});

test("a promise that is due but not yet written down is shown with its outcome now (pending), and counted once", () => {
  const made = promiseMinutes(career({ minutes: { 1: 14 } }), "T3-p1");
  const due = play(made, LOCKER_RULE.windowGames, { 1: 25 });
  const board = lockerBoard(due);
  assert.equal(board.open.length, 0);
  assert.equal(board.settled[0].status, "fulfilled");
  assert.equal(board.settled[0].pending, true);
  assert.deepEqual(board.record, { kept: 1, broken: 0 });
  const written = lockerBoard(settleLockerRoom(due));
  assert.equal(written.settled[0].pending, false);
  assert.deepEqual(written.record, { kept: 1, broken: 0 }, "writing it down does not count it twice");
});
