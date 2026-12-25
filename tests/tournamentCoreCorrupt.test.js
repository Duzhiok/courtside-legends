import test from "node:test";
import assert from "node:assert/strict";
import {
  createTournament, settleMatch, entrantOf, standingOf, exportTournament, restoreTournament,
} from "../js/modes/tournamentCore.js";

// B314 (B313 findings ①②): createTournament checked id uniqueness BEFORE the
// String() conversion, so 1 and "1" (or two object ids) collided after
// conversion -- the bracket could hold a===b and entrantOf only ever found the
// first. restoreTournament did not validate entrant kind/name/id types, seed,
// or score/how/gameId types: a numeric id passed the gate but entrantOf's
// string lookup missed it, kind non-"human" silently meant cpu, withdrawn
// duplicates / a withdrawn champion passed, and `how` could be any string
// (bypassing tournamentFlow's how==="played" save check). Legit shapes:
// seed is a string, score is a "home-away" string or null, how is
// "played"/"forfeit" on a settled match and null otherwise.
const mk = (n) => Array.from({ length: n }, (_, i) => ({ id: `t${i}`, name: `Team ${i}`, kind: i === 0 ? "human" : "cpu" }));
const legit = () => createTournament({ id: "cup", seed: "s1", entrants: mk(4), shuffle: false });
const settledRaw = () => {
  const t = legit();
  const r = settleMatch(t, t.rounds[0][0].id, { winnerId: "t0", score: "90-80", gameId: "g1" });
  return exportTournament(r.state);
};

test("anchor: a legit tournament round-trips byte-identical; distinct numeric ids still create", () => {
  const raw = settledRaw();
  assert.deepEqual(restoreTournament(raw), raw);
  const t = createTournament({ id: "n", seed: "s", entrants: [{ id: 1, name: "One" }, { id: 2, name: "Two" }], shuffle: false });
  assert.equal(entrantOf(t, "1").name, "One");
});

test("① ids that collide after String() conversion are refused like plain duplicates", () => {
  assert.throws(
    () => createTournament({ id: "x", seed: "s", entrants: [{ id: 1 }, { id: "1" }] }),
    /unique/,
    "1 and \"1\" are the same entrant after conversion",
  );
  assert.throws(
    () => createTournament({ id: "x", seed: "s", entrants: [{ id: {} }, { id: {} }] }),
    /unique/,
    "two object ids both convert to [object Object]",
  );
  assert.throws(
    () => createTournament({ id: "x", seed: "s", entrants: [{ id: true }, { id: "true" }] }),
    /unique/,
  );
});

test("② numeric entrant/bracket ids restore as strings entrantOf can find; post-coercion collisions reject", () => {
  const raw = exportTournament(createTournament({
    id: "n", seed: "s", shuffle: false,
    entrants: [{ id: "1", name: "One", kind: "human" }, { id: "2", name: "Two", kind: "cpu" }],
  }));
  raw.entrants[0].id = 1;
  raw.rounds[0][0].a = 1;
  const t = restoreTournament(raw);
  assert.ok(t, "coercible save still restores");
  assert.equal(t.entrants[0].id, "1");
  assert.equal(t.rounds[0][0].a, "1");
  assert.equal(entrantOf(t, "1").name, "One");
  assert.equal(standingOf(t, "1").status, "in");

  const clash = exportTournament(legit());
  clash.entrants[0].id = 1;
  clash.entrants[1].id = "1";
  assert.equal(restoreTournament(clash), null, "1 and \"1\" entrants are one entrant twice");

  const empty = exportTournament(legit());
  empty.entrants[0].id = "";
  assert.equal(restoreTournament(empty), null, "empty id is not an entrant");
});

test("② entrant kind/name and seed are cleaned to the shapes createTournament writes", () => {
  const raw = exportTournament(legit());
  raw.entrants[0].kind = "alien";
  raw.entrants[1].kind = null;
  raw.entrants[2].name = 42;
  delete raw.entrants[3].name;
  raw.seed = 42;
  const t = restoreTournament(raw);
  assert.ok(t);
  assert.deepEqual(t.entrants.map((e) => e.kind), ["cpu", "cpu", "cpu", "cpu"], "only \"human\" is human");
  assert.equal(t.entrants[2].name, "42");
  assert.equal(t.entrants[3].name, "t3", "missing name falls back to the id, as in createTournament");
  assert.equal(t.seed, "42");

  const noSeed = exportTournament(legit());
  delete noSeed.seed;
  assert.equal(restoreTournament(noSeed).seed, "cup", "missing seed falls back to the tournament id");
});

test("② score/gameId type-check to string-or-null; an unknown `how` rejects the save", () => {
  const raw = settledRaw();
  raw.rounds[0][0].score = { home: 90, away: 80 };
  raw.rounds[0][0].gameId = 123;
  const t = restoreTournament(raw);
  assert.ok(t);
  assert.equal(t.rounds[0][0].score, null, "non-string score is dropped, never invented");
  assert.equal(t.rounds[0][0].gameId, null);
  assert.equal(t.rounds[0][0].winner, "t0", "the result itself is untouched");

  const banana = settledRaw();
  banana.rounds[0][0].how = "banana";
  assert.equal(restoreTournament(banana), null, "how is played/forfeit on a settled match, nothing else");

  const unsettled = exportTournament(legit());
  unsettled.rounds[0][0].how = "played";
  assert.equal(restoreTournament(unsettled), null, "an unsettled match has no how");
});

test("② withdrawn duplicates dedupe (numeric coerced); a withdrawn champion rejects", () => {
  const raw = exportTournament(legit());
  raw.withdrawn = ["t2", "t2"];
  assert.deepEqual(restoreTournament(raw).withdrawn, ["t2"]);

  const done = settledRaw();
  const fin = settleMatch(restoreTournament(done), done.rounds[0][1].id, { winnerId: "t2" }).state;
  const champ = exportTournament(settleMatch(fin, fin.rounds[1][0].id, { winnerId: "t0" }).state);
  assert.equal(champ.championId, "t0");
  champ.withdrawn = ["t0"];
  assert.equal(restoreTournament(champ), null, "the champion cannot also be withdrawn");
});
