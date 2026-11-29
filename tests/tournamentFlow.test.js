import test from "node:test";
import assert from "node:assert/strict";
import { realTeam } from "./helpers/realGame.js";
import {
  newCup, startMatches, pendingMatch, speedMatch, applyGame, roundOver, endRound, champion, bracketRows,
  restoreCup, exportCup, currentRound, alivePlayers, isOut, playerOf, START_PICKS,
} from "../js/modes/tournamentFlow.js";
import { humanSideCount } from "../js/ui/playbackSpeed.js";

const FIELD = [["CHI", 1996], ["SEA", 1996], ["LAL", 2001], ["PHI", 2001], ["BOS", 1986], ["LAL", 1986], ["SAS", 2014], ["MIA", 2014]];
const dress = (t) => ({ ...t, players: t.players.map((p, i) => ({ ...p, team: { ...realTeam(...FIELD[i]), name: p.name } })) });
const cup = (n, seed = "flow-1") => dress(newCup(n, seed));
const snap = (home, away) => ({ score: { home, away } });
const viaSave = (t) => restoreCup(JSON.parse(JSON.stringify(exportCup(t))));
/** play the human games of a round, always letting `pick(match)` win */
function playRound(t, wins = (m) => m.a.id) {
  t = startMatches(t);
  for (let m = pendingMatch(t); m; m = pendingMatch(t)) {
    const winnerHome = wins(m) === m.a.id;
    t = applyGame(t, m.id, snap(winnerHome ? 100 : 90, winnerHome ? 90 : 100)).t;
  }
  return t;
}

test("seats: 2-8 humans are padded with AI to a power of two, clamped, and the cup has a seed", () => {
  assert.deepEqual([newCup(2, "s").players.length, newCup(3, "s").players.length, newCup(5, "s").players.length, newCup(8, "s").players.length], [2, 4, 8, 8]);
  assert.equal(newCup(99, "s").players.filter((p) => p.human).length, 8);
  assert.equal(newCup(1, "s").players.filter((p) => p.human).length, 2);
  const t = newCup(5, "s");
  assert.equal(t.players.filter((p) => !p.human).length, 3);
  assert.equal(t.cup.seed, "s");
  assert.equal(t.phase, "draft");
  assert.ok(t.players.every((p) => p.picksAllowed >= 5), "a game needs five starters");
});

test("the engine plays the CPU games, a human is only ever asked for a game with a human in it", () => {
  const t = startMatches(cup(5));
  const m = pendingMatch(t);
  assert.ok(m.a.human || m.b.human);
  for (const x of t.cup.rounds[0]) if (!x.winner) assert.ok(playerOf(t, x.a).human || playerOf(t, x.b).human, "an unplayed round-1 match always has a human");
  for (const x of t.cup.rounds[0]) if (!playerOf(t, x.a).human && !playerOf(t, x.b).human) assert.ok(x.winner, "AI vs AI was settled by the engine");
});

test("round discipline: nothing in round 2 is played before round 1 is over (and the winners have drafted)", () => {
  const t = startMatches(cup(5));
  assert.ok(t.cup.rounds[1].every((m) => !m.winner));
  assert.equal(currentRound(t), 1);
  assert.equal(roundOver(t), false);
});

test("a round ends -> winners get one more pick, losers are out, the draft phase returns", () => {
  let t = playRound(cup(8));
  assert.equal(roundOver(t), true);
  assert.equal(alivePlayers(t).length, 4);
  t = endRound(t);
  assert.equal(t.phase, "draft");
  assert.equal(currentRound(t), 2);
  for (const p of t.players) assert.equal(p.picksAllowed, isOut(t, p.id) ? START_PICKS : START_PICKS + 1);
});

test("SAVE/RELOAD MID-CUP keeps the winners (the old bracket eliminated everybody after a reload)", () => {
  let live = playRound(cup(8));
  let reloaded = viaSave(live);
  assert.ok(reloaded, "a mid-cup save is valid");
  live = endRound(live);
  reloaded = endRound(reloaded);
  assert.deepEqual(alivePlayers(reloaded).map((p) => p.id), alivePlayers(live).map((p) => p.id));
  assert.equal(alivePlayers(reloaded).length, 4);
  live = playRound(live); reloaded = playRound(reloaded);
  assert.deepEqual(reloaded.cup, live.cup);
});

test("reload in the middle of a round, between two human games, gives the same next game", () => {
  let t = startMatches(cup(8));
  const first = pendingMatch(t);
  t = applyGame(t, first.id, snap(101, 99)).t;
  const back = viaSave(t);
  assert.equal(pendingMatch(back).id, pendingMatch(t).id);
  assert.notEqual(pendingMatch(back).id, first.id);
});

test("a whole cup: 8 humans, three rounds, one champion, bracket rows tell the story", () => {
  let t = cup(8);
  for (let guard = 0; guard < 5 && t.phase !== "done"; guard++) {
    t = playRound(t);
    t = endRound(t);
  }
  assert.equal(t.phase, "done");
  const champ = champion(t);
  assert.ok(champ);
  const rows = bracketRows(t, "en");
  assert.equal(rows.length, 7);
  assert.deepEqual([...new Set(rows.map((r) => r.roundName))], ["Quarter-final", "Semi-final", "Final"]);
  assert.equal(rows.at(-1).winner, champ.name);
  assert.ok(rows.every((r) => /^\d+-\d+$/.test(r.score)));
});

