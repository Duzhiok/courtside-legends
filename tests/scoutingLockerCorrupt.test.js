// B322: B319 findings ⑥⑦ trivial subset, plus the two B321 residuals.
// careerScouting threw on a null career/season in careerDraftSeed, returned
// a corrupt live draft's prospects raw (non-array / null entries threw
// downstream reading prospectId), let Infinity/negative/string w-l mint
// earned points, counted forged "__proto__" level/workout keys as spent and
// let available go negative. careerLockerRoom passed kept/broken
// Infinity/negative/fraction/string through raw, threw on a non-array
// roster / null player / null promise, double-counted a duplicated open
// promise id (kept/broken and morale), and threw on a null concern.
// acceptPoachOffer still read a corrupt eventLog raw via careerPerformance
// and burnedBridgeTeamIds threw on a null stint. Corrupt inputs now fall
// back to existing defaults/empty/inert shapes; nothing is fabricated and
// valid inputs stay byte-identical.
import test from "node:test";
import assert from "node:assert/strict";
import { SCOUTING_RULE } from "../js/engine/draftScouting.js";
import {
  careerDraftSeed, scoutingBoard, scoutingBudget, scoutingClass, scoutProspect,
} from "../js/modes/careerScouting.js";
import {
  lockerBoard, lockerRoomState, makePromise, requireToAnswer, settleLockerRoom,
} from "../js/modes/careerLockerRoom.js";
import { acceptPoachOffer, maybeCreatePoachOffer } from "../js/modes/poaching.js";
import { burnedBridgeTeamIds } from "../js/career/stints.js";
import { lockerCareer, play } from "./helpers/lockerRoomFixture.js";
import { poachReadyRoot, rootWithPoachRoll } from "./helpers/careerFixtures.js";

const scoutCareer = (patch = {}) => ({
  careerId: "c1",
  role: "GM",
  management: {},
  season: { year: 2030, userTeamId: "B", standings: { B: { w: 0, l: 0 } }, teams: { B: { players: [] } } },
  ...patch,
});
const liveDraft = (prospects) => scoutCareer({
  management: { draft: { year: 2030, status: "in_progress", scouting: SCOUTING_RULE, seed: "s", prospects } },
});

test("anchor: valid seed, budget, locker state and bridges are unchanged", () => {
  assert.equal(careerDraftSeed(scoutCareer()), "c1:2030:draft");
  assert.deepEqual(scoutingBudget(scoutCareer()), { earned: 2, spent: 0, available: 2 });
  const c = lockerCareer();
  c.management.lockerRoom = { talks: {}, promises: [], kept: 3, broken: 1 };
  assert.deepEqual(lockerRoomState(c), { talks: {}, promises: [], answers: [], kept: 3, broken: 1, forgiven: {}, mend: {} }, "an old save without answers reads as none");
  assert.deepEqual(burnedBridgeTeamIds({ coach: { stints: [{ reason: "poached", teamId: "T1" }, { reason: "fired", teamId: "T2" }] } }), ["T1"]);
});

test("careerDraftSeed: null career / null season reads inert, never throws", () => {
  assert.equal(careerDraftSeed(null), "undefined:undefined:draft");
  assert.equal(careerDraftSeed({ careerId: "c1", season: null }), "c1:undefined:draft");
  assert.equal(careerDraftSeed(undefined), "undefined:undefined:draft");
});

test("scoutingClass: corrupt live prospects read as the real entries only", () => {
  for (const bad of ["abc", 42, { 0: { prospectId: "p1" } }, null]) {
    assert.deepEqual(scoutingClass(liveDraft(bad)).prospects, [], String(bad));
  }
  const mixed = liveDraft([null, "junk", 42, {}, { prospectId: "p1", name: "P1" }, null]);
  assert.deepEqual(scoutingClass(mixed).prospects.map((p) => p.prospectId), ["p1"]);
  assert.deepEqual(scoutingBoard(liveDraft([null])).rows, [], "board over junk-only class is empty, not a throw");
  assert.throws(() => scoutProspect(liveDraft([null]), "p1"), /not in the class/);
});

test("scoutingBudget: Infinity/negative/string w-l cannot mint earned points", () => {
  for (const record of [{ w: Infinity, l: 0 }, { w: 0, l: Infinity }, { w: -50, l: -50 }, { w: "82", l: "0" }, { w: NaN, l: null }]) {
    const c = scoutCareer();
    c.season.standings.B = record;
    assert.equal(scoutingBudget(c).earned, 2, JSON.stringify(record));
  }
});

