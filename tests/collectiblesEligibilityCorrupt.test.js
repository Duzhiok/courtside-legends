/**
 * B367 collectibles review: corrupted relationship/game evidence must not fabricate a jersey-exchange
 * offer. Before the fix, null ledger entries threw, string/boolean margins, game scores, minutes and
 * watch counters were coerced into close games / duels / meetings, NaN meetings and a substring
 * "participants" string passed the eligibility gates, and respect above the documented 0..100 scale
 * scored verbatim. Valid evidence is unchanged (anchor test).
 */
import test from "node:test";
import assert from "node:assert/strict";
import {
  evaluateExchangeCandidate, gameEvidenceFromReport, relationSummary, respectFromRival, respectFromWatch,
} from "../js/collectibles/jerseyEligibility.js";
import { expireOffers, offersForGame } from "../js/collectibles/jerseyExchange.js";

const meeting = (over = {}) => ({ margin: 9, you: { gs: 8 }, rival: { gs: 8 }, ...over });
const game = (over = {}) => ({
  id: "g9", settled: true, participants: ["x01"], rivalIds: [],
  directMatchups: [{ playerId: "you", opponentId: "x01" }], isChampionship: false, ...over,
});

test("anchor: valid evidence scores and qualifies exactly as before", () => {
  assert.equal(respectFromRival({ games: [meeting(), meeting(), meeting()] }), 54);
  assert.equal(respectFromRival({ games: [meeting({ margin: 2 }), meeting(), meeting()] }), 60);
  assert.equal(respectFromWatch({ meetings: 4, heat: 4 }), 62);
  assert.deepEqual(relationSummary({ meetings: 4, heat: 4 }), { respect: 62, meetings: 4 });
  const verdict = evaluateExchangeCandidate({ opponent: { bref: "x01" }, game: game(), respect: 70, meetings: 4 });
  assert.deepEqual(verdict, { eligible: true, score: 80, reasons: ["MUTUAL_RESPECT", "DIRECT_MATCHUP"] });
  const ev = gameEvidenceFromReport(
    { gameId: "g9", year: 1997, game: 9, won: true, margin: 3, line: { min: 28 }, you: { pos: "SG", ovr: 62 },
      opponents: [{ bref: "x01", pos: "SG", ovr: 66, min: 33 }] },
    { rivals: [{ bref: "x01" }] },
  );
  assert.equal(ev.settled, true);
  assert.equal(ev.won, true);
  assert.deepEqual(ev.participants, ["x01"]);
  assert.deepEqual(ev.rivalIds, ["x01"]);
  assert.deepEqual(ev.directMatchups, [{ playerId: "you", opponentId: "x01" }]);
});

test("respectFromRival: null entries dropped, string/boolean margin and game scores invent no close game or duel", () => {
  assert.equal(respectFromRival({ games: [null, meeting(), meeting()] }), 46, "only the two real meetings count");
  assert.equal(respectFromRival({ games: [meeting({ margin: "0" }), meeting(), meeting()] }), 54);
  assert.equal(respectFromRival({ games: [meeting({ margin: false }), meeting(), meeting()] }), 54);
  assert.equal(respectFromRival({ games: [meeting({ you: { gs: "20" }, rival: { gs: "20" } }), meeting(), meeting()] }), 54);
  assert.equal(respectFromRival({ games: [meeting({ you: { gs: Infinity }, rival: { gs: Infinity } }), meeting(), meeting()] }), 54);
  assert.equal(respectFromRival(null), 0);
  assert.equal(respectFromRival({ games: "x01" }), 0);
});

test("respectFromWatch / relationSummary: coerced counters invent no meetings", () => {
  assert.equal(respectFromWatch({ meetings: "4", heat: "8" }), 0);
  assert.equal(respectFromWatch({ meetings: true, heat: true }), 0);
  assert.equal(respectFromWatch({ meetings: Infinity, heat: Infinity }), 0);
  assert.equal(respectFromWatch({ meetings: 4, heat: "99" }), 62, "corrupt heat adds no extra respect");
  assert.deepEqual(relationSummary({ meetings: "4", heat: 8 }), { respect: 0, meetings: 0 });
  assert.deepEqual(relationSummary({ meetings: -3, heat: 8 }), { respect: 0, meetings: 0 });
  assert.deepEqual(relationSummary({ games: "corrupt", meetings: 9, heat: 99 }), { respect: 0, meetings: 0 });
  assert.equal(relationSummary("x01"), null);
  assert.equal(relationSummary([]), null);
});

