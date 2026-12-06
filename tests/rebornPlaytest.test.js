/**
 * Playtest bookkeeping (js/reborn/playtest.js): what a game asked the player, what he took and what he ignored, folded into `reborn.playtest`.
 * The rules are pinned as pure functions; the wiring reads real games (nothing about who wins is asserted, only the books).
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildSeason, playGame } from "../js/reborn/season.js";
import { createRebornState } from "../js/reborn/identity.js";
import { countsOf, emptyTally, experimentGames, foldPlaytest, noteAsk, noteSurge, optionStats, optionTable } from "../js/reborn/playtest.js";

const ROWS = JSON.parse(readFileSync(new URL("../js/data/roster.json", import.meta.url), "utf8")).players;

test("1. an ask counts every option on the table, the one taken, and an unanswered ask as ignored; a person and the autopilot are kept apart", () => {
  const t = emptyTally();
  noteAsk(t, { options: ["pass", "drive", "crash"] }, { choiceId: "crash", accepted: true });
  noteAsk(t, { options: ["pass", "drive"] }, null);
  noteAsk(t, { options: ["pass", "crash"] }, { choiceId: "pass", accepted: true }, true);
  assert.deepEqual(t.counts, {
    "h.asks": 2, "h.offered.pass": 2, "h.offered.drive": 2, "h.offered.crash": 1, "h.taken.crash": 1, "h.ignored": 1,
    "a.asks": 1, "a.offered.pass": 1, "a.offered.crash": 1, "a.taken.pass": 1,
  });
});

test("2. the classic clutch ask has no context: its one option is the shot, and a refused submission is offered but not taken", () => {
  const t = emptyTally();
  noteAsk(t, null, { shooterId: "x", accepted: true, kind: "clutch_shooter" });
  noteAsk(t, null, { shooterId: "x", accepted: false });
  assert.equal(t.counts["h.offered.clutch"], 2);
  assert.equal(t.counts["h.taken.clutch_shooter"], 1);
  assert.equal(t.counts["h.taken.clutch"] || 0, 0, "the refused one is not a taken option");
});

test("3. the surge question is counted as offered, and taken only when he said yes", () => {
  const t = emptyTally();
  noteSurge(t, "hold");
  noteSurge(t, "surge");
  noteSurge(t, "surge", true);
  assert.deepEqual(t.counts, { "h.offered.surge": 2, "h.taken.surge": 1, "a.offered.surge": 1, "a.taken.surge": 1 });
});

test("4. folding adds, never mutates, counts the game and the experiments it was played with; an old save without a ledger reads as empty", () => {
  const before = { version: 1, counts: { games: 2, "h.asks": 1 } };
  const frozen = JSON.stringify(before);
  const t = { counts: { "h.asks": 3, "h.offered.pass": 3 } };
  const after = foldPlaytest(before, t, { surge: true, askills: false, skilltree: true });
  assert.equal(JSON.stringify(before), frozen, "the previous ledger is untouched");
  assert.deepEqual(after.counts, { games: 3, "h.asks": 4, "exp.surge.games": 1, "exp.skilltree.games": 1, "h.offered.pass": 3 });
  assert.deepEqual(foldPlaytest(undefined, { counts: {} }, {}).counts, { games: 1 });
  assert.deepEqual(countsOf({}), {});
  assert.deepEqual(countsOf({ playtest: "junk" }), {}, "a broken ledger is read as empty, not trusted");
  assert.deepEqual(experimentGames(after.counts), { surge: 1, skilltree: 1 });
});

test("5. a rate is an unknown (null) when the option was never offered, and the table puts the most offered first, both modes together", () => {
  const counts = { "h.offered.crash": 4, "a.offered.crash": 6, "h.taken.crash": 1, "a.taken.crash": 4, "h.offered.pass": 20, "h.taken.pass": 20, "h.taken.ghost": 2 };
  assert.deepEqual(optionStats(counts, "crash"), { option: "crash", offered: 10, taken: 5, rate: 0.5 });
  assert.equal(optionStats(counts, "setscreen").rate, null);
  assert.deepEqual(optionTable(counts).map((r) => r.option), ["pass", "crash"], "ghost was never offered, so it is not a row");
});

const hero = (seed) => {
  const reborn = createRebornState(seed, ROWS);
  return { reborn, base: { ...buildSeason(reborn, ROWS), league: false } };
};
async function play(seed, games, opts) {
  let { reborn, base } = hero(seed);
  for (let g = 0; g < games; g++) {
    reborn.player.coachTrust = 60;
    reborn = (await playGame(reborn, { ...base, index: g }, ROWS, { trainingDone: false, ...opts })).reborn;
  }
  return reborn;
}
const FULL = { participation: { getMode: () => "full" } };
const sum = (counts, re) => Object.entries(counts).filter(([k]) => re.test(k)).reduce((t, [, n]) => t + n, 0);

test("6. real games: every ask is either taken or ignored, the options offered are the ones on the table, and the books carry the game count", async () => {
  let hookCalls = 0;
  const taker = await play("pt-1", 8, { ...FULL, onTakeover: async ({ context }) => { hookCalls += 1; return context?.options?.length ? { choiceId: context.options[0] } : null; } });
  const c = countsOf(taker);
  assert.equal(c["h.asks"], hookCalls, "the books hold exactly as many asks as the game really put to him (every ask site is booked)");
  assert.equal(c.games, 8);
  assert.ok(c["h.asks"] > 0, "Full mode asked him something in eight games");
  assert.equal(sum(c, /^h\.taken\./) + (c["h.ignored"] || 0), c["h.asks"], "taken + ignored = asked, nothing falls between");
  assert.ok(sum(c, /^h\.offered\./) >= c["h.asks"], "each ask offered at least one option");
  assert.equal(sum(c, /^a\./), 0, "nobody answered for himself in a mode that asks");
  const ignorer = await play("pt-1", 8, { ...FULL, onTakeover: async () => null });
  const d = countsOf(ignorer);
  assert.equal(d["h.ignored"], d["h.asks"], "an ignoring player takes nothing");
  assert.equal(sum(d, /^h\.taken\./), 0);
});

test("7. Automatic mode is booked under the hero's own answers (a.), a game nobody was asked in books only the game, and the experiments are named", async () => {
  const auto = await play("pt-2", 8, { participation: { getMode: () => "auto" }, activeSkills: true });
  const c = countsOf(auto);
  assert.ok(c["a.asks"] > 0, "the autopilot answered some questions");
  assert.equal(sum(c, /^h\./), 0, "and a person answered none of them");
  assert.equal(c["exp.askills.games"], 8);
  assert.equal(c["exp.surge.games"] || 0, 0, "an experiment that was off is not booked");
  const silent = countsOf(await play("pt-3", 3, {}));
  assert.deepEqual(silent, { games: 3 });
});

test("8. the books never reach the game: the same seed with and without a listener to the books plays the same report, and they are not in it", async () => {
  const a = hero("pt-4"), b = hero("pt-4");
  const opts = { trainingDone: false, ...FULL, onTakeover: async ({ context }) => (context?.options?.length ? { choiceId: context.options[0] } : null) };
  const x = await playGame(a.reborn, { ...a.base, index: 0 }, ROWS, opts);
  const y = await playGame({ ...b.reborn, playtest: { version: 1, counts: { games: 99, "h.asks": 500 } } }, { ...b.base, index: 0 }, ROWS, opts);
  assert.deepEqual(y.report, x.report, "a ledger already full changes nothing about the game");
  assert.equal("playtest" in x.report, false, "the report carries no bookkeeping");
  assert.equal(countsOf(y.reborn).games, 100);
});
