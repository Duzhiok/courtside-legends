/**
 * B214 (the last item): "autonomy is written, saved, restored, and settled once" had no test that could fail. A hero who simply follows his coach never moves autonomy, and a real game
 * rarely produces the one-sided agency result that does, so every other test went green with the write line deleted (checked by mutation). `playGame` now takes a finished agency result
 * (`agencyResult`, a test seam: null in every real game); everything after it is the real path: grading is bypassed, the settlement, the save and the resume are not.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRebornState } from "../js/reborn/identity.js";
import { buildSeason, playGame } from "../js/reborn/season.js";
import { regularGames } from "../js/reborn/playoffFlow.js";
import * as A from "../js/reborn/agency.js";
import { createRootState, readRootSave, writeRootSave } from "../js/data/saveRoot.js";
import { createMemoryStorage } from "./helpers/memoryStorage.js";

const ROWS = JSON.parse(readFileSync(new URL("../js/data/roster.json", import.meta.url), "utf8")).players;

// Two finished results from the real grader (rebornAgency.test.js pins what each one is): an independent call that worked (+MAX autonomy), one that failed (-MAX).
const GOOD = A.evaluateDecision({ tolerance: 0.25, hadInstruction: true, followed: false, quality: 0.9, execution: 1 });
const BAD = A.evaluateDecision({ tolerance: 0.25, hadInstruction: true, followed: false, quality: -0.9, execution: -1 });

const fresh = (seed, autonomy = null) => {
  const reborn = createRebornState(seed, ROWS);
  if (autonomy !== null) reborn.player.autonomy = autonomy;
  return reborn;
};
// The season a saved run resumes into: the schedule, advanced past every regular-season game already in the log (rebornView.js does exactly this on load).
const resume = (reborn) => { const season = buildSeason(reborn, ROWS); season.index = regularGames(reborn, season.year).length; return season; };
const play = (reborn, agencyResult) => playGame(reborn, resume(reborn), ROWS, agencyResult === undefined ? {} : { agencyResult });
const saveAndLoad = (reborn) => {
  const storage = createMemoryStorage();
  writeRootSave(createRootState({ reborn }), storage);
  return readRootSave(storage).reborn;
};

test("the settled autonomy is written onto the run, from the autonomy he walked in with, and the run he was handed is untouched", async () => {
  assert.equal(GOOD.autonomyDelta, A.MAX_AUTONOMY_PER_GAME);
  assert.equal(BAD.autonomyDelta, -A.MAX_AUTONOMY_PER_GAME);
  const before = fresh("autonomy-save-1", 40);
  const snapshot = structuredClone(before);
  const out = await play(before, GOOD);
  assert.equal(out.reborn.player.autonomy, 40 + A.MAX_AUTONOMY_PER_GAME, "the run that comes back carries the new autonomy");
  assert.equal(out.report.agency.autonomyBefore, 40);
  assert.equal(out.report.agency.autonomyAfter, 40 + A.MAX_AUTONOMY_PER_GAME, "and the report says the same number");
  assert.deepEqual(before, snapshot, "playGame settles into a copy: the run it was given is exactly as it was");
  const lost = await play(fresh("autonomy-save-1", 40), BAD);
  assert.equal(lost.reborn.player.autonomy, 40 - A.MAX_AUTONOMY_PER_GAME, "a call that failed takes it back");
});

test("autonomy stays inside its bounds at both ends", async () => {
  const top = await play(fresh("autonomy-save-2", 98), GOOD);
  assert.equal(top.reborn.player.autonomy, A.clampAutonomy(98 + A.MAX_AUTONOMY_PER_GAME));
  assert.ok(top.reborn.player.autonomy <= 100);
  const floor = await play(fresh("autonomy-save-2", 2), BAD);
  assert.equal(floor.reborn.player.autonomy, A.clampAutonomy(2 - A.MAX_AUTONOMY_PER_GAME));
  assert.ok(floor.reborn.player.autonomy >= 0);
});

test("saved and read back, the next game starts from it, and the game already settled is not played again", async () => {
  const first = await play(fresh("autonomy-save-3"), GOOD);
  const start = A.AUTONOMY_START;
  assert.equal(first.reborn.player.autonomy, start + A.MAX_AUTONOMY_PER_GAME);

  const loaded = saveAndLoad(first.reborn);
  assert.equal(loaded.player.autonomy, start + A.MAX_AUTONOMY_PER_GAME, "the save holds it");
  assert.deepEqual(loaded.player.autonomy, first.reborn.player.autonomy);

  const resumed = resume(loaded);
  assert.equal(resumed.index, 1, "the season resumes after the game that was settled, so its delta cannot be applied a second time");
  const second = await playGame(loaded, resumed, ROWS, { agencyResult: GOOD });
  assert.equal(second.report.agency.autonomyBefore, start + A.MAX_AUTONOMY_PER_GAME, "game 2 walks in with what game 1 left, as read from the save");
  assert.equal(second.reborn.player.autonomy, start + 2 * A.MAX_AUTONOMY_PER_GAME, "and the two settle once each");
  assert.equal(saveAndLoad(second.reborn).player.autonomy, start + 2 * A.MAX_AUTONOMY_PER_GAME, "and so does the second save");
});

test("the same run settled twice gives the same autonomy: nothing accumulates outside the run", async () => {
  const a = await play(fresh("autonomy-save-4", 30), GOOD);
  const b = await play(fresh("autonomy-save-4", 30), GOOD);
  assert.equal(a.reborn.player.autonomy, b.reborn.player.autonomy);
  assert.equal(a.reborn.player.autonomy, 30 + A.MAX_AUTONOMY_PER_GAME, "not 30 + 2 x MAX: a second settlement of the same game starts from the same 30");
});

test("the seam changes only what is settled: the game is the same game, a game with no agency leaves autonomy alone, and trust is settled from the same result", async () => {
  const plain = await play(fresh("autonomy-save-5", 25));
  const nullSeam = await play(fresh("autonomy-save-5", 25), null);
  const injected = await play(fresh("autonomy-save-5", 25), GOOD);
  // Production path: no result passed and null are the same game, bit for bit (no extra draw, no changed branch).
  assert.deepEqual(nullSeam.report, plain.report);
  assert.deepEqual(nullSeam.reborn, plain.reborn);
  assert.equal(plain.reborn.player.autonomy, 25, "a hero who was never asked anything keeps his autonomy");
  // The game itself is not touched by what is handed in to settle.
  assert.deepEqual(injected.report.score, plain.report.score, "same score");
  assert.deepEqual(injected.report.line, plain.report.line, "same box line");
  // Trust is settled from the same result as autonomy: the agency part of the ladder is the injected delta.
  const part = injected.report.trustParts.find((p) => p.kind === "agency");
  assert.ok(part, "trust took the agency part");
  assert.equal(part.delta, Math.round(GOOD.trustDelta));
});