test("a finished game applied twice settles once; a tie is not a result", () => {
  let t = startMatches(cup(8));
  const m = pendingMatch(t);
  assert.equal(applyGame(t, m.id, snap(80, 80)).settled, false);
  const once = applyGame(t, m.id, snap(100, 90));
  assert.equal(once.settled, true);
  assert.equal(once.winnerId, m.a.id);
  const twice = applyGame(once.t, m.id, snap(100, 90));
  assert.equal(twice.settled, false);
  assert.equal(twice.t, once.t);
  const other = applyGame(once.t, m.id, snap(90, 100));
  assert.equal(other.settled, false);
  assert.equal(other.winnerId, m.a.id, "the first result stands");
});

test("two humans on one game lock the speed button; a human vs the CPU does not", () => {
  const t = startMatches(cup(8));
  const sm = speedMatch(t);
  assert.equal(humanSideCount("tournament", sm), 2);
  const mixed = startMatches(cup(5));
  const mm = pendingMatch(mixed);
  const lock = humanSideCount("tournament", speedMatch(mixed));
  assert.equal(lock, mm.a.human && mm.b.human ? 2 : 1);
  assert.equal(speedMatch(cup(8)), null, "not during the draft");
});

test("restoreCup rejects an old-format or damaged save instead of guessing", () => {
  assert.equal(restoreCup(null), null);
  assert.equal(restoreCup({ players: [], round: 1, bracket: [], phase: "draft", currentMatch: 0 }), null, "the legacy shape");
  const good = exportCup(cup(5));
  const bad = (fn) => { const c = JSON.parse(JSON.stringify(good)); fn(c); return restoreCup(c); };
  assert.ok(restoreCup(good));
  assert.equal(bad((c) => { c.phase = "lol"; }), null);
  assert.equal(bad((c) => { c.players.pop(); }), null);
  assert.equal(bad((c) => { c.players[0].human = !c.players[0].human; }), null);
  assert.equal(bad((c) => { c.cup.rounds[0][0].winner = "P99"; }), null);
});

test("the same cup seed always plays out the same way (CPU games are real GameSim runs seeded per match)", () => {
  const a = startMatches(cup(5, "same"));
  const b = startMatches(cup(5, "same"));
  assert.deepEqual(a.cup, b.cup);
  const c = startMatches(cup(5, "other"));
  assert.notDeepEqual(c.cup.rounds[0], a.cup.rounds[0]);
});

test("restoreCup checks the round: out of range, or ahead of / behind what the bracket really shows", () => {
  const good = exportCup(cup(5));
  const bad = (fn) => { const c = JSON.parse(JSON.stringify(good)); fn(c); return restoreCup(c); };
  assert.equal(bad((c) => { c.round = 0; }), null);
  assert.equal(bad((c) => { c.round = 9; }), null);
  assert.equal(bad((c) => { c.round = "1"; }), null);
  assert.equal(bad((c) => { c.round = 2; }), null, "round 2 claimed while round 1 has unplayed games");
  const finished = JSON.parse(JSON.stringify(exportCup(playRound(cup(8)))));
  assert.ok(restoreCup(finished), "round 1 fully played and not yet ended is a valid save");
  const m2 = finished.cup.rounds[1][0];
  m2.winner = m2.a; m2.score = "1-0"; m2.how = "played"; // a round-2 game was played, yet the flow still says round 1
  assert.equal(restoreCup(finished), null);
});

/** An 8-seat cup where only P1 and P2 are human, drawn so that both land in the SAME half; `cpuHalf` (0 or 1) is the all-CPU one. */
function cupWithAllCpuHalf(cpuHalf = 1) {
  for (let i = 0; i < 400; i++) {
    let t = cup(8, `half-${i}`);
    t = {
      ...t,
      players: t.players.map((p) => ({ ...p, human: p.id === "P1" || p.id === "P2" })),
      cup: { ...t.cup, entrants: t.cup.entrants.map((e) => ({ ...e, kind: e.id === "P1" || e.id === "P2" ? "human" : "cpu" })) },
    };
    const hasHuman = (m) => ["P1", "P2"].some((id) => id === m.a || id === m.b);
    if (t.cup.rounds[0].slice(cpuHalf * 2, cpuHalf * 2 + 2).every((m) => !hasHuman(m))) return t;
  }
  throw new Error("no seed found");
}

test("round limit: an all-CPU half plays round 1 only; its round-2 game waits for the draft", () => {
  const t = startMatches(cupWithAllCpuHalf());
  assert.ok(t.cup.rounds[0].slice(2).every((m) => m.winner), "round 1 of the CPU half is played");
  assert.equal(t.cup.rounds[1][1].winner, null, "but its round-2 game is NOT, even though both sides are known");
  assert.ok(t.cup.rounds[1][1].a && t.cup.rounds[1][1].b);
});

test("pendingMatch never offers a CPU-vs-CPU game, even before the engine has played it", () => {
  const t = { ...cupWithAllCpuHalf(0), phase: "match" }; // the CPU games come first in bracket order
  const m = pendingMatch(t); // startMatches has NOT run: the CPU games are still open
  assert.ok(m.a.human || m.b.human);
});
