import test from "node:test";
import assert from "node:assert/strict";
import { declineTalk, lockerBoard, makePromise, settleLockerRoom } from "../js/modes/careerLockerRoom.js";
import { LOCKER_RULE, ROLE_GAP } from "../js/career/lockerRoom.js";
import { lockerCareer as career, play } from "./helpers/lockerRoomFixture.js";

const asked = (c) => lockerBoard(c).asked.map((x) => x.bref);

test("a man asks to talk only when the real minutes fall well short of his rank", () => {
  assert.deepEqual(asked(career()), [], "everyone gets what his rank warrants");
  const c = career({ minutes: { 1: 14, 6: 8, 9: 0 } });
  assert.deepEqual(asked(c), ["T3-p1", "T3-p6"], "a starter on 14 and a rotation man on 8; the 10th man never asks");
  const t = lockerBoard(c).asked[0];
  assert.equal(t.wanted, 30, "what the league's men at his rank get (the fixture pace), not a table");
  assert.ok(Math.abs(t.actual - 14) < 1e-9 && t.actual < t.wanted * ROLE_GAP.line);
  assert.deepEqual(asked(career({ games: LOCKER_RULE.minTeamGames - 1, minutes: { 1: 2 } })), [], "too early: a few games are noise");
});

test("a promise is saved, starts his cooldown, and takes him off the board; the input career is untouched", () => {
  const c = career({ minutes: { 1: 14 } });
  const next = makePromise(c, "T3-p1");
  const [promise] = lockerBoard(next).open;
  assert.equal(promise.bref, "T3-p1");
  assert.equal(promise.check.minMpg, 26); // his rank gets 30, promised 30 - 4
  assert.deepEqual(asked(next), []);
  assert.equal(c.management.lockerRoom, undefined);
});

test("refusals: not asking, only the one who can set the rotation, too many open, a season too short for the window", () => {
  const c = career({ minutes: { 1: 14, 2: 14, 3: 14 } });
  assert.throws(() => makePromise(c, "T3-p0"), /not asking/);
  assert.throws(() => makePromise(career({ minutes: { 1: 14 }, role: "GM" }), "T3-p1"));
  const two = makePromise(makePromise(c, "T3-p1"), "T3-p2");
  assert.throws(() => makePromise(two, "T3-p3"), /too-many/);
  assert.throws(() => makePromise(career({ minutes: { 1: 14 }, left: LOCKER_RULE.windowGames - 1 }), "T3-p1"), /season-ending/);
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
  const made = makePromise(career({ minutes: { 1: 14 } }), "T3-p1");
  const early = play(made, LOCKER_RULE.windowGames - 1, { 1: 35 });
  assert.equal(settleLockerRoom(early), early, "not due before the window is over: nothing changes");
  assert.equal(lockerBoard(early).open[0].progress.status, "open");
  const done = play(made, LOCKER_RULE.windowGames, { 1: 28 });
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
  const made = makePromise(career({ minutes: { 1: 14 } }), "T3-p1");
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
  const made = makePromise(career({ minutes: { 1: 14 } }), "T3-p1");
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
  const made = makePromise(career({ minutes: { 1: 14, 2: 14 } }), "T3-p1");
  assert.deepEqual(asked(made), ["T3-p2"]);
  const old = career();
  assert.equal(old.management.lockerRoom, undefined);
  assert.equal(settleLockerRoom(old), old);
  assert.deepEqual(lockerBoard(old).record, { kept: 0, broken: 0 });
});

test("a promise that is due but not yet written down is shown with its outcome now (pending), and counted once", () => {
  const made = makePromise(career({ minutes: { 1: 14 } }), "T3-p1");
  const due = play(made, LOCKER_RULE.windowGames, { 1: 28 });
  const board = lockerBoard(due);
  assert.equal(board.open.length, 0);
  assert.equal(board.settled[0].status, "fulfilled");
  assert.equal(board.settled[0].pending, true);
  assert.deepEqual(board.record, { kept: 1, broken: 0 });
  const written = lockerBoard(settleLockerRoom(due));
  assert.equal(written.settled[0].pending, false);
  assert.deepEqual(written.record, { kept: 1, broken: 0 }, "writing it down does not count it twice");
});
