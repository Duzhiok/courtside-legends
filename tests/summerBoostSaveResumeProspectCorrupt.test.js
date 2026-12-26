// B448: corrupt-input guards for summerBoost + saveResume + prospectSampler.
// Valid input must stay byte-identical; corrupt input falls back to the
// existing default/empty/refusal shapes and never fabricates a boost, a
// resumed save state, or a prospect value.
import test from "node:test";
import assert from "node:assert/strict";
import { buySummerBoost, summerBoostBlocker, summerBoostOffer, summerBoostPrice } from "../js/reborn/summerBoost.js";
import { isFinishedSimSave, legendChipsHtml, legendPosHtml, resumeRoute, resumeSettings } from "../js/ui/saveResume.js";
import { eraBasis, eraT, gauss, sampleVector, softTop, spreadAt } from "../js/engine/prospectSampler.js";
import { PROSPECT_MODEL } from "../js/data/prospectModel.js";
import { FRANCHISES } from "../js/data/franchises.js";

const rich = () => ({ player: { fragments: { balance: 99 } } });
const boom = (obj, key) => Object.defineProperty(obj, key, { get() { throw new Error("boom"); } });

test("anchor: valid boost, resume and sampler behaviour is unchanged", () => {
  assert.deepEqual([19, 23, 24, 27, 28, 35].map(summerBoostPrice), [16, 16, 8, 8, 3, 3]);
  assert.equal(summerBoostPrice(NaN), 8);
  assert.equal(summerBoostBlocker(rich(), { applies: true, age: 20 }), null);
  assert.equal(summerBoostBlocker(rich(), { applies: false, age: 20 }), "no-summer-growth");
  assert.equal(summerBoostBlocker(rich(), { applies: true, age: 24, gain: { points: 0, steps: 0 } }), "no-gain");
  assert.deepEqual(summerBoostOffer(rich(), { applies: true, age: 20 }), { price: 16, bought: false, blocker: null, gain: null });
  const bought = buySummerBoost(rich(), { applies: true, age: 20 });
  assert.equal(bought.player.fragments.balance, 83);
  assert.equal(bought.player.fragments.summerBoost, true);

  assert.deepEqual(resumeSettings({ mode: "quick", managed: true }), {
    mode: "quick", lastMode: "quick", speed: 1, autoOffense: true, autoDefense: true, autoRotation: true,
  });
  assert.equal(resumeSettings({ mode: "quick", autoOffense: 1 }).autoOffense, true, "pinned 1 coercion");
  assert.equal(resumeSettings({ mode: "quick", autoRotation: 0 }).autoRotation, false, "pinned 0 coercion");
  assert.equal(resumeSettings({ mode: "quick", speed: 3 }).speed, 3);
  assert.equal(isFinishedSimSave({ quarter: 4, clock: 0, score: { home: 99, away: 90 } }), true);
  assert.equal(isFinishedSimSave({ quarter: 4, clock: 0, score: { home: 99, away: 99 } }), false);
  assert.equal(resumeRoute({ sim: { quarter: 2 } }, {}), "game");
  assert.equal(resumeRoute({ screen: "draft" }, { draft: {} }), "draft");
  assert.ok(legendChipsHtml(FRANCHISES.slice(0, 8), "en").includes("Lakers"));
  assert.ok(legendPosHtml("SF").includes('value="SF" checked'));

  assert.equal(softTop(70, 83, 93), 70);
  assert.equal(spreadAt(null, [0, 0, 0, 0]), 1);
  assert.deepEqual(eraBasis(PROSPECT_MODEL, 2040), eraBasis(PROSPECT_MODEL, PROSPECT_MODEL.eraLast));
  const v = sampleVector(PROSPECT_MODEL, "PG", 2020, () => 0.5);
  assert.equal(v.length, PROSPECT_MODEL.vars.length);
  assert.ok(v.every(Number.isFinite));
  assert.throws(() => sampleVector(PROSPECT_MODEL, "G", 2020, () => 0.5), RangeError);
});

