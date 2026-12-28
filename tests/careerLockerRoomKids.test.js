import test from "node:test";
import assert from "node:assert/strict";
import { lockerBoard, makePromise, settleLockerRoom } from "../js/modes/careerLockerRoom.js";
import { LOCKER_RULE, ROLE_GAP, promisedMinutes } from "../js/career/lockerRoom.js";
import { lockerCareer, play } from "./helpers/lockerRoomFixture.js";

// GM2-S3 (B276): the minutes talk reaches a young man who wants to grow even from the end of the bench.
// B401: what a young man should get is what the league's men at his rank get. Here the league's 9th and 10th men play 10 (a 1996-style bench); the user's own p8 and p9
// are on 5, outside the top 8, where the base talk never looks at an adult. A kid on the league's own bench minutes is NOT neglected.
const PACE = [30, 30, 30, 30, 30, 22, 22, 22, 10, 10];
const career = (options) => lockerCareer(options, PACE);
const K = LOCKER_RULE.kid;
const LINE = 10 * ROLE_GAP.line; // his ask line: 6 a game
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
  assert.equal(ask.wanted, 10, "what the league's men at his rank get");
  assert.equal(ask.actual, 5);
  assert.equal(ask.promisedMpg, promisedMinutes({ wanted: 10 }));
  assert.equal(ask.promisedMpg, 6, "the floor is never under the line of what his rank gets, so keeping it lifts him out of the gap");
  assert.deepEqual(ask.focus.includes("development"), true, "the card can show why: growth leads his own character");
});

test("every gate holds: age, his own character, the line itself, and a record that means something", () => {
  assert.deepEqual(asked(career({ ages: { 8: K.maxAge } })), [`minutes:${KID}`], "22 is still young");
  assert.deepEqual(asked(career({ ages: { 8: K.maxAge + 1 } })), [], "23 is not: the line is drawn at 22");
  assert.deepEqual(asked(withKid({ status: { 8: "high" } })), [], "young, but his character is about status, not growth: he says nothing");
  assert.deepEqual(asked(withKid({ minutes: { 8: LINE } })), [], "right at the line he is not short: it is strictly below");
  assert.deepEqual(asked(withKid({ minutes: { 8: LINE - 0.5 } })), [`minutes:${KID}`]);
  assert.deepEqual(asked(withKid({ minutes: { 8: 10 } })), [], "on exactly what the league's 9th men get he is not neglected: a bench man is not a grievance");
  assert.deepEqual(asked(withKid({ games: LOCKER_RULE.minTeamGames - 1 })), [], "too early: a minutes line is noise");
  const hurt = withKid();
  hurt.season.teams.T3.players[8].injuredGames = 3;
  assert.deepEqual(asked(hurt), [], "a hurt man is not neglected");
});

test("inside the top 8 a young man asks by his rank's own line, not the kid's", () => {
  const [ask] = lockerBoard(career({ ages: { 6: 20 }, minutes: { 6: 9 } })).asked;
  assert.equal(ask.bref, "T3-p6");
  assert.equal(ask.kid, false);
  assert.equal(ask.wanted, 22, "rank 6 gets 22 in this league, whatever his age");
  assert.deepEqual(asked(career({ ages: { 6: 20 }, minutes: { 6: 14 } })), [], "14 is above his rank's line (13.2)");
  assert.deepEqual(asked(career({ ages: { 6: 20 }, minutes: { 6: 13 } })), ["minutes:T3-p6"]);
});

test("the promise is judged on his real minutes in every team game of the window, kept or broken exactly once", () => {
  const made = makePromise(withKid(), KID);
  const [open] = lockerBoard(made).open;
  assert.deepEqual(open.check, { type: "minutes", minGames: W, minMpg: 6, dueAfterGames: W });
  assert.deepEqual(asked(made), [], "once promised he stops asking");

  const kept = settleLockerRoom(play(made, W, { 8: 9 }));
  assert.equal(lockerBoard(kept).settled[0].status, "fulfilled");
  assert.equal(kept.season.teams.T3.players[8].morale, 54, "kept: morale +4");
  assert.equal(settleLockerRoom(kept), kept, "settling again changes nothing");

  assert.equal(lockerBoard(settleLockerRoom(play(made, W, { 8: 6 }))).settled[0].status, "fulfilled", "exactly the floor is kept");
  const broken = settleLockerRoom(play(made, W, { 8: 5 }));
  assert.equal(lockerBoard(broken).settled[0].status, "broken", "5 a game is under the floor of 6");
  assert.equal(broken.season.teams.T3.players[8].morale, 42, "broken: morale -8");

  const sat = settleLockerRoom(play(play(made, W / 2, { 8: 10 }), W / 2, { 8: 0 }));
  assert.equal(lockerBoard(sat).settled[0].status, "broken", "four good games and four he sat average 5, under the floor of 6: a game he sits counts zero");
});

test("a man who is not short of minutes cannot be promised anything, and only whoever sets the rotation can promise", () => {
  assert.throws(() => makePromise(withKid({ minutes: { 8: LINE + 1 } }), KID), /not asking/);
  assert.throws(() => makePromise(withKid({ role: "GM" }), KID));
});

test("the calibration is pinned: change these numbers only with a new per-era measurement (scripts/measure/gm-role-talk.mjs)", () => {
  assert.deepEqual({ ...LOCKER_RULE.kid }, { maxAge: 22 });
  assert.equal(LOCKER_RULE.margin, 4);
  // The talk reads the same signal as the contract from an EARLIER (higher) line, so everyone the contract would flag has been able to ask first.
  assert.deepEqual({ ...ROLE_GAP }, { minGames: 20, line: 0.6, watchLine: 0.85, minSample: 10 });
  assert.ok(ROLE_GAP.watchLine > ROLE_GAP.line);
});
