import test from "node:test";
import assert from "node:assert/strict";
import { createTournament, settleMatch, exportTournament, restoreTournament } from "../js/modes/tournamentCore.js";
import { createCupSimulator, settleFromGame } from "../js/modes/tournamentSim.js";

// B315 (B313 findings ③④): settleMatch stored `score` of any type as-is -- a
// BigInt made exportTournament's JSON clone throw, a function was silently
// dropped by it, an object/number disagreed with the "home-away" string shape
// restoreTournament enforces (same-type gameId cleaned alongside).
// settleFromGame threw destructuring an undefined/null argument and accepted
// negative/fractional scores into the bracket ("-5--10").
// createCupSimulator threw cryptically on a non-function teamOf or null a/b
// instead of its existing loud "no team" error. Legit shapes: score/gameId
// are strings or null; a finished game's scores are non-negative integers.
const mk = (n) => Array.from({ length: n }, (_, i) => ({ id: `t${i}`, name: `Team ${i}`, kind: "cpu" }));
const legit = () => createTournament({ id: "cup", seed: "s1", entrants: mk(4), shuffle: false });
const m0 = () => legit().rounds[0][0];

test("anchor: legit string score/gameId settle byte-identical; legit game score settles; no team stays loud", () => {
  const t = legit();
  const r = settleMatch(t, m0().id, { winnerId: "t0", score: "90-80", gameId: "g1" });
  assert.equal(r.settled, true);
  assert.equal(r.state.rounds[0][0].score, "90-80");
  assert.equal(r.state.rounds[0][0].gameId, "g1");
  assert.deepEqual(restoreTournament(exportTournament(r.state)), exportTournament(r.state));

  const g = settleFromGame(legit(), m0().id, { homeId: "t0", homeScore: 91, awayScore: 99, gameId: "g2" });
  assert.equal(g.settled, true);
  assert.equal(g.state.rounds[0][0].winner, "t1");
  assert.equal(g.state.rounds[0][0].score, "91-99");

  assert.throws(() => createCupSimulator(() => null)({ a: { id: "t0" }, b: { id: "t1" }, rng: () => 0.5 }), /no team/);
});

test("③ settleMatch drops a non-string score/gameId to null instead of poisoning the export", () => {
  for (const score of [10n, () => 1, { home: 90, away: 80 }, 42, true]) {
    const r = settleMatch(legit(), m0().id, { winnerId: "t0", score, gameId: "g1" });
    assert.equal(r.settled, true, "the result itself still settles");
    assert.equal(r.state.rounds[0][0].score, null, `score of type ${typeof score} is dropped, never invented`);
    assert.equal(r.state.rounds[0][0].winner, "t0");
    assert.doesNotThrow(() => exportTournament(r.state), "export clone must not throw or silently drop");
    assert.ok(restoreTournament(exportTournament(r.state)), "the settled bracket is a valid save");
  }
  const g = settleMatch(legit(), m0().id, { winnerId: "t0", score: "90-80", gameId: 10n });
  assert.equal(g.state.rounds[0][0].gameId, null, "non-string gameId is dropped the same way");
  assert.doesNotThrow(() => exportTournament(g.state));
});

test("④ settleFromGame with a missing/null argument is invalid, not a destructure throw", () => {
  const t = legit();
  for (const arg of [undefined, null]) {
    const r = settleFromGame(t, m0().id, arg);
    assert.equal(r.settled, false);
    assert.equal(r.reason, "invalid");
    assert.equal(r.state, t, "state untouched, no winner invented");
  }
  assert.equal(settleFromGame(t, m0().id).reason, "invalid", "omitted argument too");
});

test("④ settleFromGame refuses negative/fractional scores instead of settling them into the bracket", () => {
  const t = legit();
  for (const [homeScore, awayScore] of [[-5, -10], [-1, 80], [90, -1], [90.5, 80], [90, 80.25]]) {
    const r = settleFromGame(t, m0().id, { homeId: "t0", homeScore, awayScore, gameId: "g" });
    assert.equal(r.settled, false, `${homeScore}-${awayScore} is not a finished game's score`);
    assert.equal(r.reason, "invalid");
    assert.equal(r.state, t, "nothing settled, no score invented by rounding/clamping");
  }
});

test("④ createCupSimulator falls back to its loud no-team error on a non-function teamOf or null side", () => {
  const team = { name: "X", players: [{ id: "p1" }] };
  assert.throws(
    () => createCupSimulator(null)({ a: { id: "t0" }, b: { id: "t1" }, rng: () => 0.5 }),
    /no team/,
    "teamOf non-function is no team, not a cryptic TypeError",
  );
  assert.throws(() => createCupSimulator("nope")({ a: { id: "t0" }, b: { id: "t1" }, rng: () => 0.5 }), /no team/);
  assert.throws(
    () => createCupSimulator(() => team)({ a: null, b: { id: "t1" }, rng: () => 0.5 }),
    /no team/,
    "null a is no team, not a null dereference",
  );
  assert.throws(() => createCupSimulator(() => team)({ a: { id: "t0" }, b: null, rng: () => 0.5 }), /no team/);
  assert.throws(() => createCupSimulator(() => team)({ rng: () => 0.5 }), /no team/, "missing sides too");
});