test("summerBoost: corrupt opts/applies/gain/age never fabricate a purchasable boost", () => {
  assert.equal(summerBoostPrice(-5), 8, "negative age prices like an unknown age, not the youngest");
  assert.equal(summerBoostPrice("20"), 8);
  assert.equal(summerBoostPrice(Symbol()), 8);
  for (const opts of [null, undefined, "x", 42]) {
    assert.equal(summerBoostBlocker(rich(), opts), "no-summer-growth", `opts ${String(opts)}`);
  }
  assert.equal(summerBoostBlocker(rich(), { applies: "false", age: 20 }), "no-summer-growth", '"false" is not applies');
  assert.equal(summerBoostBlocker(rich(), { applies: 1, age: 20 }), "no-summer-growth");
  assert.equal(summerBoostBlocker(rich(), boom({ age: 20 }, "applies")), "no-summer-growth");
  // Corrupt gain is ignored (like no gain given), never read as a real preview.
  assert.equal(summerBoostBlocker(rich(), { applies: true, age: 20, gain: { points: "0", steps: "0" } }), null);
  assert.equal(summerBoostOffer(rich(), { applies: true, age: 20, gain: "x" }).gain, null);
  assert.equal(summerBoostOffer(rich(), { applies: true, age: 20, gain: { points: NaN, steps: 1 } }).gain, null);
  assert.deepEqual(summerBoostOffer(rich(), { applies: true, age: 20, gain: { points: 2, steps: 1 } }).gain, { points: 2, steps: 1 });
  assert.equal(summerBoostOffer(rich(), null).blocker, "no-summer-growth");
});

test("summerBoost: an uncloneable save refuses with the unavailable shape, not a clone crash", () => {
  const save = { player: { fragments: { balance: 99 }, hook: () => 1 } };
  assert.throws(() => buySummerBoost(save, { applies: true, age: 20 }), /summer boost unavailable: unknown/);
  assert.throws(() => buySummerBoost(rich(), null), /summer boost unavailable: no-summer-growth/);
  assert.throws(() => buySummerBoost(rich(), { applies: "false", age: 20 }), /no-summer-growth/);
});

test("saveResume: corrupt settings fall back instead of fabricating switches/speed/mode", () => {
  const dflt = { mode: undefined, lastMode: undefined, speed: 1, autoOffense: false, autoDefense: false, autoRotation: false };
  assert.deepEqual(resumeSettings(null), dflt);
  assert.deepEqual(resumeSettings("x"), dflt);
  const s = resumeSettings({ managed: "false", autoOffense: "false", autoDefense: "true", speed: "fast", mode: 42, lastMode: ["draft"] });
  assert.deepEqual(s, dflt, 'string "false"/"true" set no switch, corrupt speed/mode fall back');
  assert.equal(resumeSettings({ mode: "quick", speed: Infinity }).speed, 1);
  assert.equal(resumeSettings({ mode: "quick", speed: -2 }).speed, 1);
  assert.equal(resumeSettings({ mode: "quick", managed: true, autoOffense: "junk" }).autoOffense, true, "corrupt switch reads as unset: legacy applies");
  assert.deepEqual(resumeSettings(boom({ mode: "quick" }, "managed")).autoOffense, false);
});

test("saveResume: a finished sim needs real quarter/clock/scores, route needs real records", () => {
  assert.equal(isFinishedSimSave({ quarter: 4, clock: 0, score: {} }), false, "no scores is not a final");
  assert.equal(isFinishedSimSave({ quarter: "4", clock: "0", score: { home: "10", away: 9 } }), false);
  assert.equal(isFinishedSimSave({ quarter: Symbol(), clock: 0, score: { home: 1, away: 0 } }), false);
  assert.equal(isFinishedSimSave({ quarter: 4, clock: 0, score: { home: Infinity, away: 0 } }), false);
  assert.equal(isFinishedSimSave(boom({ clock: 0, score: { home: 1, away: 0 } }, "quarter")), false);
  assert.equal(resumeRoute(null, null), "incomplete");
  assert.equal(resumeRoute({ screen: "draft" }, null), "incomplete");
  assert.equal(resumeRoute({ sim: "false" }, {}), "incomplete", 'a string sim is no game in flight');
  assert.equal(resumeRoute({ sim: ["game"] }, {}), "incomplete");
  assert.equal(resumeRoute(boom({}, "sim"), {}), "incomplete");
  assert.equal(resumeRoute({ screen: "draft" }, boom({}, "draft")), "incomplete");
});

