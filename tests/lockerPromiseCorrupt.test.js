/**
 * B343: trivial safe subset of B342's recorded unrepaired findings ③④.
 * Corrupt lockerRoom / promiseEngine inputs (null, non-array, NaN/Infinity,
 * string-numbers, negative counts) must fall back to existing default/empty/
 * refusal shapes -- never throw, never fabricate a kept/broken verdict.
 * Valid inputs stay byte-identical (anchor test).
 */
import test from "node:test";
import assert from "node:assert/strict";
import {
  rotationRank, promisedMinutes, winPct, teamGames, gamesRemaining,
  rankedRoster, concerns, reinforceConcerns, promiseBlock, newPromise, promiseProgress,
} from "../js/career/lockerRoom.js";
import { canonicalPromise, listCanonicalPromises, settleGamePromises, settleCoachingPromises } from "../js/career/promiseEngine.js";
import { card, lockerCareer } from "./helpers/lockerRoomFixture.js";

const season = (extra = {}) => ({
  userTeamId: "T3", year: 2030,
  standings: { T3: { w: 10, l: 10, streak: 0 } },
  schedule: Array.from({ length: 20 }, () => ({ homeId: "T3", awayId: "T0", played: false })),
  playerSeason: {}, tradeLog: [], ...extra,
});

test("anchor: valid lockerRoom/promise inputs unchanged", () => {
  assert.equal(rotationRank(0), true);
  assert.equal(rotationRank(7), true);
  assert.equal(rotationRank(8), false);
  assert.equal(promisedMinutes({ wanted: 24 }), 20);
  assert.equal(winPct({ w: 3, l: 1 }), 0.75);
  assert.equal(teamGames(season()), 20);
  assert.equal(gamesRemaining(season()), 20);
  const kept = settleCoachingPromises(
    { promises: [{ id: "p", kind: "star-touches", status: "open", threshold: 3 }] },
    { starAttempts: 3 }, { at: 5 });
  assert.equal(kept.state.promises[0].status, "kept");
  const canon = canonicalPromise(
    { id: "i1", kind: "minutes", status: "open", madeAtGame: 2, dueGame: 5, condition: { minCorePtsPerGame: 12, games: 3 } }, "inbox");
  assert.equal(canon.status, "pending");
  assert.deepEqual(canon.evidence.requiredCondition, { type: "core-pts", minCorePtsPerGame: 12, games: 3 });
});

test("③ rotationRank/promisedMinutes: corrupt rank/wanted never read as starter/NaN floor", () => {
  for (const rank of [null, -1, "0", NaN, Infinity, 1.5, undefined, {}]) {
    assert.equal(rotationRank(rank), false, String(rank));
  }
  for (const concern of [null, undefined, {}, { wanted: NaN }, { wanted: "24" }, { wanted: Infinity }]) {
    assert.equal(promisedMinutes(concern), 1, JSON.stringify(concern));
  }
});

test("③ num(): string/boolean/negative counts are not coerced into wins or games", () => {
  assert.equal(winPct({ w: "3", l: 1 }), 0);
  assert.equal(winPct({ w: true, l: 1 }), 0);
  assert.equal(winPct({ w: [5], l: 5 }), 0);
  assert.equal(winPct({ w: -5, l: 5 }), 0);
  assert.equal(winPct({ w: 5, l: -5 }), 1);
  assert.equal(teamGames(season({ standings: { T3: { w: "10", l: -3 } } })), 0);
});

test("③ schedule/roster/promises non-array and null entries never throw", () => {
  assert.equal(gamesRemaining(season({ schedule: "abc" })), 0);
  assert.equal(gamesRemaining(season({ schedule: {} })), 0);
  assert.equal(gamesRemaining(season({ schedule: [null, [null, { homeId: "T3", awayId: "T0", played: false }]] })), 1);
  assert.deepEqual(rankedRoster("abc"), []);
  assert.deepEqual(rankedRoster(null), []);
  assert.equal(rankedRoster([null, card("a", 80), "x"]).length, 1);
  // The talk needs a league to measure against: the best man of a real fixture sits on 2 minutes a game.
  const real = lockerCareer({ minutes: { 0: 2 } }).season;
  const roster = [null, ...real.teams.T3.players];
  assert.equal(concerns(real, roster, { promises: "x", talks: {} }).length, 1);
  assert.deepEqual(concerns(real, roster, { promises: [null, { status: "open", bref: "T3-p0" }] }), []);
  assert.deepEqual(concerns(season(), roster, { promises: "x" }), [], "no league minutes, no baseline: nobody is judged")
  assert.deepEqual(reinforceConcerns(season({ standings: { T3: { w: 2, l: 18, streak: -9 } } }), roster, { promises: {} }), []);
  assert.equal(promiseBlock(season(), { promises: "xx" }, { kind: "minutes" }), null);
  assert.equal(promiseBlock(season(), { promises: [null, null] }, { kind: "minutes" }), null);
});

