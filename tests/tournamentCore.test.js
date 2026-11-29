import test from "node:test";
import assert from "node:assert/strict";
import {
  createTournament, nextMatch, settleMatch, forfeit, resolveCpu, standingOf, roundName,
  exportTournament, restoreTournament, getMatch,
} from "../js/modes/tournamentCore.js";

const mk = (n, humans = 0) => Array.from({ length: n }, (_, i) => ({ id: `t${i}`, name: `Team ${i}`, kind: i < humans ? "human" : "cpu" }));
const make = (n, o = {}) => createTournament({ id: "cup", seed: "s1", entrants: mk(n, o.humans || 0), ...o });
const higherId = ({ a, b }) => ({ winnerId: a.id < b.id ? a.id : b.id, score: "1-0" }); // lower id always wins: easy to predict

test("only 2/4/8/16 teams, unique ids; round names", () => {
  for (const n of [2, 4, 8, 16]) assert.equal(make(n).rounds.flat().length, n - 1);
  for (const n of [0, 1, 3, 5, 6, 12, 32]) assert.throws(() => make(n), /size/);
  assert.throws(() => createTournament({ id: "x", seed: "s", entrants: [{ id: "a" }, { id: "a" }] }), /unique/);
  assert.equal(roundName(16, 1), "十六强");
  assert.equal(roundName(16, 4, "en"), "Final");
  assert.equal(roundName(4, 1, "en"), "Semi-final");
});

test("the draw is deterministic per seed, differs between seeds, and ignores input order", () => {
  const pairs = (t) => t.rounds[0].map((m) => `${m.a}-${m.b}`).join();
  assert.equal(pairs(make(8)), pairs(make(8)));
  assert.notEqual(pairs(make(8, { seed: "other" })), pairs(make(8)));
  const rev = createTournament({ id: "cup", seed: "s1", entrants: mk(8).reverse() });
  assert.equal(pairs(rev), pairs(make(8)), "same entrants, same seed: same bracket whatever order they came in");
  const given = createTournament({ id: "cup", seed: "s1", entrants: mk(4), shuffle: false });
  assert.equal(pairs(given), "t0-t1,t2-t3");
});

test("a full bracket resolves to one champion; every entrant plays at most log2(n) matches", () => {
  for (const n of [2, 4, 8, 16]) {
    const t = resolveCpu(make(n), higherId);
    assert.equal(t.status, "complete");
    assert.equal(t.championId, "t0", "the lowest id wins every game");
    assert.equal(nextMatch(t), null);
    assert.equal(standingOf(t, "t0").status, "champion");
    const played = (id) => t.rounds.flat().filter((m) => m.a === id || m.b === id).length;
    for (const e of t.entrants) assert.ok(played(e.id) <= Math.log2(n));
  }
});

test("CPU results are seeded per match, not per order: the same cup always plays out the same", () => {
  const sim = ({ a, b, rng }) => ({ winnerId: rng() < 0.5 ? a.id : b.id });
  const x = resolveCpu(make(16), sim);
  const y = resolveCpu(make(16), sim);
  assert.deepEqual(exportTournament(x), exportTournament(y));
  const z = resolveCpu(make(16, { seed: "elsewhere" }), sim);
  assert.notDeepEqual(exportTournament(z).rounds, exportTournament(x).rounds, "another seed is another cup");
});

test("resolveCpu never plays a human's game; it stops at it", () => {
  const t = resolveCpu(make(8, { humans: 1 }), higherId);
  const m = nextMatch(t);
  assert.ok(m && (m.a === "t0" || m.b === "t0"), "the next match is the human's");
  assert.equal(t.status, "active");
});

test("settling is idempotent; a different result for a settled match is refused; non-participants are refused", () => {
  const t0 = make(4);
  const m = nextMatch(t0);
  const r1 = settleMatch(t0, m.id, { winnerId: m.a, score: "90-80", gameId: "g1" });
  assert.equal(r1.settled, true);
  const r2 = settleMatch(r1.state, m.id, { winnerId: m.a, gameId: "g1" });
  assert.deepEqual([r2.settled, r2.reason], [false, "duplicate"]);
  assert.equal(r2.state, r1.state, "no copy, no change");
  const r3 = settleMatch(r1.state, m.id, { winnerId: m.b, gameId: "g2" });
  assert.deepEqual([r3.settled, r3.reason], [false, "conflict"]);
  assert.equal(getMatch(r3.state, m.id).winner, m.a);
  assert.equal(settleMatch(t0, m.id, { winnerId: "stranger" }).reason, "invalid");
  assert.equal(settleMatch(t0, "cup:r2:m0", { winnerId: "t0" }).reason, "invalid", "a final nobody has reached cannot be settled");
  assert.equal(settleMatch(t0, "nope", { winnerId: "t0" }).reason, "invalid");
  assert.equal(getMatch(t0, m.id).winner, null, "the input state is never mutated");
});

