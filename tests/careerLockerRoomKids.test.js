import test from "node:test";
import assert from "node:assert/strict";
import { lockerBoard, makePromise, settleLockerRoom } from "../js/modes/careerLockerRoom.js";
import { LOCKER_RULE, promisedMinutes } from "../js/career/lockerRoom.js";
import { PLAYER_ROLES } from "../js/data/playerMinutes.js";
import { career, play } from "./helpers/lockerRoomFixture.js";

// GM2-S3 (B276): the minutes talk reaches a young man who wants to grow even from the end of the bench.
// In the fixture p8 and p9 are the 9th and 10th men (rank 8 and 9, 5 minutes a game): outside the top 8 the base talk never looks at them.
const K = LOCKER_RULE.kid;
const W = LOCKER_RULE.windowGames;
const KID = "T3-p8";
const asked = (c) => lockerBoard(c).asked.map((x) => `${x.kind}:${x.bref}`);
const withKid = (extra = {}) => career({ ages: { 8: 20 }, ...extra });

test("a young man who wants to grow asks from the end of the bench; the adult beside him does not", () => {
  assert.deepEqual(asked(career()), [], "an adult out there asks for nothing: the base talk stops at the top 8");
  const [ask, ...others] = lockerBoard(withKid()).asked;
  assert.deepEqual(others, [], "only the kid: p9 is an adult on the same 5 minutes");
  assert.equal(ask.kind, "minutes", "the same talk, not a new kind");
  assert.equal(ask.bref, KID);
  assert.equal(ask.kid, true);
  assert.equal(ask.wanted, K.expect);
  assert.equal(ask.actual, 5);
  assert.equal(ask.promisedMpg, promisedMinutes({ wanted: K.expect }), "the floor is what he expects minus the usual margin");
  assert.equal(ask.promisedMpg, 8);
  assert.deepEqual(ask.focus.includes("development"), true, "the card can show why: growth leads his own character");
});

test("every gate holds: age, his own character, the line itself, and a record that means something", () => {
  assert.deepEqual(asked(career({ ages: { 8: K.maxAge } })), [`minutes:${KID}`], "22 is still young");
  assert.deepEqual(asked(career({ ages: { 8: K.maxAge + 1 } })), [], "23 is not: the line is drawn at 22");
  assert.deepEqual(asked(withKid({ status: { 8: "high" } })), [], "young, but his character is about status, not growth: he says nothing");
  assert.deepEqual(asked(withKid({ minutes: { 8: K.trigger } })), [], "right at the line he is not short: it is strictly below");
  assert.deepEqual(asked(withKid({ minutes: { 8: K.trigger - 1 } })), [`minutes:${KID}`]);
  assert.deepEqual(asked(withKid({ games: LOCKER_RULE.minTeamGames - 1 })), [], "too early: a minutes line is noise");
  const hurt = withKid();
  hurt.season.teams.T3.players[8].injuredGames = 3;
  assert.deepEqual(asked(hurt), [], "a hurt man is not neglected");
});

test("inside the top 8 a young man asks by his rank's own line, not the kid's", () => {
  const [ask] = lockerBoard(career({ ages: { 6: 20 }, minutes: { 6: 9 } })).asked;
  assert.equal(ask.bref, "T3-p6");
  assert.equal(ask.kid, false);
  assert.equal(ask.wanted, 16, "rank 6 expects 16, whatever his age");
  assert.deepEqual(asked(career({ ages: { 6: 20 }, minutes: { 6: 11 } })), [], "11 is above his rank's line (10) even though it is below the kid's 12");
});

test("the promise is judged on his real minutes in every team game of the window, kept or broken exactly once", () => {
  const made = makePromise(withKid(), KID);
  const [open] = lockerBoard(made).open;
  assert.deepEqual(open.check, { type: "minutes", minGames: W, minMpg: 8, dueAfterGames: W });
  assert.deepEqual(asked(made), [], "once promised he stops asking");

  const kept = settleLockerRoom(play(made, W, { 8: 9 }));
  assert.equal(lockerBoard(kept).settled[0].status, "fulfilled");
  assert.equal(kept.season.teams.T3.players[8].morale, 54, "kept: morale +4");
  assert.equal(settleLockerRoom(kept), kept, "settling again changes nothing");

  assert.equal(lockerBoard(settleLockerRoom(play(made, W, { 8: 8 }))).settled[0].status, "fulfilled", "exactly the floor is kept");
  const broken = settleLockerRoom(play(made, W, { 8: 7 }));
  assert.equal(lockerBoard(broken).settled[0].status, "broken", "7 a game is under the floor of 8");
  assert.equal(broken.season.teams.T3.players[8].morale, 42, "broken: morale -8");

  const sat = settleLockerRoom(play(play(made, W / 2, { 8: 12 }), W / 2, { 8: 0 }));
  assert.equal(lockerBoard(sat).settled[0].status, "broken", "four good games and four he sat average 6: a game he sits counts zero");
});

test("a man who is not short of minutes cannot be promised anything, and only whoever sets the rotation can promise", () => {
  assert.throws(() => makePromise(withKid({ minutes: { 8: K.trigger + 1 } }), KID), /not asking/);
  assert.throws(() => makePromise(withKid({ role: "GM" }), KID));
});

test("the calibration is pinned: change these numbers only with a new per-era measurement (scripts/measure/gm2-develop.mjs)", () => {
  // In 2014 the engine's bench plays ~10 a game: a line of 8 flagged 53% of clubs (5.4 asks per club-season), a line of 6 flags 11%. Of the men who ask, only 13% reach
  // the floor of 12 - 4 = 8 unaided; a lower floor would make the promise free morale. In 1996/2004 the bench plays ~14 and the talk stays dormant.
  assert.deepEqual({ ...LOCKER_RULE.kid }, { maxAge: 22, expect: 12, trigger: 6 });
  assert.equal(LOCKER_RULE.margin, 4);
  // And nothing else is a second copy of the number: he expects what the bench role is budgeted (the "bench / 12" the development panel prints), and speaks up under half of it.
  assert.equal(LOCKER_RULE.kid.expect, PLAYER_ROLES.bench.wantMin);
  assert.equal(LOCKER_RULE.kid.trigger, PLAYER_ROLES.bench.wantMin / 2);
});