test("③ arrivalsSince: negative/string baseLog never counts pre-promise signings as reinforced", () => {
  const promise = {
    kind: "reinforce", status: "open", bref: "star", madeGame: 10,
    check: { type: "reinforce", minOvr: 80, dueAfterGames: 12 },
  };
  const s = season({ tradeLog: [{ type: "sign", playerId: "pre" }, null, { type: "trade", get: [null, { id: "got" }] }] });
  const roster = [card("pre", 90), card("got", 90)];
  for (const baseLog of [-1, "0", NaN, Infinity]) {
    // A corrupt baseLog is no evidence at all: it must never slice from the
    // end (pre-promise signings) nor from 0 (the whole log) into reinforced.
    const out = promiseProgress({ ...promise, baseLog }, s, roster);
    assert.equal(out.reinforced, false, String(baseLog));
    assert.equal(out.status, "open", String(baseLog));
  }
  // The fabricated-evidence case: log has ONLY the pre-promise signing and
  // baseLog=-1 used to slice it in. Now it must not count.
  const only = season({ tradeLog: [{ type: "sign", playerId: "pre" }] });
  const out = promiseProgress({ ...promise, baseLog: 1 }, only, roster);
  assert.equal(out.reinforced, false);
  assert.equal(out.status, "open");
  const neg = promiseProgress({ ...promise, baseLog: -5 }, only, roster);
  assert.equal(neg.reinforced, false, "negative baseLog must not fabricate reinforced");
  // null promise / non-array roster / missing check never throw, no verdict fabricated
  assert.equal(promiseProgress(null, s, roster).status, "open");
  assert.equal(promiseProgress({ ...promise, baseLog: 0, check: undefined }, s, "nope").reinforced, false);
  assert.equal(promiseProgress({ kind: "minutes", status: "open", bref: "a", madeGame: 0 }, s, [null]).status, "open");
  // newPromise: string tradeLog length is not a baseLog
  const made = newPromise(season({ tradeLog: "abc" }), card("star", 90), { kind: "reinforce", minOvr: 80, windowGames: 12 });
  assert.equal(made.baseLog, 0);
});

test("④ canonicalPromise: corrupt condition/check/dueSeason/threshold/status do not pass through", () => {
  const inbox = canonicalPromise(
    { id: "i", kind: 7, status: "weird", madeAtGame: 0, dueGame: 1, condition: { minCorePtsPerGame: "12", games: Infinity } }, "inbox");
  assert.deepEqual(inbox.evidence.requiredCondition, { type: "core-pts", minCorePtsPerGame: 0, games: 1 });
  assert.equal(inbox.kind, null);
  assert.equal(inbox.status, null);
  const rel = canonicalPromise(
    { id: "r", kind: "reinforce", status: "open", madeGame: 3, check: "abc" }, "relationship");
  assert.deepEqual(rel.evidence.requiredCondition, {});
  assert.equal(rel.dueAt, null);
  const rel2 = canonicalPromise(
    { id: "r2", status: "fulfilled", madeGame: 3, check: { type: "trade", dueSeason: "2031", minOvr: "80" } }, "relationship");
  assert.equal(rel2.dueAt, null);
  assert.equal(rel2.evidence.requiredCondition.dueSeason, undefined);
  assert.equal(rel2.evidence.requiredCondition.minOvr, undefined);
  const coach = canonicalPromise(
    { id: "c", kind: "comeback", status: "kept", threshold: "5" }, "coaching");
  assert.equal(coach.evidence.requiredCondition.threshold, 0);
  assert.equal(coach.status, "fulfilled");
});

test("④ list/settle null and non-iterable args never throw", () => {
  assert.deepEqual(listCanonicalPromises(null), { promises: [], duplicates: 0 });
  assert.deepEqual(listCanonicalPromises({ inbox: { promises: {} }, coaching: { promises: "x" } }), { promises: [], duplicates: 0 });
  assert.deepEqual(listCanonicalPromises({ inbox: { promises: [null, 7] } }), { promises: [], duplicates: 0 });
  const out = settleGamePromises(null);
  assert.deepEqual(out.settled, []);
  assert.deepEqual(settleGamePromises({ inbox: { promises: "x" }, state: {} }).settled, []);
});

test("④ settleCoaching: NaN/string threshold or null evidence never fabricates kept/broken", () => {
  for (const threshold of [NaN, "3", Infinity, undefined, null]) {
    const out = settleCoachingPromises(
      { promises: [{ id: "p", kind: "star-touches", status: "open", threshold }] },
      { starAttempts: 99 }, { at: 1 });
    assert.equal(out.state.promises[0].status, "open", String(threshold));
    assert.deepEqual(out.settled, [], String(threshold));
  }
  const nullEvidence = settleCoachingPromises(
    { promises: [{ id: "p", kind: "defense-holds", status: "open", threshold: 50 }] }, null, { at: 1 });
  assert.equal(nullEvidence.state.promises[0].status, "broken"); // missing evidence reads as the existing 99 default
  const corrupt = settleCoachingPromises({ promises: "x" }, {}, {});
  assert.deepEqual(corrupt.state.promises, []);
  const withNull = settleCoachingPromises(
    { promises: [null, { id: "p", kind: "comeback", status: "open", threshold: 5 }] },
    { deficitChange: "-9" }, { at: 1 });
  assert.equal(withNull.state.promises[0], null);
  assert.equal(withNull.state.promises[1].status, "broken", "string evidence is not coerced into a kept");
});
