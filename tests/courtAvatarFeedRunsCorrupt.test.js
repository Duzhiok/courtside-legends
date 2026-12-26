// B413: corrupt-input guards for myTeamCourtView + avatarActions + feedRuns. Valid shapes
// byte-identical; corrupt shapes fall back to empty court / no clip / no run, never fabricate
// a starter, bench count, OVR, clip, held pose or scoring run.
import test from "node:test";
import assert from "node:assert/strict";
import { courtHtml } from "../js/ui/myTeamCourtView.js";
import { AVATAR_ACTIONS, findActionClip, findClipBySuffix, findExitClip, holdsPose } from "../js/ui/avatarActions.js";
import { createRunTracker } from "../js/ui/feedRuns.js";

const boom = () => { throw new Error("boom"); };
const getter = (obj, key) => Object.defineProperty(obj, key, { get: boom });
const RATINGS = ["three", "mid", "paint", "scoring", "pass", "iq", "defense", "steal", "block", "rebound", "speed", "strength", "stamina", "clutch"];
const card = (id, pos = "PG", over = {}) => ({
  id, name: "Curry", nameEn: "Curry", pos, playPos: pos,
  ...Object.fromEntries(RATINGS.map((k) => [k, 90])), ...over,
});
const bare = (id, pos = "PG", over = {}) => ({ id, name: "Curry", nameEn: "Curry", pos, playPos: pos, ...over });
const ovrOf = (html) => html.match(/OVR ([^<]*)/)?.[1];
const emptySlots = (html) => (html.match(/mtc-court-empty/g) || []).length;

test("anchor: valid court, clips and run render as before", () => {
  const html = courtHtml({ starters: [card("a")], bench: [card("b", "C")] }, "en");
  assert.match(html, /data-card="a" data-pos="PG"/);
  assert.match(html, /Curry/);
  assert.equal(ovrOf(html), "92");
  assert.match(html, /1 on the bench/);
  assert.equal(emptySlots(html), 4);
  const empty = courtHtml({ starters: [], bench: [] }, "en");
  assert.equal(emptySlots(empty), 5);
  assert.match(empty, /No bench players/);
  assert.equal(findActionClip(["Stylized_Run", "Man_Run"], "run"), "Stylized_Run");
  assert.equal(findExitClip(["Stylized_Stand"], "sit"), "Stylized_Stand");
  const sit = AVATAR_ACTIONS.find((a) => a.id === "sit");
  assert.equal(holdsPose(sit, { name: "Prop_Stool" }), true);
  const t = createRunTracker();
  const seq = [[2, 0], [4, 0], [7, 0], [9, 0], [12, 0]].map(([h, a]) => t.observe({ type: "score", score: { home: h, away: a } }));
  assert.deepEqual(seq.map((r) => r.points), [2, 4, 7, 9, 12]);
  assert.deepEqual(seq.map((r) => r.milestone), [false, false, false, false, true]);
});

test("court: corrupt summary falls back to the empty court, never throws", () => {
  for (const s of [null, undefined, "x", 42, true, [], {}]) {
    const html = courtHtml(s, "en");
    assert.equal(emptySlots(html), 5, JSON.stringify(s));
    assert.match(html, /No bench players/);
  }
  assert.equal(emptySlots(courtHtml(getter({ bench: [] }, "starters"), "en")), 5);
  const benchBoom = courtHtml(getter({ starters: [card("a")] }, "bench"), "en");
  assert.match(benchBoom, /data-card="a"/, "valid starters still render");
  assert.match(benchBoom, /No bench players/);
  assert.match(courtHtml({ starters: "a", bench: [] }, "en"), /No bench players/);
});

