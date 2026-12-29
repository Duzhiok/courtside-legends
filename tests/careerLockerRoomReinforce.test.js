import test from "node:test";
import assert from "node:assert/strict";
import { declineTalk, lockerBoard, makePromise, settleLockerRoom } from "../js/modes/careerLockerRoom.js";
import { LOCKER_RULE } from "../js/career/lockerRoom.js";
import { card, lockerCareer as career, play } from "./helpers/lockerRoomFixture.js";

const R = LOCKER_RULE.reinforce;
const STAR = "T3-p0";
const losing = (extra = {}) => career({ games: 20, wins: 6, titleStar: true, ...extra });
const asked = (c) => lockerBoard(c).asked.map((x) => `${x.kind}:${x.bref}`);

/** `n` more team games with the team still losing (play() would add wins). */
function stillLosing(c, n) {
  const next = play(c, n, {});
  next.season.standings.T3 = { ...next.season.standings.T3, w: 6, l: 14 + n };
  return next;
}

/** Someone joins the user team: on the roster, and in the season's own transaction log (the way the market writes it). */
function arrive(c, id, rating, entry = { type: "sign", playerId: id }) {
  const next = structuredClone(c);
  next.season.teams.T3.players.push(card(id, rating));
  next.season.tradeLog = [...(next.season.tradeLog || []), { year: 2030, day: 1, ...entry }];
  return next;
}

test("the title-minded star asks what the plan is only when the team is really losing", () => {
  assert.deepEqual(asked(career({ games: 20, titleStar: true })), [], "a .500 team: no talk");
  assert.deepEqual(asked(career({ games: 20, wins: 6 })), [], "losing, but nobody in the top 3 is title-minded");
  assert.deepEqual(asked(losing({ games: R.minTeamGames - 1 })), [], "too early: a record is noise");
  const [ask] = lockerBoard(losing()).asked;
  assert.equal(ask.kind, "reinforce");
  assert.equal(ask.bref, STAR);
  assert.equal(ask.w + ask.l, 20);
  assert.equal(ask.minOvr, 78, "the bar is the team's own 4th-best player (90, 86, 82, 78)");
  assert.equal(ask.promisedMpg, null);
});

test("a long losing run under .500 also counts, a long run at or above .500 does not", () => {
  const run = (wins, streak) => { const c = career({ games: 20, wins, titleStar: true }); c.season.standings.T3.streak = streak; return c; };
  assert.deepEqual(asked(run(8, -5)), [`reinforce:${STAR}`]);
  assert.deepEqual(asked(run(10, -5)), [], "10-10 is not losing");
  assert.deepEqual(asked(run(8, -4)), [], "a run of four is not yet a run");
});

test("a reinforcement promise: saved, cooldown, not asked again, and a refusal also starts the cooldown", () => {
  const c = losing();
  const made = makePromise(c, STAR);
  const [promise] = lockerBoard(made).open;
  assert.equal(promise.kind, "reinforce");
  assert.deepEqual(promise.check, { type: "reinforce", minOvr: 78, dueAfterGames: R.windowGames });
  assert.deepEqual(asked(made), []);
  assert.equal(c.management.lockerRoom, undefined, "the input is untouched");
  const turned = declineTalk(c, STAR);
  assert.deepEqual(asked(turned), []);
  assert.deepEqual(asked(stillLosing(turned, R.cooldownGames - 1)), [], "still cooling down");
  assert.deepEqual(asked(stillLosing(turned, R.cooldownGames)), [`reinforce:${STAR}`], "asks again once it has passed");
});

test("kept: a signing rated at the bar, made AFTER the promise, still on the roster; morale +4 and counted once", () => {
  const made = makePromise(losing(), STAR);
  const done = arrive(made, "FA1", 80);
  const [settled] = lockerBoard(done).settled;
  assert.equal(settled.status, "fulfilled");
  assert.equal(settled.pending, true);
  const written = settleLockerRoom(done);
  assert.equal(written.management.lockerRoom.kept, 1);
  assert.equal(written.season.teams.T3.players.find((p) => p.bref === STAR).morale, 54);
  assert.equal(settleLockerRoom(written), written, "settling again changes nothing");
  assert.deepEqual(lockerBoard(written).record, { kept: 1, broken: 0 });
});

