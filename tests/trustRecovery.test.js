/**
 * B401 follow-up P1: trust recovery. A man you let down is not lost for good: a whole window of real minutes at what his rank gets makes up for one broken
 * promise. Only minutes count (no talk, no promise, no click earns it), one set of minutes is paid once, and the record itself is never rewritten.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { lockerBoard, lockerRoomState, makePromise, settleLockerRoom, declineTalk } from "../js/modes/careerLockerRoom.js";
import { LOCKER_RULE, TRUST_RULE, explanationRefusal, mendTrust, owedBroken, recordWith } from "../js/career/lockerRoom.js";
import { lockerCareer, play, swapIn, withFocus } from "./helpers/lockerRoomFixture.js";

const W = LOCKER_RULE.windowGames;
const N = TRUST_RULE.windowGames;
const PACE = [30, 30, 30, 30, 30, 22, 22, 22, 10, 10];
const KID = "T3-p8";
const CALM = withFocus("professionalism", { not: ["development", "roleAmbition"], base: 82 });
const text = (c) => JSON.parse(JSON.stringify(c));
const record = (c) => recordWith(lockerRoomState(c), KID);

/** A rookie the manager promised minutes to and then broke his word to; the window of trust recovery has just opened. */
function letDown() {
  const made = makePromise(lockerCareer({ ages: { 8: 20 }, minutes: { 8: 3 } }, PACE), KID);
  const broken = settleLockerRoom(play(made, W, { 8: 3 }));
  assert.deepEqual(record(broken), { kept: 0, broken: 1, forgiven: 0 });
  const opened = settleLockerRoom(broken);
  assert.deepEqual(lockerRoomState(opened).mend[KID].game, lockerBoard(opened).games, "the window opens the first time anyone looks after the break");
  return opened;
}

test("real minutes over a whole window make up for one broken promise, and then he takes a plain explanation again", () => {
  const c = letDown();
  assert.ok(N > W, "trust takes longer to win back than a promise takes to be judged");
  assert.equal(record(settleLockerRoom(play(c, 10, { 8: 10 }))).forgiven, 0, "ten good games, even a full promise window and more, are not yet trust");
  const almost = settleLockerRoom(play(c, N - 1, { 8: 10 }));
  assert.equal(record(almost).forgiven, 0, "one game short of the window: nothing yet");
  const done = settleLockerRoom(play(almost, 1, { 8: 10 }));
  assert.deepEqual(record(done), { kept: 0, broken: 1, forgiven: 1 }, "the broken one stays on the record, and is made up for");
  assert.equal(owedBroken(record(done)), 0);
  assert.equal(explanationRefusal(CALM, record(c)), "record", "before: the record is against you");
  assert.equal(explanationRefusal(CALM, record(done)), null, "after: not held against you any more");
  assert.equal(lockerRoomState(done).mend[KID], undefined, "he owes nothing now, so he keeps no window");
});

test("the minutes must be real: a window at what he got before (or at half of what his rank gets) earns nothing, and the window rolls on", () => {
  const c = letDown();
  const still = settleLockerRoom(play(c, N, { 8: 3 }));
  assert.equal(record(still).forgiven, 0);
  assert.equal(lockerRoomState(still).mend[KID].game, lockerBoard(still).games, "a failed window is thrown away and a new one starts");
  const half = settleLockerRoom(play(c, N, { 8: 5 })); // 5 of the 10 his rank gets: under the 0.85 line
  assert.equal(record(half).forgiven, 0);
  const closeEnough = settleLockerRoom(play(c, N, { 8: 9 })); // 9 of 10 = 0.9
  assert.equal(record(closeEnough).forgiven, 1);
});

test("nothing but minutes earns it: talking, turning him down, or a long wait with the same minutes does not", () => {
  let c = letDown();
  for (let i = 0; i < 4; i += 1) {
    c = play(c, N, { 8: 3 });
    if (lockerBoard(c).asked.some((x) => x.bref === KID)) c = declineTalk(c, KID);
    c = settleLockerRoom(c);
  }
  assert.equal(record(c).forgiven, 0, "four windows of the same bench, with the talks answered: still owed");
});

test("one set of minutes is paid once: a window that holds an open promise is thrown away (the promise judges those minutes)", () => {
  const c = letDown();
  const season = play(c, N, { 8: 10 }).season;
  const room = lockerRoomState(c);
  const withOpen = { ...room, promises: [...room.promises, { id: "x", bref: KID, status: "open", kind: "minutes" }] };
  const out = mendTrust(season, season.teams.T3.players, withOpen);
  assert.equal(out.forgiven[KID], undefined, "no credit while a promise is open");
  assert.equal(out.mend[KID].game, lockerBoard(play(c, N, { 8: 10 })).games, "and the window starts again after it");
  const free = mendTrust(season, season.teams.T3.players, room);
  assert.equal(free.forgiven[KID], 1, "the same minutes with no promise open do count");
});

test("a hurt man, a man outside any role, or a new season does not advance a window", () => {
  const c = letDown();
  const hurt = play(c, N, { 8: 10 });
  hurt.season.teams.T3.players[8].injuredGames = 3;
  assert.equal(record(settleLockerRoom(hurt)).forgiven, 0, "no verdict on a man who could not play");
  const next = play(c, N, { 8: 10 });
  next.season.year += 1;
  const rolled = settleLockerRoom(next);
  assert.equal(record(rolled).forgiven, 0, "a window never spans two seasons");
  assert.equal(lockerRoomState(rolled).mend[KID].year, next.season.year);
});

test("it never exceeds what was broken, is safe to repeat, and survives a save round trip", () => {
  const c = letDown();
  const done = settleLockerRoom(play(c, N, { 8: 10 }));
  assert.equal(settleLockerRoom(done), done, "settling again with nothing new changes nothing");
  assert.deepEqual(lockerRoomState(text(done)), lockerRoomState(done));
  assert.equal(recordWith({ promises: lockerRoomState(c).promises, forgiven: { [KID]: 9 } }, KID).forgiven, 1, "capped at the one that was broken");
  const again = settleLockerRoom(play(done, N, { 8: 10 }));
  assert.equal(record(again).forgiven, 1, "owing nothing, a further window adds nothing");
});

test("a corrupt save reads as no recovery, never throws, and never invents credit", () => {
  const c = text(letDown());
  c.management.lockerRoom.forgiven = { [KID]: "lots", a: -2, b: 1.9, c: null, d: [1] };
  c.management.lockerRoom.mend = { [KID]: "x", a: null, b: { year: 1, game: -1, minutes: 5 }, ok: { year: 2030, game: 4, minutes: 12 } };
  const state = lockerRoomState(c);
  assert.deepEqual(state.forgiven, { b: 1 }, "only whole positive counts survive");
  assert.deepEqual(Object.keys(state.mend), ["ok"], "only a real window survives");
  assert.doesNotThrow(() => settleLockerRoom(c));
  assert.equal(record(settleLockerRoom(c)).forgiven, 0);
});

test("a man who never got the role is not asked for trust he does not owe: no break, no window", () => {
  const calm = swapIn(lockerCareer({ minutes: { 2: 30 } }, PACE), 2, CALM);
  assert.deepEqual(lockerRoomState(settleLockerRoom(calm)).mend ?? {}, {}, "nothing owed, nothing tracked");
});