test("the winner goes into the right slot of the next round", () => {
  let t = make(8, { shuffle: false });
  for (const m of t.rounds[0]) t = settleMatch(t, m.id, { winnerId: m.b }).state;
  assert.deepEqual(t.rounds[1].map((m) => [m.a, m.b]), [["t1", "t3"], ["t5", "t7"]]);
});

test("forfeit: a walkover now for a ready match, and later for the one he has not reached yet", () => {
  let t = make(4, { shuffle: false });
  t = forfeit(t, "t0"); // t0 vs t1 is ready -> t1 walks over
  assert.equal(getMatch(t, "cup:r1:m0").winner, "t1");
  assert.equal(getMatch(t, "cup:r1:m0").how, "forfeit");
  // t3 withdraws before his semi-final opponent is known, then loses by walkover when the opponent arrives
  let u = make(4, { shuffle: false });
  u = forfeit(u, "t2");
  assert.equal(getMatch(u, "cup:r1:m1").winner, "t3");
  u = forfeit(u, "t3"); // now t3 is out of the final slot he already holds
  assert.equal(nextMatch(u)?.id, "cup:r1:m0", "the other half still has to be played");
  u = settleMatch(u, "cup:r1:m0", { winnerId: "t0" }).state;
  assert.equal(u.status, "complete");
  assert.equal(u.championId, "t0", "the final was a walkover");
  assert.equal(forfeit(u, "t0"), u, "nothing to forfeit once it is over");
});

test("both finalists withdrawn still ends in one deterministic champion; everyone withdrawn does not hang", () => {
  let t = make(4, { shuffle: false });
  for (const id of ["t0", "t1", "t2", "t3"]) t = forfeit(t, id);
  assert.equal(t.status, "complete");
  assert.ok(t.championId);
  assert.equal(nextMatch(t), null);
});

test("standingOf follows an entrant through the bracket", () => {
  let t = make(8, { shuffle: false });
  assert.equal(standingOf(t, "t0").name, "四分之一决赛");
  t = settleMatch(t, "cup:r1:m0", { winnerId: "t1" }).state;
  assert.deepEqual(standingOf(t, "t0"), { status: "out", round: 1, name: "四分之一决赛" });
  assert.equal(standingOf(t, "t1").status, "in");
  assert.equal(standingOf(t, "ghost"), null);
});

test("restore: a real save round-trips; broken or hand-edited saves are rejected", () => {
  let t = resolveCpu(make(8, { humans: 1 }), higherId);
  const back = restoreTournament(JSON.parse(JSON.stringify(exportTournament(t))));
  assert.deepEqual(back, t);
  const bad = (fn) => { const c = exportTournament(t); fn(c); return restoreTournament(c); };
  assert.equal(restoreTournament(null), null);
  assert.equal(restoreTournament({}), null);
  assert.equal(bad((c) => { c.v = 99; }), null);
  assert.equal(bad((c) => { c.size = 6; }), null);
  assert.equal(bad((c) => { c.rounds[0][0].winner = "stranger"; }), null, "a winner who is not in the match");
  assert.equal(bad((c) => { c.rounds[1][0].a = "t7"; }), null, "a semi-final slot that is not the quarter-final winner");
  assert.equal(bad((c) => { c.rounds[0][1].b = c.rounds[0][0].a; }), null, "the same team twice in round 1");
  assert.equal(bad((c) => { c.entrants[0].id = c.entrants[1].id; }), null);
  assert.equal(bad((c) => { c.withdrawn = ["ghost"]; }), null);
  assert.equal(bad((c) => { c.status = "complete"; c.championId = "t3"; }), null, "complete with a champion who did not win the final");
  const done = resolveCpu(make(4), higherId);
  const c2 = exportTournament(done); c2.championId = null;
  assert.equal(restoreTournament(c2), null, "a finished final must name its champion");
  const c3 = exportTournament(done); c3.status = "active";
  assert.equal(restoreTournament(c3), null, "an active cup cannot have a winner in the final");
});

test("a match restored from a save settles exactly like the live one (reload mid-cup)", () => {
  const live = make(8, { humans: 1 });
  const m = nextMatch(resolveCpu(live, higherId));
  const resumed = restoreTournament(JSON.parse(JSON.stringify(exportTournament(resolveCpu(live, higherId)))));
  const a = settleMatch(resolveCpu(live, higherId), m.id, { winnerId: m.a, gameId: "g" }).state;
  const b = settleMatch(resumed, m.id, { winnerId: m.a, gameId: "g" }).state;
  assert.deepEqual(a, b);
});

test("resolveCpu({ round }) stops the cascade: round 2 waits while round 1 is being played", () => {
  const t = resolveCpu(make(8), higherId, { round: 1 });
  assert.ok(t.rounds[0].every((m) => m.winner), "every round-1 CPU match is done");
  assert.ok(t.rounds[1].every((m) => !m.winner), "nothing in round 2 was played");
  assert.equal(resolveCpu(t, higherId).status, "complete", "and without the limit it finishes");
});