test("a trade (and a three-team deal) counts through what you got", () => {
  const traded = arrive(makePromise(losing(), STAR), "TR1", 85, { type: "trade", get: [{ id: "TR1" }] });
  assert.equal(lockerBoard(traded).settled[0].status, "fulfilled");
  const three = arrive(makePromise(losing(), STAR), "TR3", 85, { type: "trade_3team", get: [{ id: "TR3" }] });
  assert.equal(lockerBoard(three).settled[0].status, "fulfilled");
});

test("not kept: a deal done BEFORE the promise, an arrival below the bar, or an arrival who has gone again", () => {
  const before = arrive(losing(), "OLD", 88); // already done when he asks
  const withOld = makePromise(before, STAR);
  const late = play(withOld, R.windowGames, {});
  assert.equal(lockerBoard(late).settled[0].status, "broken", "a window with nothing new in it");
  const weak = play(arrive(makePromise(losing(), STAR), "WEAK", 70), R.windowGames, {});
  assert.equal(lockerBoard(weak).settled[0].status, "broken", "70 is below the 78 bar");
  const gone = arrive(makePromise(losing(), STAR), "GONE", 85);
  gone.season.teams.T3.players = gone.season.teams.T3.players.filter((p) => p.id !== "GONE");
  assert.equal(lockerBoard(play(gone, R.windowGames, {})).settled[0].status, "broken");
  const written = settleLockerRoom(late);
  assert.equal(written.management.lockerRoom.broken, 1);
  assert.equal(written.season.teams.T3.players.find((p) => p.bref === STAR).morale, 42);
});

test("who may promise: it takes trade + signing powers (a GM), not the rotation (a coach); too few games left blocks it", () => {
  assert.throws(() => makePromise(losing({ role: "COACH" }), STAR), { name: "CareerPermissionError" });
  assert.throws(() => declineTalk(losing({ role: "COACH" }), STAR), { name: "CareerPermissionError" });
  assert.doesNotThrow(() => makePromise(losing({ role: "GM" }), STAR));
  assert.equal(lockerBoard(losing({ left: R.windowGames - 1 })).asked[0].block, "season-ending");
  assert.throws(() => makePromise(losing({ left: R.windowGames - 1 }), STAR), /season-ending/);
});

test("he is not asked while hurt, and one open reinforcement promise at a time", () => {
  const hurt = losing();
  hurt.season.teams.T3.players[0].injuredGames = 4;
  assert.deepEqual(asked(hurt), [], "his injury also keeps the next title-minded man out: only the star is title-minded here");
  assert.deepEqual(asked(makePromise(losing(), STAR)), []);
});

test("one thing at a time per man: while he is short of minutes he raises that, and the plan waits", () => {
  const both = losing({ minutes: { 0: 5 } });
  assert.deepEqual(asked(both), [`minutes:${STAR}`]);
  assert.doesNotThrow(() => makePromise(both, STAR), "the answer goes to the minutes talk, not the plan");
});

test("the club answers for ONE plan talk per cooldown: turning the star down does not summon the next title-minded man", () => {
  const c = losing();
  const second = c.season.teams.T3.players[1];
  second.age = 33;
  second.intangibles = { winningImpact: 100 };
  assert.deepEqual(asked(c), [`reinforce:${STAR}`], "the best of them speaks first");
  const turned = declineTalk(c, STAR);
  assert.deepEqual(asked(turned), [], "nobody else steps in");
  assert.equal(asked(stillLosing(turned, R.cooldownGames - 1)).length, 0, "still inside the cooldown");
  assert.equal(asked(stillLosing(turned, R.cooldownGames)).length, 1, "after the cooldown one man asks again");
});

test("the board says when the club is over the soft cap, by the same test the market uses to refuse a signing", () => {
  const withSalaries = (each) => {
    const c = losing();
    c.season.teams.T3.players.forEach((p) => { p.salary = each; });
    return c;
  };
  assert.equal(lockerBoard(withSalaries(400)).overCap, true, "10 x 400 is far over the era soft cap (2031: 2800)");
  assert.equal(lockerBoard(withSalaries(280)).overCap, true, "exactly at the cap already counts: the market refuses above-minimum deals at pay >= cap");
  assert.equal(lockerBoard(withSalaries(270)).overCap, false, "just under the cap");
  assert.equal(lockerBoard({ ...losing(), season: undefined }).overCap, false, "a save with no season reads as not over");
});
