/**
 * C5d, the owner's ruling on the participation modes: how often you are asked decides how you play, not how fast you climb. Everyday
 * decisions pay with diminishing returns inside a game; the Automatic mode's hero answers by his own read and is graded like a click.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { ORDINARY_TRUST_SOFT_CAP, autoAnswer, combineGrades } from "../js/reborn/agency.js";
import { createRebornState } from "../js/reborn/identity.js";
import { buildSeason, playGame } from "../js/reborn/season.js";

const ROWS = JSON.parse(readFileSync(new URL("../js/data/roster.json", import.meta.url), "utf8")).players;
const grade = (trustDelta, tier) => ({ trustDelta, autonomyDelta: trustDelta, verdict: "x", decisionId: "d", tier });

test("1. everyday decisions have diminishing returns: the later ones are worth less than the first, and there is a ceiling", () => {
  const total = (n, t = 0.6, tier = "L1") => combineGrades(Array.from({ length: n }, () => grade(t, tier))).trustDelta;
  assert.ok(total(3) < total(20), "more still pays a little");
  assert.ok(total(20) - total(3) < total(3), `the 17 after the first 3 add less than the first 3 did (${total(3)} -> ${total(20)})`);
  assert.ok(total(20) < 20 * 0.6 / 2, "and nowhere near the straight sum");
  assert.ok(total(200, 2) <= ORTHO(ORDINARY_TRUST_SOFT_CAP), "and there is a ceiling");
  assert.ok(total(2, 0.6) > 1.1, "a couple of decisions are almost not squeezed at all");
  assert.ok(total(20, -0.6) < 0 && total(20, -0.6) > -ORDINARY_TRUST_SOFT_CAP - 0.01, "bad ones are squeezed the same way (a floor too)");
  assert.equal(total(1, 2), 2, "one decision is never touched");
});
const ORTHO = (cap) => cap + 1e-9;

test("2. a clutch moment or a disagreement (L3) is not squeezed, and sits on top of the everyday ones", () => {
  const mix = combineGrades([grade(2, "L3"), ...Array.from({ length: 20 }, () => grade(2, "L1"))]).trustDelta;
  assert.ok(mix > 4.5 && mix <= 6, `L3 +2 plus the squeezed everyday ones (about +3): ${mix}`);
  assert.equal(combineGrades([grade(2, "L3"), grade(2, "L3"), grade(2, "L3")]).trustDelta, 6, "three high-stakes calls count in full (to the per-game cap)");
  assert.ok(combineGrades(Array.from({ length: 3 }, () => grade(2, "L2"))).trustDelta < 6, "L2 is everyday");
});

test("3. the hero's own answer: a sharp reader finds the best option, a cloudy one often does not, and it is the same answer every time", () => {
  const options = ["drive", "pullup", "pass"];
  const values = { drive: 0.62, pullup: 0.58, pass: 1.0 };
  const picks = (iq) => Array.from({ length: 200 }, (_, i) => autoAnswer({ values, options, decisionId: `d${i}` }, iq).choiceId);
  const sharp = picks(99).filter((c) => c === "pass").length;
  const cloudy = picks(10).filter((c) => c === "pass").length;
  assert.ok(sharp > 190, `IQ 99 reads it almost every time (${sharp}/200)`);
  assert.ok(cloudy < 190 && cloudy > 40, `IQ 10 misses sometimes but is not blind or random (${cloudy}/200)`);
  assert.ok(sharp > cloudy, "a sharper mind is right more often");
  assert.deepEqual(picks(60), picks(60), "seeded: the same moment gives the same answer");
  assert.equal(autoAnswer({ values: { drive: 1, ghost: 5 }, options: ["drive"], decisionId: "x" }, 0).choiceId === "ghost", false, "never an option that is not on the table");
});

test("4. in a real game the Automatic mode's hero is asked nothing, yet his answers are graded: no fixed reward, same replay", async () => {
  const start = createRebornState("auto-graded-1", ROWS);
  start.player.coachTrust = 60;
  const season = { ...buildSeason(start, ROWS), league: false };
  let asks = 0;
  const run = async () => {
    let r = start;
    const out = [];
    for (let g = 0; g < 8; g++) {
      const res = await playGame(r, { ...season, index: g }, ROWS, { participation: { getMode: () => "auto" }, onTakeover: () => { asks++; return null; } });
      r = res.reborn;
      out.push(res.report.agency ? { d: res.report.agency.decisions || 1, t: res.report.agency.trustApplied, v: res.report.agency.verdict } : null);
    }
    return out;
  };
  const a = await run();
  assert.equal(asks, 0, "the player's hook is never called in Automatic mode");
  const graded = a.filter(Boolean);
  assert.ok(graded.length >= 3, `most games hold at least one graded decision of his own (${graded.length}/8)`);
  assert.ok(new Set(graded.map((x) => x.t)).size > 1 && new Set(graded.map((x) => x.v)).size > 1, "the grades differ from game to game: nothing is handed out");
  assert.deepEqual(await run(), a, "and the same seed replays the same");
});

test("5. the Automatic mode still never asks: a game with no hook and no mode keeps the classic path (nothing graded)", async () => {
  const start = createRebornState("auto-graded-1", ROWS);
  const res = await playGame(start, { ...buildSeason(start, ROWS), league: false, index: 0 }, ROWS, {});
  assert.equal(res.report.agency, null, "without a participation setting no decision is graded, as before");
});

test("6. the coach's line says when the calls were the hero's own (Automatic), and says nothing of the kind otherwise", async () => {
  const { describeAgencyFeedback } = await import("../js/ui/reborn/agencyView.js");
  const base = { verdict: "free_good_scored", decisions: 3, trustDelta: 1, trustApplied: 1, autonomyBefore: 10, autonomyAfter: 11 };
  assert.match(describeAgencyFeedback({ ...base, auto: true }, "en"), /Automatic: your player made the calls · 3 decisions/);
  assert.match(describeAgencyFeedback({ ...base, auto: true }, "zh"), /自动：球员自己做的判断 · 本场 3 个决定/);
  assert.doesNotMatch(describeAgencyFeedback(base, "en"), /Automatic/);
  const start = createRebornState("auto-graded-1", ROWS);
  start.player.coachTrust = 60;
  const res = await playGame(start, { ...buildSeason(start, ROWS), league: false, index: 0 }, ROWS, { participation: { getMode: () => "auto" } });
  const human = await playGame(start, { ...buildSeason(start, ROWS), league: false, index: 0 }, ROWS, { participation: { getMode: () => "key" }, onTakeover: ({ context }) => (context ? { choiceId: "pass" } : null) });
  if (res.report.agency) assert.equal(res.report.agency.auto, true, "a graded game in Automatic carries the flag");
  if (human.report.agency) assert.equal(human.report.agency.auto, false, "a click does not");
});
