// B412: corrupt-input guards for feedTier + liveGoals + askView. Valid shapes byte-identical;
// corrupt shapes fall back to normal/empty/hidden, never fabricate tier/goal/progress/label.
import test from "node:test";
import assert from "node:assert/strict";
import { feedEventTier, legendHeadline } from "../js/ui/feedTier.js";
import { barPercent, liveGoalsHtml } from "../js/ui/liveGoals.js";
import { askHtml } from "../js/ui/reborn/askView.js";

const boom = () => { throw new Error("boom"); };
const getter = (obj, key) => Object.defineProperty(obj, key, { get: boom });
const made = (over = {}) => ({
  type: "score", text: "X", possession: "home", quarter: 4, clock: 2,
  score: { home: 70, away: 69 }, meta: { shot: { made: true, pts: 2 } }, ...over,
});
const facts = (over = {}) => ({
  trust: 31, role: "bench", expected: 4, judged: 0, meanGs: null, trainedWeeks: 0,
  rivalName: null, rivalGap: null, cooldownLeft: 0, chanceLeft: 0, tryoutUsed: false, ...over,
});
const goal = (over = {}) => ({
  goal: { id: "assists", n: 35 }, id: "assists", cur: 20, target: 35, status: "open", ...over,
});

test("anchor: valid tier/headline/goals/ask render as before", () => {
  assert.deepEqual(feedEventTier(made()), { tier: "legend", kind: "buzzer" });
  assert.deepEqual(feedEventTier(made({ clock: 60 }), { run: { side: "home", milestone: true } }), { tier: "legend", kind: "run" });
  assert.equal(legendHeadline("run", "en", { points: 12 }), "12-0 run!");
  assert.equal(legendHeadline("buzzer", "en"), "Buzzer-beater!");
  assert.match(liveGoalsHtml({ progress: [goal()], lang: "en" }), /20 \/ 35/);
  assert.equal(barPercent({ cur: 7, target: 10 }), 70);
  const html = askHtml({ reborn: { player: {} }, facts: facts(), lang: "en" });
  assert.match(html, /data-ask="minutes"(?! disabled)/);
  assert.match(askHtml({
    reborn: { player: { ask: { boostLeft: 2, facts: facts(), verdict: "grant", reason: "excellent" } } },
    facts: facts({ cooldownLeft: 5 }), lang: "en",
  }), /2 games one tier up still to come/);
});

test("feedTier: coerced numerics/booleans fabricate no legend", () => {
  for (const ev of [
    made({ quarter: "4" }), made({ quarter: 4.5 }),
    made({ score: { home: "70", away: 69 } }), made({ score: { home: Infinity, away: 69 } }),
    made({ score: { home: 70, away: true } }), made({ meta: { shot: { made: "false", pts: 2 } } }),
    made({ meta: { shot: { made: true, pts: "2" } } }), made({ meta: { shot: { made: true, pts: 99 } } }),
    made({ meta: { shot: { made: true, pts: true } } }),
  ]) assert.equal(feedEventTier(ev).tier, "normal", JSON.stringify(ev));
  assert.equal(feedEventTier(made({ quarter: 2, clock: 60 }), { run: { side: "home", milestone: "false" } }).tier, "normal");
  // corrupt clock kills only the timing tiers: a real Q4 go-ahead is still important, never legend
  assert.equal(feedEventTier(made({ clock: "2" })).tier, "important");
  assert.equal(feedEventTier(made({ clock: -5 })).tier, "important");
  assert.equal(feedEventTier({ type: "score", possession: "home" }, { run: { side: "home", milestone: 1 } }).tier, "normal");
});

test("feedTier: non-record/throwing shapes and options never throw or fabricate", () => {
  for (const ev of [null, undefined, "score", 42, [], Symbol("x")]) assert.equal(feedEventTier(ev).tier, "normal");
  assert.equal(feedEventTier(made(), null).tier, "legend"); // corrupt options = no run, event still real
  assert.equal(feedEventTier(made(), { run: getter({}, "milestone") }).tier, "legend");
  assert.equal(feedEventTier(getter(made(), "type")).tier, "normal");
  assert.equal(feedEventTier(getter(made(), "meta")).tier, "normal");
  assert.equal(feedEventTier(made({ meta: getter({}, "shot") })).tier, "normal");
  assert.equal(feedEventTier(made({ score: getter({ home: 70 }, "away") })).tier, "normal");
  assert.equal(feedEventTier(Object.freeze(made())).tier, "legend");
});

test("feedTier: block text must be a real string; corrupt score/clock drops clutch", () => {
  const block = (over = {}) => ({ type: "miss", text: "Gobert blocks Paul!", possession: "home", quarter: 4, clock: 10, score: { home: 80, away: 82 }, ...over });
  assert.deepEqual(feedEventTier(block()), { tier: "legend", kind: "block" });
  for (const text of [{ toString: () => "blocks" }, ["blocks"], Symbol("b"), { toString: boom }, 42]) {
    assert.equal(feedEventTier(block({ text })).tier, "normal");
  }
  assert.equal(feedEventTier(block({ clock: "10" })).tier, "important");
  assert.equal(feedEventTier(block({ score: { home: "80", away: 82 } })).tier, "important");
  assert.equal(feedEventTier(getter(block(), "text")).tier, "normal");
});

test("legendHeadline: prototype/coerced kind and corrupt points fabricate nothing", () => {
  for (const kind of ["constructor", "__proto__", "toString", ["buzzer"], { toString: () => "buzzer" }, Symbol("k"), null]) {
    assert.equal(legendHeadline(kind, "en"), "");
  }
  for (const points of ["12", Infinity, NaN, true, -3, 2.5, { toString: () => "12" }, Symbol("p")]) {
    assert.equal(legendHeadline("run", "en", { points }), "");
  }
  assert.equal(legendHeadline("run", "en", null), "");
  assert.equal(legendHeadline("run", "en", getter({}, "points")), "");
  assert.equal(legendHeadline("goahead", "zh"), "关键反超！");
});