test("court: bench note counts only real, unique, non-starter cards", () => {
  for (const bench of ["abc", { length: 5 }, [null, null], [42, "x", []], [bare(undefined)], [bare(42)]]) {
    assert.match(courtHtml({ starters: [], bench }, "en"), /No bench players/, JSON.stringify(bench));
  }
  const html = courtHtml({ starters: [card("a")], bench: [card("b", "C"), null, card("b", "C"), card("a")] }, "en");
  assert.match(html, /1 on the bench/, "dupes, corrupt entries and the starter himself are not bench players");
});

test("court: corrupt starter entries stand nowhere; duplicates stand once", () => {
  const html = courtHtml({
    starters: [null, "Curry", 42, ["x"], bare(undefined), card(42), card({ toString: () => "a" }), card("")],
    bench: [],
  }, "en");
  assert.equal(emptySlots(html), 5);
  assert.doesNotMatch(html, /mtc-court-card/);
  const mixed = courtHtml({ starters: [getter({ name: "X", pos: "PG" }, "id"), card("a")], bench: [] }, "en");
  assert.match(mixed, /data-card="a" data-pos="PG"/, "throwing entry skipped, valid sibling renders");
  const dup = courtHtml({ starters: [card("a", "PG"), card("a", "SG")], bench: [] }, "en");
  assert.equal((dup.match(/data-card="a"/g) || []).length, 2, "one card div + its swap button, not two starters");
  assert.equal(emptySlots(dup), 4);
});

test("court: coerced ratings/position/name fabricate no OVR, spot or label", () => {
  const stringy = card("a", "PG", Object.fromEntries(RATINGS.map((k) => [k, "99"])));
  assert.equal(ovrOf(courtHtml({ starters: [stringy], bench: [] }, "en")), ovrOf(courtHtml({ starters: [bare("a")], bench: [] }, "en")));
  for (const bad of [true, Infinity, NaN, { toString: () => "99" }]) {
    const c = card("a", "PG", Object.fromEntries(RATINGS.map((k) => [k, bad])));
    assert.equal(ovrOf(courtHtml({ starters: [c], bench: [] }, "en")), ovrOf(courtHtml({ starters: [bare("a")], bench: [] }, "en")), String(bad));
  }
  const anchor = card("a", "PG", { ovr2k: "99", ratingSource: "anchor" });
  assert.notEqual(ovrOf(courtHtml({ starters: [anchor], bench: [] }, "en")), "99");
  const fakePos = bare("a", "PG", { pos: { toString: () => "C" }, playPos: { toString: () => "C" } });
  assert.match(courtHtml({ starters: [fakePos], bench: [] }, "en"), /data-card="a" data-pos="SF"/, "corrupt position falls to the default spot, not the coerced C");
  const fakeName = card("a", "PG", { name: 42, nameEn: { toString: () => "Ghost" }, team: { toString: () => "GSW" } });
  const html = courtHtml({ starters: [fakeName], bench: [] }, "en");
  assert.doesNotMatch(html, /Ghost|GSW|alt="42"/);
  const frozen = courtHtml(Object.freeze({ starters: Object.freeze([Object.freeze(card("a"))]), bench: Object.freeze([]) }), "en");
  assert.match(frozen, /Curry/, "frozen valid input renders");
});

test("avatar: corrupt clip/suffix shapes resolve to no clip, never throw", () => {
  assert.equal(findClipBySuffix("Man_Run", ["Man_Run"]), null);
  assert.equal(findClipBySuffix({ find: () => "x" }, ["Man_Run"]), null);
  assert.equal(findClipBySuffix(["Man_Run"], "Man_Run"), null);
  assert.equal(findClipBySuffix(["Man_Run"], { 0: "Man_Run", length: 1 }), null);
  for (const suffix of ["", null, 42, true, { toString: () => "Man_Run" }, Symbol("x")]) {
    assert.equal(findClipBySuffix(["Man_Run", "Man_42", "Man_null"], [suffix]), null, String(suffix));
  }
  assert.equal(findClipBySuffix(["Man_Run"], [null, "", "Man_Run"]), "Man_Run", "corrupt suffixes skipped, valid one still wins");
  assert.equal(findActionClip(["Stylized_Run"], ["run"]), null);
  assert.equal(findActionClip(null, "run"), null);
  assert.equal(findExitClip(undefined, "sit"), null);
});