test("gameEvidenceFromReport: corrupt minutes/opponents/won invent no settled game or participant", () => {
  const base = { gameId: "g9", year: 1997, game: 9, margin: 3, you: { pos: "SG", ovr: 62 } };
  const ev = gameEvidenceFromReport(
    { ...base, won: "false", line: { min: "28" },
      opponents: [null, { bref: "x01", pos: "SG", ovr: 66, min: "33" }, { bref: "y01", pos: "SG", ovr: 66, min: true }] },
    { rivals: [null, { bref: 7 }, { bref: "x01" }] },
  );
  assert.equal(ev.settled, false, "string minutes do not settle a game");
  assert.equal(ev.won, false, '"false" is not a win');
  assert.deepEqual(ev.participants, [], "string/boolean minutes are not participation");
  assert.deepEqual(ev.rivalIds, ["x01"]);
  assert.deepEqual(ev.directMatchups, []);
  const corrupt = gameEvidenceFromReport({ ...base, year: "1997", margin: "3", line: { min: 28 }, opponents: "x01" }, { rivals: "x01" });
  assert.equal(corrupt.year, null);
  assert.equal(corrupt.margin, null);
  assert.deepEqual(corrupt.participants, []);
  assert.deepEqual(corrupt.rivalIds, []);
});

test("evaluateExchangeCandidate: NaN meetings, substring participants and off-scale respect never qualify", () => {
  const ask = (over) => evaluateExchangeCandidate({ opponent: { bref: "x01" }, game: game(), respect: 70, meetings: 4, ...over });
  assert.equal(ask({ meetings: NaN }).reason, "TOO_FEW_MEETINGS");
  assert.equal(ask({ meetings: "4" }).reason, "TOO_FEW_MEETINGS");
  assert.equal(ask({ respect: 1000 }).reason, "MISSING_RELATIONSHIP");
  assert.equal(ask({ respect: -5 }).reason, "MISSING_RELATIONSHIP");
  assert.equal(ask({ game: game({ participants: "x01y" }) }).reason, "NOT_A_PARTICIPANT");
  assert.equal(ask({ game: game({ settled: "false" }) }).reason, "GAME_NOT_SETTLED");
  assert.equal(ask({ game: game({ directMatchups: [null] }) }).reason, "NO_DIRECT_MATCHUP");
  assert.equal(ask({ game: game({ rivalIds: "x01" }) }).eligible, true, "a corrupt rival list adds no rivalry bonus");
  assert.equal(ask({ game: game({ rivalIds: "x01" }) }).score, 80);
  assert.equal(evaluateExchangeCandidate(null).reason, "GAME_NOT_SETTLED");
  assert.equal(evaluateExchangeCandidate().reason, "GAME_NOT_SETTLED");
});

test("offersForGame / expireOffers: corrupt ledger entries neither throw nor mint, string years do not lapse offers", () => {
  const report = {
    gameId: "g9", year: 1997, game: 9, won: true, margin: 3, gameScore: "14",
    line: { min: 28, pts: "16" }, you: { pos: "SG", ovr: 62 },
    opponents: [null, { bref: "x01", name: "X", pos: "SG", team: "NYK", ovr: 66, min: 33, pts: "18", gs: Infinity }],
  };
  const watch = { bref: "x01", name: "X", nameEn: "X", team: "NYK", meetings: 4, heat: 9 };
  const out = offersForGame(null, {
    report, ledger: { rivals: [null], watch: { x01: watch } }, rivalry: { met: [null, { rival: null }, "x01"] },
  });
  assert.equal(out.created.length, 1, "the real watch relationship still earns its offer");
  assert.deepEqual(out.created[0].evidence.you, { pts: 0, gs: 0 }, "corrupt line values fall back to the existing 0 shape");
  assert.deepEqual(out.created[0].evidence.rival, { pts: 0, gs: 0 });
  assert.deepEqual(offersForGame(null, null).created, []);
  const state = { version: 1, offers: [{ id: "o1", status: "pending", evidence: { year: "1990" } }], collection: [] };
  assert.equal(expireOffers(state, 1997).offers[0].status, "pending", "a string year is not evidence of an earlier season");
});
