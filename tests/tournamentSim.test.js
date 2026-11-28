import test from "node:test";
import assert from "node:assert/strict";
import { realTeam } from "./helpers/realGame.js";
import { createTournament, resolveCpu, nextMatch, exportTournament, restoreTournament, standingOf } from "../js/modes/tournamentCore.js";
import { createCupSimulator, settleFromGame } from "../js/modes/tournamentSim.js";

const FIELD = [["CHI", 1996], ["SEA", 1996], ["LAL", 2001], ["PHI", 2001], ["BOS", 1986], ["LAL", 1986], ["SAS", 2014], ["MIA", 2014]];
const teams = Object.fromEntries(FIELD.map(([c, y]) => [`${c}${y}`, { ...realTeam(c, y), name: `${c} ${y}` }]));
const entrants = (humans = []) => Object.keys(teams).map((id) => ({ id, name: teams[id].name, kind: humans.includes(id) ? "human" : "cpu" }));
const cup = (humans = [], seed = "real-1") => createTournament({ id: "rc", seed, entrants: entrants(humans) });
const sim = createCupSimulator((id) => teams[id]);

test("a cup of real teams plays out on the real engine: one champion, every game has a real score", () => {
  const t = resolveCpu(cup(), sim);
  assert.equal(t.status, "complete");
  assert.ok(teams[t.championId]);
  for (const m of t.rounds.flat()) {
    assert.match(m.score, /^\d{2,3}-\d{2,3}$/);
    const [h, a] = m.score.split("-").map(Number);
    assert.notEqual(h, a);
    assert.equal(m.winner, h > a ? m.a : m.b, "the winner is the side with more points");
    assert.equal(m.gameId, `${m.id}:cpu`);
  }
});

test("same seed, same cup, even when the SAME team objects are reused (GameSim must not leak into them)", () => {
  const x = resolveCpu(cup(), sim);
  const y = resolveCpu(cup(), sim);
  assert.deepEqual(exportTournament(x), exportTournament(y));
  const z = resolveCpu(cup([], "real-2"), sim);
  assert.notDeepEqual(exportTournament(z).rounds, exportTournament(x).rounds);
});

test("a match's result does not depend on when it is played: resolving after a save/restore gives the same cup", () => {
  const whole = resolveCpu(cup(["CHI1996"]), sim);
  const half = cup(["CHI1996"]);
  const mid = resolveCpu(half, sim); // stops at the human game
  const reloaded = restoreTournament(JSON.parse(JSON.stringify(exportTournament(mid))));
  assert.deepEqual(resolveCpu(reloaded, sim), mid);
  assert.ok(whole);
});

test("the human's game: a finished score settles the right side, ties and strangers are refused, repeats are no-ops", () => {
  let t = resolveCpu(cup(["CHI1996"]), sim);
  const m = nextMatch(t);
  assert.ok(m.a === "CHI1996" || m.b === "CHI1996");
  const other = m.a === "CHI1996" ? m.b : m.a;
  assert.equal(settleFromGame(t, m.id, { homeId: "CHI1996", homeScore: 100, awayScore: 100, gameId: "g" }).reason, "invalid");
  assert.equal(settleFromGame(t, m.id, { homeId: "ZZZ", homeScore: 100, awayScore: 90, gameId: "g" }).reason, "invalid");
  assert.equal(settleFromGame(t, m.id, { homeId: "CHI1996", homeScore: NaN, awayScore: 90, gameId: "g" }).reason, "invalid");
  const win = settleFromGame(t, m.id, { homeId: other, homeScore: 91, awayScore: 99, gameId: "g1" }); // the opponent was home and lost
  assert.equal(win.settled, true);
  assert.equal(win.state.rounds.flat().find((x) => x.id === m.id).winner, "CHI1996");
  assert.equal(win.state.rounds.flat().find((x) => x.id === m.id).score, "91-99");
  assert.equal(settleFromGame(win.state, m.id, { homeId: other, homeScore: 91, awayScore: 99, gameId: "g1" }).reason, "duplicate");
  assert.equal(settleFromGame(win.state, m.id, { homeId: other, homeScore: 99, awayScore: 91, gameId: "g2" }).reason, "conflict");
  t = win.state;
  assert.notEqual(standingOf(t, other).status, "in");
});

test("a whole cup with a human in it can be finished: human games by score, CPU games by the engine", () => {
  let t = cup(["CHI1996"]);
  for (let guard = 0; guard < 20 && t.status !== "complete"; guard++) {
    t = resolveCpu(t, sim);
    const m = nextMatch(t);
    if (!m) break;
    t = settleFromGame(t, m.id, { homeId: m.a, homeScore: 105, awayScore: 99, gameId: `${m.id}:h` }).state; // the top slot always wins
  }
  assert.equal(t.status, "complete");
  assert.ok(restoreTournament(exportTournament(t)), "the finished cup is a valid save");
});

test("no team for an entrant is a loud error, not a silent forfeit", () => {
  assert.throws(() => resolveCpu(cup(), createCupSimulator(() => null)), /no team/);
});