test("avatar: corrupt clip entries are skipped, never coerced into a match", () => {
  const corrupt = [42, true, Symbol("Man_Run"), { name: 42 }, { name: { toString: () => "Man_Run" } },
    getter({}, "name"), { toString: boom }, null, undefined, ["Man_Run"]];
  assert.equal(findClipBySuffix(corrupt, ["Man_Run"]), null);
  assert.equal(findClipBySuffix([...corrupt, "HumanArmature|Man_Run"], ["Man_Run"]), "HumanArmature|Man_Run");
  const clipObj = { name: "HumanArmature|Man_Run" };
  assert.equal(findClipBySuffix([clipObj], ["Man_Run"]), clipObj, "real clip objects pass through untouched");
});

test("avatar: only a real catalogue hold action with a real seat holds", () => {
  const sit = AVATAR_ACTIONS.find((a) => a.id === "sit");
  assert.equal(holdsPose({ mode: "hold" }, { name: "Prop_Stool" }), false, "a fake def is not the sit action");
  assert.equal(holdsPose({ id: "sit", mode: "hold" }, { name: "Prop_Stool" }), false);
  for (const seat of ["false", "yes", true, 42, []]) assert.equal(holdsPose(sit, seat), false, String(seat));
  assert.equal(holdsPose(getter({}, "mode"), { name: "Prop_Stool" }), false);
  assert.equal(holdsPose(null, { name: "Prop_Stool" }), false);
  assert.equal(holdsPose(sit, { name: "Prop_Stool" }), true);
  for (const a of AVATAR_ACTIONS) {
    assert.ok(Object.isFrozen(a), `${a.id} def frozen`);
    assert.ok(Object.isFrozen(a.clips), `${a.id} clips frozen`);
  }
});

const ev = (home, away) => ({ type: "score", score: { home, away } });

test("feedRuns: coerced scores fabricate no run and never poison the tracker", () => {
  for (const bad of [ev("4", "0"), ev(true, false), ev(NaN, 0), ev(Infinity, 0), ev(4.5, 0), ev(-4, 0),
    ev({ toString: () => "4" }, { toString: () => "0" }), ev(null, 0), ev(undefined, 0)]) {
    const t = createRunTracker();
    assert.equal(t.observe(ev(2, 0)).points, 2);
    assert.equal(t.observe(bad), null, JSON.stringify(bad.score));
    assert.equal(t.observe(ev(4, 0)).points, 4, "run continues from the last real score");
  }
  const t = createRunTracker();
  assert.equal(t.observe(ev(-2, 0)), null, "a negative first score is not an away run");
  assert.equal(t.observe(ev(2, 0)).points, 2);
});

test("feedRuns: corrupt event/score shapes are ignored, state intact", () => {
  const t = createRunTracker();
  assert.equal(t.observe(ev(2, 0)).points, 2);
  const arrayEv = Object.assign([], { type: "score", score: { home: 4, away: 0 } });
  for (const bad of [null, undefined, "score", 42, arrayEv,
    { type: "score", score: [4, 0] }, { type: "score", score: "4-0" }, { type: "score", score: null },
    { type: { toString: () => "score" }, score: { home: 4, away: 0 } },
    getter({ type: "score" }, "score"),
    { type: "score", score: getter({ away: 0 }, "home") }]) {
    assert.equal(t.observe(bad), null);
  }
  assert.equal(t.observe(ev(4, 0)).points, 4);
  const frozen = createRunTracker();
  assert.equal(frozen.observe(Object.freeze({ type: "score", score: Object.freeze({ home: 3, away: 0 }) })).points, 3);
});
