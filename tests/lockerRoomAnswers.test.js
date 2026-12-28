/**
 * B401 first playable slice, rules side: a man slips below what the league's men at his rank get, asks for a talk, the manager answers (promise / explain /
 * turn down), the real minutes that follow decide whether he was lied to, and his attitude to the manager follows what was DONE. Plus the guards that keep
 * it honest: the talk and the contract read one signal, an answer never moves an attribute, nothing can be farmed, a save survives a round trip.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { declineTalk, explainRole, lockerBoard, lockerRoomState, makePromise, settleLockerRoom } from "../js/modes/careerLockerRoom.js";
import { LOCKER_RULE, ROLE_GAP, concerns, explanationRefusal, promisedMinutes, recordWith, roleGap, rankBaseline, takesExplanation, watchList } from "../js/career/lockerRoom.js";
import { lockerCareer, play, swapIn, withFocus } from "./helpers/lockerRoomFixture.js";

const ROOM = (c) => c.season.teams.T3.players;
const asked = (c) => lockerBoard(c).asked.map((x) => x.bref);
const W = LOCKER_RULE.windowGames;
const COOL = LOCKER_RULE.cooldownGames;
// A league whose 9th and 10th men play 10: a young man on 3 is neglected, one on 10 is a bench man like the rest.
const PACE = [30, 30, 30, 30, 30, 22, 22, 22, 10, 10];
const KID = "T3-p8";
const rookieCareer = (minutes = 3) => lockerCareer({ ages: { 8: 20 }, minutes: { 8: minutes } }, PACE);
const text = (c) => JSON.parse(JSON.stringify(c)); // what a save and a reload do to a career

/** A starter (p2) whose character is about neither growth nor status: he can take a plain explanation. `minutes` is what he really plays against the 30 his rank gets. */
const CALM = withFocus("professionalism", { not: ["development", "roleAmbition"], base: 82 });
const calmCareer = (minutes) => swapIn(lockerCareer({ minutes: { 2: minutes } }, PACE), 2, CALM);

test("the slice: a rookie left on the bench asks, the manager promises, the minutes really change, he judges the manager by it, and a reloaded save remembers", () => {
  const c = rookieCareer(3);
  assert.deepEqual(asked(c), [KID], "3 against the 10 his rank gets: he asks without anybody pressing a button");
  const ask = lockerBoard(c).asked[0];
  assert.equal(ask.kid, true);
  assert.deepEqual([ask.actual, ask.wanted], [3, 10]);

  const made = makePromise(c, KID);
  assert.equal(lockerBoard(made).answers[0].kind, "promise");
  // The manager really changes the rotation: over the window he plays 9 a game (the promised floor is 7).
  const done = play(made, W, { 8: 9 });
  const settled = settleLockerRoom(done);
  assert.equal(lockerBoard(settled).settled[0].status, "fulfilled");
  const kid = ROOM(settled)[8];
  assert.equal(kid.morale, 54, "kept: his morale is up 4 and that is all");
  assert.equal(kid.scoring, ROOM(c)[8].scoring, "no attribute moved");
  assert.deepEqual(recordWith(lockerRoomState(settled), KID), { kept: 1, broken: 0, forgiven: 0 }, "his attitude to YOU is what you did");

  const reloaded = text(settled);
  assert.deepEqual(lockerRoomState(reloaded), lockerRoomState(settled), "a save round trip keeps the talks, promises and answers");
  assert.deepEqual(lockerBoard(reloaded).record, { kept: 1, broken: 0 });
  assert.equal(lockerBoard(reloaded).answers[0].name, KID);
});

test("the same rookie when the manager breaks his word: broken, morale down, and the record he judges the next answer by is now against you", () => {
  const made = makePromise(rookieCareer(3), KID);
  const done = settleLockerRoom(play(made, W, { 8: 3 })); // the rotation never changed
  assert.equal(lockerBoard(done).settled[0].status, "broken");
  assert.equal(ROOM(done)[8].morale, 42);
  assert.deepEqual(recordWith(lockerRoomState(done), KID), { kept: 0, broken: 1, forgiven: 0 });
  // He is wary now: even a calm man would refuse a plain explanation from someone who let him down.
  assert.equal(takesExplanation(CALM, { kept: 0, broken: 0 }), true, "a calm man with no record against you takes it");
  assert.equal(takesExplanation(CALM, recordWith(lockerRoomState(done), KID)), false, "but not once you have broken a promise to him (the record the rookie now has)");
  assert.equal(takesExplanation(CALM, { kept: 1, broken: 1 }), true, "kept once, broken once: not worse than even");
});