test("saveResume: legend chips escape ids/names and drop corrupt rows", () => {
  const html = legendChipsHtml([{ id: 'x"><script>alert(1)</script>', name: "<b>N</b>" }], "zh");
  assert.ok(!html.includes("<script>") && !html.includes("<b>N</b>"), html);
  assert.equal(legendChipsHtml("LAL", "zh"), "");
  assert.equal(legendChipsHtml(null, "zh"), "");
  assert.equal(legendChipsHtml([null, 42, { name: "NoId" }, { id: 7, name: "Num" }], "zh"), "");
  assert.ok(legendChipsHtml([{ id: "LAL" }], "zh").includes("LAL"), "missing name falls back to the id, not 'undefined'");
  const many = Array.from({ length: 500 }, (_, i) => ({ id: `T${i}`, name: `T${i}` }));
  assert.ok((legendChipsHtml(many, "zh").match(/franchise-chip/g) || []).length <= 64, "scan capped");
});

test("prospectSampler: corrupt season/model/coef/x fall back, never NaN or throw", () => {
  assert.equal(eraT(PROSPECT_MODEL, "2020"), 0);
  assert.equal(eraT(PROSPECT_MODEL, NaN), 0);
  assert.equal(eraT(null, 2020), 0);
  assert.deepEqual(eraBasis(null, 2020), [0, 0]);
  assert.deepEqual(eraBasis(PROSPECT_MODEL, "2020").slice(0, 2), [0, 0]);
  assert.ok(eraBasis({ ...PROSPECT_MODEL, eraKnees: "x" }, 2020).every(Number.isFinite));
  assert.ok(eraBasis({ ...PROSPECT_MODEL, eraKnees: [2024, NaN] }, 2020).every(Number.isFinite));
  assert.equal(spreadAt("abc", [0, 0]), 1);
  assert.equal(spreadAt([NaN, 1], [0]), 1);
  assert.equal(spreadAt([Infinity], []), 1);
  assert.ok(Number.isFinite(spreadAt([1, "x"], [Symbol()])));
  assert.equal(softTop(NaN, 80, 99), 0);
  assert.equal(softTop(Symbol(), 80, 99), 0);
  assert.equal(softTop("90", 80, 99), 0);
  assert.equal(gauss(() => 1.5), gauss(() => 0.5));
  assert.equal(gauss(() => NaN), gauss(() => 0.5));
  assert.equal(gauss(() => "0.5"), gauss(() => 0.5));
  assert.equal(gauss(null), gauss(() => 0.5));
  assert.equal(gauss(() => { throw new Error("boom"); }), gauss(() => 0.5));
});

test("prospectSampler: corrupt pos/shift/tail/opts never fabricate a prospect vector", () => {
  for (const pos of ["__proto__", "constructor", "toString", ["PG"], 42, null]) {
    assert.throws(() => sampleVector(PROSPECT_MODEL, pos, 2020, () => 0.5), RangeError, `pos ${String(pos)}`);
  }
  const base = sampleVector(PROSPECT_MODEL, "PG", 2020, () => 0.5);
  assert.deepEqual(sampleVector(PROSPECT_MODEL, "PG", 2020, () => 0.5, null), base);
  assert.deepEqual(sampleVector(PROSPECT_MODEL, "PG", 2020, () => 0.5, { shift: "5" }), base);
  assert.deepEqual(sampleVector(PROSPECT_MODEL, "PG", 2020, () => 0.5, { shift: NaN }), base);
  assert.deepEqual(sampleVector(PROSPECT_MODEL, "PG", 2020, () => 0.5, { tail: { p: 1, k: NaN } }), base);
  assert.deepEqual(sampleVector(PROSPECT_MODEL, "PG", 2020, () => 0.5, { tail: { p: "1", k: 3 } }), base);
  assert.ok(sampleVector(PROSPECT_MODEL, "PG", "2020", () => 0.5).every(Number.isFinite));
  assert.ok(sampleVector(PROSPECT_MODEL, "PG", 2020, () => NaN).every(Number.isFinite));
  const shifted = sampleVector(PROSPECT_MODEL, "PG", 2020, () => 0.5, { shift: 5 });
  assert.ok(shifted[0] > base[0], "a real shift still shifts");
});