test("liveGoals: non-array progress and corrupt entries render nothing fabricated", () => {
  for (const progress of ["x", 42, { length: 1 }, null, undefined]) assert.equal(liveGoalsHtml({ progress }), "");
  assert.equal(liveGoalsHtml(null), "");
  assert.equal(liveGoalsHtml({ progress: [null, "x", 42, []] }), "");
  const mixed = liveGoalsHtml({ progress: [null, goal()], lang: "en" });
  assert.match(mixed, /data-goal="assists"/);
  assert.equal((mixed.match(/<li/g) || []).length, 1);
  assert.equal(liveGoalsHtml({ progress: [getter(goal(), "status")] }), "");
  assert.equal(liveGoalsHtml({ progress: [Object.freeze(goal())], lang: "en" }).includes("20 / 35"), true);
});

test("liveGoals: prototype/coerced status/id and corrupt numbers drop the row", () => {
  for (const item of [
    goal({ status: ["done"] }),
    goal({ id: ["assists"] }), goal({ id: { toString: () => "assists" } }), goal({ id: "" }),
    goal({ cur: "20" }), goal({ cur: Infinity }), goal({ cur: true }), goal({ target: "35" }),
    goal({ target: 0 }), goal({ target: -5 }), goal({ goal: { id: "nope", n: 1 } }),
    goal({ goal: null }), goal({ id: "margin", goal: { id: "margin", n: 10 }, cur: "3", target: 10 }),
  ]) assert.equal(liveGoalsHtml({ progress: [item], lang: "en" }), "", JSON.stringify(item));
  // unknown real status keeps the existing open fallback, but prints the sanitized status
  for (const status of ["weird", "constructor", "__proto__"]) {
    const h = liveGoalsHtml({ progress: [goal({ status })], lang: "en" });
    assert.match(h, /data-status="open"/); assert.doesNotMatch(h, /undefined|constructor|__proto__/);
  }
  const html = liveGoalsHtml({ progress: [goal({ status: "weird" })], lang: "en" });
  assert.match(html, /data-status="open"/);
  assert.doesNotMatch(html, /weird|undefined/);
});

test("barPercent: only finite real numbers count", () => {
  for (const item of [null, "x", [], { cur: "7", target: 10 }, { cur: 7, target: "10" },
    { cur: Infinity, target: 10 }, { cur: 7, target: Infinity }, { cur: true, target: 1 },
    { cur: 7, target: -10 }, { cur: NaN, target: 10 }, getter({ target: 10 }, "cur")]) {
    assert.equal(barPercent(item), 0);
  }
  assert.equal(barPercent({ cur: -12, target: 10 }), 0);
  assert.equal(barPercent({ cur: 50, target: 35 }), 100);
});

test("askView: corrupt reborn/facts/arg hide the panel, never throw", () => {
  for (const arg of [null, "x", 42, [], {}, { reborn: "x", facts: facts() }, { reborn: { player: {} }, facts: "x" },
    { reborn: {}, facts: facts() }, { reborn: { player: null }, facts: facts() },
    { reborn: getter({}, "player"), facts: facts() }, { reborn: { player: {} }, facts: getter(facts(), "role") }]) {
    assert.equal(askHtml(arg), "");
  }
  assert.match(askHtml({ reborn: Object.freeze({ player: Object.freeze({}) }), facts: Object.freeze(facts()), lang: "en" }), /Talk to the coach/);
});

test("askView: coerced facts fabricate no verdict numbers or enabled ask", () => {
  // string cooldown must not block, string judged/meanGs must not grant
  const html = askHtml({ reborn: { player: {} }, facts: facts({ cooldownLeft: "3", judged: "9", meanGs: "99", expected: "4" }), lang: "en" });
  assert.doesNotMatch(html, /ask again after|averaged 99|data-ask="minutes" disabled/);
  const blocked = askHtml({ reborn: { player: {} }, facts: facts({ cooldownLeft: 3 }), lang: "en" });
  assert.match(blocked, /ask again after 3 more games/);
  assert.match(blocked, /data-ask="minutes" disabled/);
});

test("askView: corrupt last/stored/boostLeft/trial fabricate no answer or chance", () => {
  const base = { reborn: { player: {} }, facts: facts(), lang: "en" };
  for (const last of ["x", 42, { kind: "ask" }, { kind: "ask", result: null, facts: facts() },
    { kind: "bogus", result: { reason: "excellent" }, facts: facts() },
    { kind: "ask", result: { reason: "excellent" }, facts: "x" },
    getter({ kind: "ask", result: { reason: "excellent" } }, "facts")]) {
    assert.doesNotMatch(askHtml({ ...base, last }), /ask-answer/);
  }
  for (const boostLeft of ["2", true, Infinity, 2.5, -1]) {
    const html = askHtml({
      reborn: { player: { ask: { boostLeft, facts: facts(), verdict: "grant", reason: "excellent" } } },
      facts: facts({ cooldownLeft: "5" }), lang: "en",
    });
    assert.doesNotMatch(html, /ask-chance|ask-answer|Infinity/);
  }
  const trial = askHtml({
    reborn: { player: { ask: { boostLeft: 2, trial: "false", facts: facts(), verdict: "grant", reason: "excellent" } } },
    facts: facts({ cooldownLeft: 5 }), lang: "en",
  });
  assert.match(trial, /2 games one tier up/);
  assert.doesNotMatch(trial, /Starter trial/);
});