test("explaining his role: a calm man takes it and stays quiet twice as long; nothing else changes (no morale, no promise, no attribute)", () => {
  const c = calmCareer(3); // a starter on 3 against 30
  const calmMan = CALM;
  assert.deepEqual(asked(c), [calmMan.bref]);
  const done = explainRole(c, calmMan.bref);
  assert.equal(lockerBoard(done).answers[0].accepted, true);
  assert.equal(ROOM(done)[2].morale, undefined, "taking it costs and earns nothing");
  assert.equal(ROOM(done)[2].scoring, ROOM(c)[2].scoring);
  assert.equal(lockerBoard(done).open.length, 0, "an explanation promises nothing, so nothing can be kept or broken");
  assert.deepEqual(asked(done), []);
  assert.deepEqual(asked(play(done, COOL, { 2: 3 })), [], "one cooldown later he is still quiet: the stamp is a longer silence");
  assert.deepEqual(asked(play(done, 2 * COOL, { 2: 3 })), [calmMan.bref], "after twice the cooldown, if nothing changed, he asks again");
  assert.equal(c.management.lockerRoom, undefined, "the input career is untouched");
});

test("explaining to a man who needs a real chance (growth) is brushed off: morale -3, the ordinary cooldown, and it is on the record", () => {
  const done = explainRole(rookieCareer(3), KID);
  assert.equal(lockerBoard(done).answers[0].accepted, false);
  assert.equal(ROOM(done)[8].morale, 47, "50 - 3");
  assert.equal(ROOM(done)[8].scoring, ROOM(rookieCareer(3))[8].scoring);
  assert.deepEqual(asked(play(done, COOL, { 8: 3 })), [KID], "back after the plain cooldown: no free peace");
  // Status-minded men too: roleAmbition is not a character that settles for a speech.
  const status = lockerCareer({ minutes: { 2: 3 }, status: { 2: "high" } }, PACE);
  assert.equal(takesExplanation(ROOM(status)[2], { kept: 0, broken: 0 }), false);
});

test("nothing can be farmed: explain, promise and decline each need a talk he is really asking for, and a man is asked once per cooldown", () => {
  const c = lockerCareer({ minutes: { 2: 3 } }, PACE);
  const once = explainRole(c, "T3-p2");
  assert.throws(() => explainRole(once, "T3-p2"), /not asking/, "no second talk while the first is cooling");
  assert.throws(() => makePromise(once, "T3-p2"), /not asking/);
  assert.throws(() => explainRole(c, "T3-p0"), /not asking/, "a man who is not short is not asking");
  assert.throws(() => explainRole(lockerCareer({ minutes: { 2: 3 }, role: "GM" }, PACE), "T3-p2"), "only whoever sets the rotation answers");
  // A refused explanation cannot be repeated for morale either: the cooldown covers it, morale moved once.
  const kid = explainRole(rookieCareer(3), KID);
  assert.throws(() => explainRole(kid, KID), /not asking/);
  assert.equal(ROOM(kid)[8].morale, 47);
});

test("a plan talk has no role to explain", () => {
  const losing = lockerCareer({ games: 40, left: 42, wins: 10, titleStar: true }, PACE);
  const plan = lockerBoard(losing).asked.find((x) => x.kind === "reinforce");
  assert.ok(plan, "fixture: the title-minded star asks what the plan is");
  assert.throws(() => explainRole(losing, plan.bref), /only a playing-time talk/);
});

test("the quiet stage: a man slipping between the line and the watch line is listed but asks nothing; below the line he asks instead", () => {
  const at = (mpg) => lockerCareer({ minutes: { 2: mpg } }, PACE);
  const slipping = at(30 * 0.8); // 0.8: under the watch line (0.85), over the line (0.6)
  assert.deepEqual(lockerBoard(slipping).watching.map((w) => w.bref), ["T3-p2"]);
  assert.deepEqual(asked(slipping), [], "nothing pops up");
  const asking = at(30 * 0.5);
  assert.deepEqual(asked(asking), ["T3-p2"]);
  assert.deepEqual(lockerBoard(asking).watching, [], "once he asks he is no longer only slipping");
  assert.deepEqual(lockerBoard(at(30 * 0.9)).watching, [], "a man at 0.9 is fine");
  // The list is short on purpose, worst first, and never lists a man whose promise is open.
  const many = lockerCareer({ minutes: { 0: 22, 1: 22.5, 2: 23, 3: 23.5, 4: 24 } }, PACE); // five men at 0.73-0.80
  const list = watchList(many.season, ROOM(many), lockerRoomState(many));
  assert.equal(list.length, 3);
  assert.deepEqual(list.map((w) => w.bref), ["T3-p0", "T3-p1", "T3-p2"]);
  assert.equal(watchList(many.season, ROOM(many), { promises: [{ bref: "T3-p0", status: "open" }] }).some((w) => w.bref === "T3-p0"), false);
});

