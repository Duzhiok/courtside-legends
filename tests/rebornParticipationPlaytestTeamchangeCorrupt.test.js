/**
 * B364: corrupt-input guards for js/reborn/participation.js, js/reborn/playtestRecord.js
 * and js/reborn/teamchange.js. A corrupt save/context must never fabricate a decision
 * ask/tier, importance/opportunity, trust, skill, trade interest, a win, minutes or
 * fragment earnings (null trust reading as 0, "false" asking, Infinity carried trust),
 * and never throw on null/non-object/null-entry shapes; it falls back to the existing
 * defaults (no ask / L1 / n/a / camp trust / no facts / no transfer). Valid inputs
 * are byte-identical (anchor test).
 */
import test from "node:test";
import assert from "node:assert/strict";
import * as P from "../js/reborn/participation.js";
import { playtestRecord } from "../js/reborn/playtestRecord.js";
import * as TC from "../js/reborn/teamchange.js";

const NOW = new Date("2026-12-25T10:00:00.000Z");

test("anchor: valid inputs are unchanged", () => {
  assert.equal(P.importanceOf({ score: { home: 100, away: 98 }, quarter: 4, clock: 200 }), 0.87);
  assert.equal(P.opportunityOf({ a: 1, b: 0.1, setup: 5 }), 1);
  assert.equal(P.askTier({ critical: true }), "L3");
  assert.equal(P.askTier({ importance: 0.55 }), "L2");
  assert.equal(P.shouldOfferDecision({ mode: "key", onCourt: true, opportunity: 0.5 }), true);
  assert.equal(P.bubbleWindow(2), P.BUBBLE_MS_QUICK);
  assert.equal(P.nextIgnored(2, false), 3);
  const store = { v: null, setItem(k, v) { this.v = v; } };
  assert.equal(P.writeAutoDefense(true, store), true);
  assert.equal(store.v, "1");
  assert.equal(TC.carriedTrust(80), 53);
  assert.equal(TC.carriedTrust(20), 25);
  assert.equal(TC.skillOf("big", { paint: 80, interiorDef: 60 }), 70);
  assert.equal(TC.interestOf(80, { weakest: 60 }), 0.9);
  assert.equal(TC.interestLabel(0.65), "good");
  const text = playtestRecord({ reborn: { player: { coachTrust: 50, autonomy: 40, seasonYear: 2025, seasonLog: [{ min: 20, won: true, year: 2025, trust: 50, gs: 10 }] } }, experiments: ["surge"], now: NOW });
  assert.match(text, /trust \/ role: 50 \//);
  assert.match(text, /record this season: 1-0/);
});

test("participation: corrupt sim/values fabricate no importance, opportunity, tier or ask", () => {
  assert.equal(P.importanceOf(null), 0);
  assert.equal(P.importanceOf({ score: { home: "100", away: 98 }, quarter: 4, clock: 200 }), 0);
  assert.equal(P.importanceOf({ score: { home: Infinity, away: 98 }, quarter: 4, clock: 200 }), 0);
  assert.equal(P.importanceOf({ score: { home: 100, away: 98 }, quarter: "4", clock: 200 }), 0.26);
  assert.equal(P.opportunityOf({ a: "1", b: 0 }), 0);
  assert.equal(P.opportunityOf({ a: Infinity, b: 0 }), 0);
  assert.equal(P.opportunityOf({ a: true, b: 0 }), 0);
  assert.equal(P.askTier(null), "L1");
  assert.equal(P.askTier({ critical: "false" }), "L1");
  assert.equal(P.askTier({ importance: "0.9" }), "L1");
  assert.equal(P.askTier({ opportunity: Infinity }), "L1");
  assert.equal(P.shouldOfferDecision(null), false);
  assert.equal(P.shouldOfferDecision({ mode: "full", onCourt: "false" }), false);
  assert.equal(P.shouldOfferDecision({ mode: "key", onCourt: true, isCritical: "false", opportunity: "0.9" }), false);
  assert.equal(P.shouldOfferDecision({ mode: "full", onCourt: true, fastSimulation: "false" }), true);
  assert.equal(P.bubbleWindow("2"), P.BUBBLE_MS);
  assert.equal(P.bubbleWindow(Infinity), P.BUBBLE_MS);
  assert.equal(P.nextIgnored("2", false), 1);
  assert.equal(P.nextIgnored(2, "false"), 3);
  assert.equal(P.nextIgnored(NaN, false), 1);
  const store = { v: null, setItem(k, v) { this.v = v; } };
  assert.equal(P.writeAutoDefense("false", store), false);
  assert.equal(store.v, "0");
  assert.equal(Object.isFrozen(P.MODE_PACING.key), true);
  assert.equal(Object.isFrozen(P.MODE_LABELS.key), true);
});

test("participation: corrupt gate options fall back to the default mode, never throw", () => {
  assert.equal(P.createDecisionGate(null).ask(null), false);
  assert.equal(P.createDecisionGate({ getMode: "full" }).ask({ critical: true }), true);
  assert.equal(P.createDecisionGate({ getMode: () => { throw new Error("x"); } }).mode(), "key");
  const gate = P.createDecisionGate({ getMode: () => "key" });
  assert.equal(gate.ask({ critical: "false" }), false);
  assert.equal(gate.asked, 0);
});

test("playtestRecord: null/non-array shapes and an invalid date do not throw or fabricate", () => {
  const text = playtestRecord(null);
  assert.match(text, /trust \/ role: n\/a/);
  const text2 = playtestRecord({ reborn: null, page: null, experiments: "surge", errors: "boom", now: new Date(NaN) });
  assert.match(text2, /when: n\/a/);
  assert.match(text2, /experiments on: none/);
  assert.match(text2, /## errors on this page load\n {2}none/);
});

test("playtestRecord: corrupt trust/autonomy stay unknown, not 0 or coerced", () => {
  for (const coachTrust of [null, "50", true, Infinity, [50]]) {
    const text = playtestRecord({ reborn: { player: { coachTrust, autonomy: "40", seasonLog: [] } }, now: NOW });
    assert.match(text, /trust \/ role: n\/a/, `coachTrust=${String(coachTrust)}`);
    assert.match(text, /autonomy: n\/a/);
  }
});

test("playtestRecord: corrupt season-log entries fabricate no played game, win or minutes", () => {
  const seasonLog = [null, "x", { min: "30", won: "false", year: 2025 }, { min: Infinity, won: true, year: 2025 },
    { min: 20, won: true, year: 2025, trust: 50, gs: 10 }];
  const text = playtestRecord({ reborn: { player: { seasonYear: 2025, seasonLog } }, now: NOW });
  assert.match(text, /games in the log \(all seasons \/ this season \/ played this season\): 3 \/ 3 \/ 1/);
  assert.match(text, /record this season: 1-0/);
  assert.match(text, /minutes per game, last 1 played: 20/);
});

test("playtestRecord: corrupt fragment history fabricates no earnings; prototype/unknown reasons are dropped, only the real vocabulary counts", () => {
  // B389: fragmentLedger types history reasons against the REASONS vocabulary
  // (standout/rivalry-win/duel-win), so prototype keys and unknown strings in a
  // corrupt save never reach the record — they are dropped, not counted.
  const history = [
    { gameId: "g1", earned: "5", reasons: "standout" },
    { gameId: "g2", earned: 3, reasons: ["__proto__", "constructor", "toString", "bogus", "standout", null, 5] },
  ];
  const text = playtestRecord({ reborn: { player: { seasonLog: [], fragments: { balance: 3, history } } }, now: NOW });
  assert.match(text, /earned in the last 2 paid games: 3/);
  assert.match(text, /reasons in those games: standout 1\n/);
  assert.doesNotMatch(text, /__proto__|constructor|bogus/);
  assert.equal({}.standout, undefined);
  assert.equal(Object.prototype.standout, undefined);
});

test("teamchange: corrupt trust/skill/interest fabricate nothing", () => {
  for (const v of ["80", Infinity, true, [80], NaN, null]) assert.equal(TC.carriedTrust(v), 25, `carriedTrust(${String(v)})`);
  assert.equal(TC.skillOf("big", { paint: "90", interiorDef: 60 }), 30);
  assert.equal(TC.skillOf("big", { paint: Infinity, interiorDef: 60 }), 30);
  assert.equal(TC.interestOf("90", { weakest: 60 }), 0.5);
  assert.equal(TC.interestOf(Infinity, { weakest: 60 }), 0.5);
  assert.equal(TC.interestOf(80, null), 0.5);
  assert.equal(TC.interestOf(70, { weakest: 70 }, { freeAgent: "false" }), 0.5);
  assert.equal(TC.interestLabel("0.9"), "slim");
  assert.equal(TC.interestLabel(Infinity), "slim");
});

test("teamchange: corrupt rows/blocker/transfer fall back to null/false, never throw or move him", () => {
  assert.equal(TC.teamFacts("12345678", { pos: "PG", id: "hero" }, "big"), null);
  assert.equal(TC.teamFacts([null, null, null, null, null, null, null, null], { pos: "PG", id: "hero" }, "big"), null);
  const stringMpg = Array.from({ length: 8 }, (_, i) => ({ mpg: "30", pos: "PG", id: `p${i}` }));
  assert.equal(TC.teamFacts(stringMpg, { pos: "PG", id: "hero" }, "big"), null);
  assert.equal(TC.tradeBlocker({ player: { tradeRequest: { year: 2025 } } }, null), null);
  assert.equal(TC.tradeBlocker({ player: { tradeRequest: { year: 2025 } } }, { year: "2025" }), null);
  assert.equal(TC.tradeBlocker({ player: { tradeRequest: { year: 2025 } } }, { year: 2025 }), "used");
  assert.equal(TC.applyTransfer(null, 2025), false);
  assert.equal(TC.applyTransfer({ player: null }, 2025), false);
  const bad = { player: { teamId: "AAA", coachTrust: 80, transfer: { year: 2025, to: 123 } } };
  assert.equal(TC.applyTransfer(bad, 2025), false);
  assert.equal(bad.player.teamId, "AAA");
  const good = { player: { teamId: "AAA", coachTrust: Infinity, transfer: { year: 2025, to: "BOS" } } };
  assert.equal(TC.applyTransfer(good, 2025), true);
  assert.equal(good.player.teamId, "BOS");
  assert.equal(good.player.coachTrust, 25);
});
