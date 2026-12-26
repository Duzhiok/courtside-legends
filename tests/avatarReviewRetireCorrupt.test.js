// B427: corrupt-input guards for avatarMount + reborn reviewView + timeTravel retireCard.
// Valid input is unchanged; corrupt input falls back to the existing default
// renderer / no review card / hidden-or-inert retire card, never fabricating
// a renderer choice, a review outcome, or a retirement.
import test from "node:test";
import assert from "node:assert/strict";
import { createMemoryStorage } from "./helpers/memoryStorage.js";
import { poachReadyRoot } from "./helpers/careerFixtures.js";
import * as m from "../js/ui/avatarMount.js";
import { reviewHtml, reviewOutcomeText } from "../js/ui/reborn/reviewView.js";
import { createRetireCard } from "../js/ui/timeTravel/retireCard.js";

const boom = () => { throw new Error("boom"); };
const getter = (obj, key) => Object.defineProperty(obj, key, { get: boom });
const goals = () => ([
  { id: "perf", value: 11, need: 10, met: true },
  { id: "type", met: true, sub: [{ id: "pts", zh: "得分 8 分以上", en: "8+ points", met: true }, { id: "gs", zh: "综合表现 6 分以上", en: "an overall line of 6+", met: false }] },
  { id: "security", value: 1.5, need: 2.5, met: true },
  { id: "trust", value: 55, need: 50, met: false },
]);
const storedReview = (patch = {}) => ({
  reborn: { player: { seasonLog: [], review: { status: "passed", endedAtLog: 0, type: "scorer", result: { goals: goals() }, ...patch } } },
  lang: "en",
});

function fakeDom() {
  const els = {};
  for (const sel of ["#tt-retire", "#tt-retire-note", "#tt-retire-preview", "#btn-retire"]) {
    els[sel] = { hidden: false, textContent: "", innerHTML: "", handler: null, addEventListener(ev, fn) { this.handler = fn; } };
  }
  globalThis.document = { querySelector: (sel) => els[sel] ?? null };
  return els;
}

test("anchor: valid renderer choice, review outcome/card and retire card are unchanged", () => {
  const s = createMemoryStorage();
  assert.equal(m.writeRendererPref("3d", s), true);
  assert.equal(m.readRendererPref(s), "3d");
  assert.equal(m.chosenRenderer("", s), "3d");
  assert.equal(m.chosenRenderer("?avatar=2d", s), "2d");
  assert.equal(m.hasRendererOverride("?x=1&avatar=3d"), true);
  assert.equal(m.canReuseViewer({ renderer: "2d", canvas: {} }, "k", "k"), true);
  assert.equal(
    reviewOutcomeText({ status: "passed", result: { goals: goals() } }, "en"),
    "Start review passed (3/4 goals): you start the next 3 games, with trust still judged at your real tier.",
  );
  const html = reviewHtml(storedReview());
  assert.ok(html.includes('data-testid="review-result"') && html.includes("Scorer standard: 1/2"), html);
  const els = fakeDom();
  const card = createRetireCard({ lang: () => "en", setStatus() {}, commit() {}, currentRootState: () => null, renderScreen() {} });
  card.render(poachReadyRoot());
  assert.equal(els["#tt-retire"].hidden, false);
  assert.ok(els["#tt-retire-note"].textContent.includes("hang up the whistle"));
  assert.ok(els["#tt-retire-preview"].innerHTML.includes("tt-retire-tier"));
  card.wire();
  assert.equal(typeof els["#btn-retire"].handler, "function");
  delete globalThis.document;
});

test("avatarMount: coerced/throwing search never fabricates an override or a renderer", () => {
  for (const bad of [Symbol("x"), 10n, 123, ["?avatar=3d"], { toString: () => "?avatar=3d" }, { toString: boom }]) {
    assert.equal(m.hasRendererOverride(bad), false);
    assert.equal(m.chosenRenderer(bad, createMemoryStorage()), "2d");
    assert.equal(typeof m.chooseAvatarMount(bad, createMemoryStorage()), "function");
  }
});

test("avatarMount: corrupt storage is refused, never read through or written to the real one", () => {
  assert.equal(m.readRendererPref(Object.assign([], { getItem: () => "3d" })), null);
  assert.equal(m.readRendererPref("junk"), null);
  assert.equal(m.readRendererPref(null), null);
  assert.equal(m.writeRendererPref("3d", null), false);
  assert.equal(m.writeRendererPref("3d", {}), false);
  assert.equal(m.writeRendererPref("3d", { setItem: "x" }), false);
  assert.equal(m.writeRendererPref("3d", getter({}, "setItem")), false);
  assert.equal(m.chosenRenderer("", Object.assign([], { getItem: () => "3d" })), "2d");
});