test("one signal, two readers (one line): whoever the contract would call neglected has already been able to ask; keeping the promise lifts him out of the gap", () => {
  const baselineFor = (c) => rankBaseline(c.season);
  for (let tenths = 0; tenths <= 300; tenths += 5) {
    const c = lockerCareer({ minutes: { 2: tenths / 10 } }, PACE);
    const contract = roleGap(c.season, ROOM(c)[2], 2, baselineFor(c), ROLE_GAP.line);
    const talking = concerns(c.season, ROOM(c), lockerRoomState(c)).some((x) => x.bref === "T3-p2");
    if (contract?.short) assert.equal(talking, true, `${tenths / 10} mpg: the contract flags him, so the room must have heard from him first`);
  }
  for (let wanted = 1; wanted <= 40; wanted += 1) {
    const floor = promisedMinutes({ wanted });
    assert.ok(floor / wanted >= ROLE_GAP.line - 1e-9 || floor >= wanted, `wanted ${wanted}: a kept floor of ${floor} is not under the line`);
    assert.ok(floor >= wanted - LOCKER_RULE.margin);
  }
});

test("a young development-minded man outside the top 8 asks only against the league's own bench: on its minutes he is a bench man, not a grievance", () => {
  const kid = withFocus("development", { not: ["championship"], base: 50, extra: { age: 20 } });
  assert.ok(kid, "fixture");
  assert.deepEqual(asked(rookieCareer(10)), [], "10 against the 10 a rank-9 man gets in this league");
  assert.deepEqual(asked(rookieCareer(3)), [KID]);
});

test("his record with you counts only his own settled promises: kept and broken, never void or still open, never another man's", () => {
  const promises = ["fulfilled", "broken", "void", "open", "broken"].map((status, i) => ({ id: `a${i}`, bref: "a", status }))
    .concat([{ id: "b0", bref: "b", status: "broken" }, null, "junk"]);
  assert.deepEqual(recordWith({ promises }, "a"), { kept: 1, broken: 2, forgiven: 0 });
  assert.deepEqual(recordWith({ promises }, "b"), { kept: 0, broken: 1, forgiven: 0 });
  assert.deepEqual(recordWith({ promises: "x" }, "a"), { kept: 0, broken: 0, forgiven: 0 }, "a corrupt save reads as no history");
  assert.deepEqual(recordWith(undefined, "a"), { kept: 0, broken: 0, forgiven: 0 });
});

test("every answer is on the record, newest first, and only the last five are shown", () => {
  const first = declineTalk(rookieCareer(3), KID);
  assert.deepEqual(lockerBoard(first).answers.map((a) => [a.kind, a.bref]), [["decline", KID]]);
  const kinds = [];
  let c = rookieCareer(3);
  for (const answer of [(x) => explainRole(x, KID), (x) => declineTalk(x, KID), (x) => makePromise(x, KID)]) {
    c = answer(c);
    kinds.push(lockerBoard(c).answers[0].kind);
    c = settleLockerRoom(play(c, COOL, { 8: 3 })); // time passes, his minutes stay low, the cooldown ends
  }
  assert.deepEqual(kinds, ["explain", "decline", "promise"]);
  assert.deepEqual(lockerBoard(c).answers.map((a) => a.kind), ["promise", "decline", "explain"], "newest first");
  const seven = rookieCareer(3);
  seven.management.lockerRoom = { talks: {}, promises: [], answers: Array.from({ length: 7 }, (_, i) => ({ bref: KID, name: KID, kind: "decline", game: i, year: 2030 })), kept: 0, broken: 0 };
  assert.deepEqual(lockerBoard(seven).answers.map((a) => a.game), [6, 5, 4, 3, 2], "the panel shows the last five, newest first");
});

test("the board says up front whether he will take an explanation, and it is exactly what the click then does", () => {
  const calm = calmCareer(3);
  const kid = rookieCareer(3);
  const item = (c, bref) => lockerBoard(c).asked.find((x) => x.bref === bref);
  assert.equal(item(calm, CALM.bref).explainRefusal, null);
  assert.equal(item(kid, KID).explainRefusal, "character", "a growth-minded man wants a real chance");
  assert.equal(lockerBoard(explainRole(calm, CALM.bref)).answers[0].accepted, item(calm, CALM.bref).explainRefusal === null);
  assert.equal(lockerBoard(explainRole(kid, KID)).answers[0].accepted, item(kid, KID).explainRefusal === null);
});

test("the reason he would refuse names what is true: a broken word comes first, then his own character; no reason for a man who would take it", () => {
  assert.equal(explanationRefusal(CALM, { kept: 0, broken: 1 }), "record");
  assert.equal(explanationRefusal(ROOM(rookieCareer(3))[8], { kept: 0, broken: 1 }), "record", "the record is checked first");
  assert.equal(explanationRefusal(CALM, { kept: 0, broken: 0 }), null);
});
