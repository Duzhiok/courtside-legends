// B212 slice 6: an instant-simmed game of the user's (My Team season, "sim my game") carries the coach report like a live one does: the engine's counts, the box score's minutes, the bench's coach.
import test from "node:test";
import assert from "node:assert/strict";
import { simScheduledGame, simUserNextGame } from "../js/engine/season.js";
import { withRng } from "../js/core/rng.js";
import { historicalSeasonState } from "./helpers/historicalSeasonState.js";

// Seeded rng: simScheduledGame otherwise rolls Math.random, and an extreme
// tail game (poss 141, CI 50509747553) broke the believable-pace bound below
// on a run where nothing about the report had changed.
const lcg = (seed) => { let s = seed >>> 0; return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296); };

/** Sim only the games this file reads (a whole league night is ~15 games a night for nothing): the user's first `userGames` and the first `cpuGames` of two CPU teams. */
function simSample(userGames, cpuGames) {
  const rng = lcg(19961219);
  // State creation rolls each club's coach too; seed that as well or the
  // seeded games still differ run to run.
  const st = withRng(rng, () => historicalSeasonState(1996, 1));
  const all = st.schedule.flat();
  const isMine = (g) => g.homeId === st.userTeamId || g.awayId === st.userTeamId;
  const games = [...all.filter(isMine).slice(0, userGames), ...all.filter((g) => !isMine(g)).slice(0, cpuGames)].map((g) => ({ g, snap: simScheduledGame(st, g, { rng }) }));
  return { st, games };
}
const minsOf = (side) => side.roster.map((p) => Math.round((p.stats?.min || 0) * 10) / 10).filter((m) => m > 0);

test("the user's own simmed games carry the report, on the side he was on; two CPU teams carry none", () => {
  const { st, games } = simSample(8, 6);
  const mine = games.filter(({ g }) => g.homeId === st.userTeamId || g.awayId === st.userTeamId);
  assert.ok(mine.some(({ g }) => g.homeId === st.userTeamId) && mine.some(({ g }) => g.awayId === st.userTeamId), "the sample has a home and an away game of his");
  for (const { g, snap } of mine) {
    const side = g.homeId === st.userTeamId ? "home" : "away";
    const mins = minsOf(snap[side]);
    assert.ok(snap.style.poss > 60 && snap.style.poss < 140, `poss ${snap.style.poss}`);
    assert.equal(snap.style.core, Math.max(...mins), `${g.homeId}-${g.awayId}: the first man's minutes are his own side's`);
    assert.equal(snap.style.deep, mins.filter((m) => m >= 10).length);
    assert.ok(snap.style.coach.zh && snap.style.coach.en, "his coach is named in both languages");
  }
  const cpu = games.filter(({ g }) => g.homeId !== st.userTeamId && g.awayId !== st.userTeamId);
  assert.equal(cpu.length, 6);
  assert.ok(cpu.every(({ snap }) => snap.style === undefined), "nobody reads a CPU-vs-CPU report: nothing is attached to it");
});

test("a game already played is not replayed, and its report is the one it had", () => {
  const { st, games } = simSample(1, 0);
  const { g, snap } = games.find(({ g: x }) => x.homeId === st.userTeamId || x.awayId === st.userTeamId);
  const again = simScheduledGame(st, g);
  assert.equal(again, snap, "the same snapshot, not a second game");
  assert.deepEqual(again.style, snap.style);
});

test("the door the batch buttons use (sim my next game) hands out the same report, and spreading it into a batch entry keeps it", () => {
  const rng = lcg(19961219);
  const st = withRng(rng, () => historicalSeasonState(1996, 1));
  const r = simUserNextGame(st, { rng });
  assert.ok(r?.snap?.style?.poss > 60, "the next game of his carries the report");
  const youSide = r.game.homeId === st.userTeamId ? "home" : "away";
  const entry = { ...r.snap, youSide }; // what the quick-sim loops push into resultBatch
  assert.deepEqual(entry.style, r.snap.style);
  assert.equal(entry.style.core, Math.max(...minsOf(r.snap[youSide])));
});
