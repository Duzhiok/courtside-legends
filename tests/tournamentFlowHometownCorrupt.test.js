import test from "node:test";
import assert from "node:assert/strict";
import { realTeam } from "./helpers/realGame.js";
import {
  newCup, pendingMatch, bracketRows, roundOver, endRound, restoreCup, exportCup,
} from "../js/modes/tournamentFlow.js";
import { playChallengeGame } from "../js/modes/hometownChallengeGame.js";

// B316: B313 findings ⑤⑥. tournamentFlow dereferenced playerOf/entrantOf
// results and cup.rounds[t.round-1] without guards, restoreCup turned a
// missing name into the string "undefined", spread a non-object team into a
// weird shape, kept null entries in team.players (downstream draftCupRound
// reads pl.id), compared player/entrant ids via join(",") (comma ids and
// numeric ids slip through, then entrantOf strict lookup returns null), and
// endRound double-incremented round/picksAllowed on a repeat call.
// hometownChallengeGame with maxSteps NaN/negative returned an unplayed
// 0-0 game as a loss, and a too-small cap returned an unfinished score as
// final. Corrupt input degrades to existing defaults/null; nothing is
// fabricated. Legal inputs are byte-identical.

const home = realTeam("CHI", 1996);
const away = realTeam("SEA", 1996);

test("anchor: legal cup flow and challenge game are unchanged", () => {
  const t = newCup(4, "b316-anchor");
  const m = pendingMatch(t);
  assert.ok(m && m.a && m.b && (m.a.human || m.b.human));
  const rows = bracketRows(t, "en");
  assert.equal(rows.length, 3);
  assert.ok(rows.every((r) => typeof r.a === "string" || r.a === null));
  const back = restoreCup(JSON.parse(JSON.stringify(exportCup(t))));
  assert.deepEqual(back.players.map((p) => p.name), t.players.map((p) => p.name));
  assert.deepEqual(back.players.map((p) => p.team), t.players.map((p) => p.team));
  const out = playChallengeGame({ home, away, seed: 7 });
  assert.deepEqual(playChallengeGame({ home, away, seed: 7, maxSteps: 4000 }), out);
  assert.ok(out.homeScore + out.awayScore > 40, "a real game was simulated");
});

test("roundOver / pendingMatch survive an out-of-range round or missing rounds", () => {
  const t = newCup(4, "b316-round");
  assert.equal(roundOver({ ...t, round: 99 }), true, "no such round -> nothing unplayed in it");
  assert.equal(pendingMatch({ ...t, round: 99 }), null);
  const noRounds = { ...t, cup: { ...t.cup, rounds: undefined } };
  assert.equal(roundOver(noRounds), true);
  assert.equal(pendingMatch(noRounds), null);
  assert.deepEqual(bracketRows(noRounds, "en"), []);
});

test("pendingMatch / bracketRows survive players/entrants mismatch", () => {
  const t = newCup(4, "b316-mismatch");
  const missing = { ...t, players: t.players.filter((p) => p.id !== "P1") };
  const m = pendingMatch(missing); // P1's match has no player record; must not throw
  assert.ok(m === null || (m.a && m.b), "never a match with a fabricated/null side");
  const ghost = newCup(4, "b316-ghost");
  ghost.cup.rounds[0][0].a = "ZZZ";
  ghost.cup.rounds[0][0].winner = "ZZZ";
  const rows = bracketRows(ghost, "en");
  assert.equal(rows[0].a, null, "unknown entrant reads as no name, not a throw");
  assert.equal(rows[0].winner, null);
});

test("restoreCup: missing name, non-object team, null team.players entries", () => {
  const raw = exportCup(newCup(4, "b316-restore"));
  delete raw.players[0].name;
  raw.players[1].name = null;
  raw.players[1].team = "ab";
  raw.players[2].team.players = [null, { id: "x" }, null, "str"];
  const back = restoreCup(JSON.parse(JSON.stringify(raw)));
  assert.ok(back, "damaged-but-recoverable save still restores");
  assert.equal(back.players[0].name, back.players[0].id, 'not the string "undefined"');
  assert.equal(back.players[1].name, back.players[1].id);
  assert.deepEqual(back.players[1].team, { players: [] }, "non-object team -> existing empty-team shape");
  assert.deepEqual(back.players[2].team.players, [{ id: "x" }], "null/non-object entries dropped, real cards kept");
});

test("restoreCup id comparison is exact (comma ids cannot alias a different player set)", () => {
  const raw = exportCup(newCup(4, "b316-ids"));
  // Entrants a,b / c / d / e vs players a / b,c / d / e: join(",") equates the
  // two sets ("a,b,c,d,e"), then entrantOf(cup, "a") is null and .kind throws.
  const entrantIds = ["a,b", "c", "d", "e"];
  raw.cup.entrants.forEach((e, i) => { e.id = entrantIds[i]; });
  raw.cup.rounds[0][0].a = "a,b"; raw.cup.rounds[0][0].b = "c";
  raw.cup.rounds[0][1].a = "d"; raw.cup.rounds[0][1].b = "e";
  ["a", "b,c", "d", "e"].forEach((id, i) => { raw.players[i].id = id; });
  assert.equal(restoreCup(JSON.parse(JSON.stringify(raw))), null);
});

test("endRound is idempotent: a repeat call does not re-increment round/picks", () => {
  const t = newCup(4, "b316-endround");
  for (const m of t.cup.rounds[0]) m.winner = m.a;
  assert.equal(roundOver(t), true);
  const once = endRound(t);
  assert.equal(once.round, 2);
  const twice = endRound(once);
  assert.equal(twice.round, 2, "round not double-incremented");
  assert.deepEqual(twice.players.map((p) => p.picksAllowed), once.players.map((p) => p.picksAllowed));
  assert.equal(endRound(newCup(4, "b316-early")).round, 1, "round not over -> no-op");
});

test("hometown maxSteps NaN/negative/zero/too-small falls back to the default, never a fake result", () => {
  const expected = playChallengeGame({ home, away, seed: 11 });
  assert.ok(expected.steps > 1 && expected.homeScore + expected.awayScore > 40);
  for (const maxSteps of [NaN, -5, 0, 1]) {
    assert.deepEqual(
      playChallengeGame({ home, away, seed: 11, maxSteps }),
      expected,
      `maxSteps=${maxSteps} plays the full default game`,
    );
  }
});