test("scoutingBudget: forged prototype keys do not spend, available never negative", () => {
  const c = scoutCareer();
  c.management.scouting = {
    year: 2030,
    levels: JSON.parse('{"__proto__":3,"constructor":3}'),
    workouts: JSON.parse('{"__proto__":{"line":{}},"constructor":{"line":{}}}'),
  };
  assert.deepEqual(scoutingBudget(c), { earned: 2, spent: 0, available: 2 });
  const overspent = scoutCareer();
  overspent.management.scouting = { year: 2030, levels: { a: 3, b: 3 }, workouts: {} };
  const budget = scoutingBudget(overspent);
  assert.equal(budget.spent, 12);
  assert.equal(budget.available, 0, "overspent blocks at zero, never displays negative");
});

test("lockerRoomState: kept/broken corrupt values fall back to zero counts", () => {
  for (const bad of [Infinity, -3, "3", NaN, null, {}]) {
    const c = lockerCareer();
    c.management.lockerRoom = { talks: {}, promises: [], kept: bad, broken: bad };
    assert.deepEqual([lockerRoomState(c).kept, lockerRoomState(c).broken], [0, 0], String(bad));
  }
  const frac = lockerCareer();
  frac.management.lockerRoom = { talks: {}, promises: [], kept: 2.9, broken: 1.1 };
  assert.deepEqual([lockerRoomState(frac).kept, lockerRoomState(frac).broken], [2, 1]);
});

test("lockerBoard: non-array roster, null players and null promises never throw", () => {
  for (const bad of ["abc", 42, { 0: {} }]) {
    const c = lockerCareer();
    c.season.teams.T3.players = bad;
    c.management.lockerRoom = { talks: {}, promises: [null, "junk"], kept: 0, broken: 0 };
    const board = lockerBoard(c);
    assert.deepEqual(board.asked, [], String(bad));
    assert.deepEqual(board.open, []);
    assert.deepEqual(board.settled, []);
  }
  const mixed = lockerCareer({ minutes: { 1: 14 } });
  mixed.season.teams.T3.players = [null, ...mixed.season.teams.T3.players, null];
  mixed.management.lockerRoom = { talks: {}, promises: [null], kept: 0, broken: 0 };
  assert.deepEqual(lockerBoard(mixed).asked.map((x) => x.bref), ["T3-p1"], "real men still ask");
});

test("settleLockerRoom: null promises ignored, duplicate open id counted once", () => {
  const made = makePromise(lockerCareer({ minutes: { 1: 14 } }), "T3-p1");
  const done = play(made, 20, { 1: 28 });
  const promise = done.management.lockerRoom.promises[0];
  done.management.lockerRoom.promises = [null, promise, structuredClone(promise), "junk"];
  const settled = settleLockerRoom(done);
  assert.deepEqual(lockerBoard(settled).record, { kept: 1, broken: 0 }, "one promise, one count");
  const card1 = settled.season.teams.T3.players.find((x) => x.bref === "T3-p1");
  assert.equal(card1.morale, 54, "morale moved once (+4), not twice");
  assert.equal(settleLockerRoom(settled), settled, "settling again is a no-op");
});

test("requireToAnswer: a null concern falls to the minutes capability, never throws raw", () => {
  const c = lockerCareer(); // GM_COACH can set the rotation
  assert.doesNotThrow(() => requireToAnswer(c, null));
  assert.doesNotThrow(() => requireToAnswer(c, undefined));
});

test("B321 residuals: acceptPoachOffer reads a corrupt eventLog cleaned; null stint is no bridge", () => {
  const root = rootWithPoachRoll(poachReadyRoot(), maybeCreatePoachOffer, true);
  for (const bad of ["junk", [null, 42], null]) {
    const corrupt = { ...root, story: { ...root.story, eventLog: bad } };
    const out = acceptPoachOffer(corrupt);
    assert.equal(out.story.employer, root.story.poachOffer.teamId, String(bad));
  }
  assert.deepEqual(burnedBridgeTeamIds({ coach: { stints: [null, "junk", { reason: "poached", teamId: "T9" }] } }), ["T9"]);
});