test("avatarMount: canReuseViewer only reuses a real 2D canvas under a real non-empty key", () => {
  const fig = { renderer: "2d", canvas: {} };
  assert.equal(m.canReuseViewer(getter({}, "renderer"), "k", "k"), false);
  assert.equal(m.canReuseViewer(getter({ renderer: "2d" }, "canvas"), "k", "k"), false);
  assert.equal(m.canReuseViewer({ renderer: "2d", canvas: "false" }, "k", "k"), false);
  assert.equal(m.canReuseViewer(Object.assign([], fig), "k", "k"), false);
  const sym = Symbol("k"); const obj = {};
  assert.equal(m.canReuseViewer(fig, sym, sym), false);
  assert.equal(m.canReuseViewer(fig, obj, obj), false);
  assert.equal(m.canReuseViewer(fig, "", ""), false);
});

test("reviewView: corrupt outcome is null, never a fabricated pass/fail/inconclusive", () => {
  for (const bad of [null, "passed", 1, Symbol("x"), [], { status: "passed" }, { status: "passed", result: null },
    { status: "passed", result: { goals: "x" } }, { status: "bogus", result: { goals: goals() } },
    { status: "passed", result: { goals: goals().map((g) => ({ ...g, met: "false" })) } },
    { status: "passed", result: { goals: new Array(100000).fill({ met: true }) } },
    getter({ result: { goals: goals() } }, "status"),
    { status: "failed", result: { goals: [getter({}, "met"), ...goals().slice(1)] } }]) {
    assert.equal(reviewOutcomeText(bad, "en"), null);
  }
});

test("reviewView: corrupt card input drops the card instead of throwing or inventing rows", () => {
  for (const bad of [null, "x", Symbol("x"), [], getter({}, "reborn"), { reborn: getter({}, "player") },
    storedReview({ result: { goals: "junk" } }),
    storedReview({ result: { goals: [{ id: "constructor", met: "false" }, ...goals().slice(1)] } }),
    storedReview({ result: { goals: goals().map((g) => (g.id === "perf" ? { ...g, value: Symbol("v") } : g)) } }),
    storedReview({ result: { goals: goals().map((g) => (g.id === "type" ? { ...g, sub: "junk" } : g)) } }),
    storedReview({ result: { goals: goals().map((g) => (g.id === "trust" ? { ...g, value: NaN, need: Infinity } : g)) } })]) {
    assert.equal(reviewHtml(bad), "");
  }
  // Live review whose type is a prototype key reads the scorer standard, not "undefined".
  const live = { reborn: { player: { seasonLog: [{ min: 28, gs: 20, pts: 20, reb: 5, ast: 5, stl: 2, blk: 1, tov: 1, pf: 1, fgm: 8, fga: 10 }], coachTrust: 55, review: { status: "active", type: "__proto__", startLog: 0, trust0: 50 } } }, lang: "en" };
  const html = reviewHtml(live);
  assert.ok(html.includes("Scorer standard") && !html.includes("undefined"), html);
});

test("retireCard: corrupt deps/DOM/root make an inert card, never a throw or a fake retirement", async () => {
  delete globalThis.document;
  for (const bad of [null, Symbol("x"), "x", [], getter({}, "lang")]) {
    const card = createRetireCard(bad);
    card.render(null); card.wire();
  }
  const els = fakeDom();
  const statuses = [];
  const card = createRetireCard({ lang: boom, setStatus: (s) => statuses.push(s), commit: boom, currentRootState: boom, renderScreen: boom });
  card.render(getter({}, "story")); // corrupt root: hidden, no throw
  assert.equal(els["#tt-retire"].hidden, true);
  card.wire();
  await els["#btn-retire"].handler(); // preview fails: error status, no commit, no rejection
  assert.equal(statuses.length, 1);
  // Missing elements / missing addEventListener are no-ops.
  globalThis.document = { querySelector: () => null };
  card.render(poachReadyRoot()); card.wire();
  globalThis.document = { querySelector: () => ({}) };
  card.render(null); card.wire();
  delete globalThis.document;
});
