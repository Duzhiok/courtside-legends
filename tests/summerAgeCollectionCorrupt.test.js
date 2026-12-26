// B408: corrupt-input guards for summerBoostView / playerAge / collectionManageView.
// Corrupt input degrades to each module's existing empty/default rendering; valid
// input is byte-identical.
import assert from "node:assert/strict";
import test from "node:test";
import { summerOfferHtml } from "../js/ui/reborn/summerBoostView.js";
import { resolvedAge } from "../js/data/playerAge.js";
import { manageBarHtml, recycleButtonHtml } from "../js/ui/collectionManageView.js";

const boom = () => { throw new Error("boom"); };
const offer = (over = {}) => summerOfferHtml({ price: 8, bought: false, blocker: null, gain: null, ...over }, "en");
const bar = (over = {}) => manageBarHtml({
  account: { playerIds: ["a", "b"], fragments: 12 },
  codex: { people: 30, total: 100, superstars: 4 },
  junk: { count: 3, gold: 45, fragments: 15 },
  ...over,
});

test("anchor: valid offer, age, manage bar and recycle button are unchanged", () => {
  assert.match(offer({ gain: { points: 2 } }), /Preview: 2 more growth points\./);
  assert.match(offer(), /Buy \(−8\)/);
  assert.match(offer({ bought: true }), /data-summer-on/);
  assert.match(offer({ blocker: "short" }), /disabled title="Needs 8 fragments"/);
  assert.match(offer({ blocker: "no-gain" }), /budget is too small/);
  assert.equal(summerOfferHtml(null, "en"), "");
  assert.equal(resolvedAge({ age: 24 }), 24);
  assert.equal(resolvedAge({ age: "31" }), 31); // numeric-string age is pinned behaviour
  assert.equal(resolvedAge({}), 26);
  const html = bar();
  assert.match(html, /卡库 <strong>2\/60<\/strong>/);
  assert.match(html, /技能碎片 <strong>12<\/strong>/);
  assert.match(html, /图鉴 <strong>30<\/strong>\/100 人 · 超巨以上 4/);
  assert.match(html, /一键分解低价值卡（3 张 → ¤45 \+ 15 碎片）/);
  assert.match(bar({ junk: { count: 0, gold: 0, fragments: 0 } }), /没有明显的低价值卡可分解/);
  assert.match(recycleButtonHtml({ id: "card1", ratings: {} }, { isFavorite: false }), /data-recycle="card1">分解 → ¤\d+ \+ \d+ 碎片/);
  assert.equal(recycleButtonHtml({ id: "card1", ratings: {} }, { isFavorite: true }), "");
});

test("summerOfferHtml: non-record offer and corrupt price render no panel", () => {
  for (const bad of ["x", 42, true, [], Symbol("s")]) assert.equal(summerOfferHtml(bad, "en"), "", String(typeof bad));
  for (const price of [undefined, null, "8", NaN, Infinity, -8, 0, true, {}, Symbol("s")]) {
    assert.equal(offer({ price }), "", `price=${String(price)}`);
  }
  // A bought panel shows no price, so a corrupt price cannot block it.
  assert.match(offer({ bought: true, price: "8" }), /data-summer-on/);
});

test("summerOfferHtml: only a real true is bought; unknown/prototype blocker renders no panel", () => {
  for (const bought of ["false", 1, {}, []]) assert.doesNotMatch(offer({ bought }), /data-summer-on/, `bought=${String(bought)}`);
  for (const blocker of ["bogus", "constructor", "toString", "__proto__", 42, true, {}, Symbol("s")]) {
    assert.equal(offer({ blocker }), "", `blocker=${String(blocker)}`);
  }
});

test("summerOfferHtml: corrupt gain drops only the preview; throwing getters are isolated", () => {
  for (const gain of ["x", 42, { points: "2" }, { points: NaN }, { points: Infinity }, { points: -1 }, { get points() { boom(); } }]) {
    const html = offer({ gain });
    assert.match(html, /Buy \(−8\)/);
    assert.doesNotMatch(html, /Preview:/);
  }
  assert.equal(summerOfferHtml({ get bought() { boom(); }, price: 8, blocker: null }, "en").includes("Buy (−8)"), true);
  assert.equal(summerOfferHtml({ bought: false, get price() { boom(); }, blocker: null }, "en"), "");
  assert.equal(summerOfferHtml({ bought: false, price: 8, get blocker() { boom(); } }, "en"), "");
  assert.match(summerOfferHtml({ bought: false, price: 8, blocker: null, get gain() { boom(); } }, "en"), /Buy \(−8\)/);
});

test("resolvedAge: corrupt age falls back to the estimate instead of fabricating", () => {
  for (const age of [-5, 0, "0x1F", "1e2", "-5", "  ", true, [], {}, Symbol("s")]) {
    assert.equal(resolvedAge({ age }), 26, `age=${String(age)}`);
  }
  assert.equal(resolvedAge({ get age() { boom(); } }), 26);
  assert.equal(resolvedAge(null), 26);
  assert.equal(resolvedAge("x"), 26);
});

test("resolvedAge: a corrupt career-span estimate cannot poison the result", () => {
  assert.equal(resolvedAge({ bref: "constructor", season: 2020 }), 26); // BIRTH_YEAR prototype lookup -> NaN before
  assert.equal(resolvedAge({ get bref() { boom(); }, season: 2020 }), 26);
  assert.equal(resolvedAge({ bref: "x", get season() { boom(); } }), 26);
});

test("manageBarHtml: corrupt shapes degrade to zeroed counts, never throw or coerce", () => {
  for (const bad of [null, undefined, "x", 42]) {
    const html = manageBarHtml(bad);
    assert.match(html, /卡库 <strong>0\/60<\/strong>/);
    assert.match(html, /没有明显的低价值卡可分解/);
  }
  const html = bar({
    account: { playerIds: "abc", fragments: "12" },
    codex: { people: "30", total: NaN, superstars: Symbol("s") },
    junk: { count: "3", gold: "45", fragments: 15 },
  });
  assert.match(html, /卡库 <strong>0\/60<\/strong>/);
  assert.match(html, /技能碎片 <strong>0<\/strong>/);
  assert.match(html, /图鉴 <strong>0<\/strong>\/0 人 · 超巨以上 0/);
  assert.match(html, /没有明显的低价值卡可分解/);
  assert.match(bar({ account: null, codex: null, junk: null }), /卡库 <strong>0\/60<\/strong>/);
  assert.match(bar({ junk: { count: -1, gold: 45, fragments: 15 } }), /没有明显的低价值卡可分解/);
  assert.match(bar({ junk: { count: 3, gold: NaN, fragments: 15 } }), /没有明显的低价值卡可分解/);
});

test("manageBarHtml: throwing getters are isolated per field", () => {
  const html = manageBarHtml({
    account: { get playerIds() { boom(); }, fragments: 7 },
    codex: { people: 1, get total() { boom(); }, superstars: 0 },
    junk: { get count() { boom(); }, gold: 1, fragments: 1 },
  });
  assert.match(html, /卡库 <strong>0\/60<\/strong>/);
  assert.match(html, /技能碎片 <strong>7<\/strong>/);
  assert.match(html, /图鉴 <strong>1<\/strong>\/0 人/);
  assert.match(html, /没有明显的低价值卡可分解/);
});

test("recycleButtonHtml: corrupt card/options render nothing; id cannot break out of the attribute", () => {
  assert.equal(recycleButtonHtml(null, { isFavorite: false }), "");
  assert.equal(recycleButtonHtml("x", { isFavorite: false }), "");
  assert.equal(recycleButtonHtml({ ratings: {} }, { isFavorite: false }), ""); // no id
  assert.equal(recycleButtonHtml({ id: 42, ratings: {} }, { isFavorite: false }), "");
  assert.equal(recycleButtonHtml({ id: "", ratings: {} }, { isFavorite: false }), "");
  assert.equal(recycleButtonHtml({ id: "a", ratings: {}, mergeLevel: {} }, { isFavorite: false }), ""); // NaN value
  const injected = recycleButtonHtml({ id: 'x" onclick="evil()', ratings: {} }, { isFavorite: false });
  assert.doesNotMatch(injected, /onclick="evil/);
  assert.match(injected, /data-recycle="x&quot; onclick=&quot;evil\(\)"/);
});

test("recycleButtonHtml: only a real true favourite hides the button; corrupt options do not throw", () => {
  for (const opts of [null, undefined, "x", { isFavorite: "false" }, { isFavorite: 1 }, { get isFavorite() { boom(); } }]) {
    assert.match(recycleButtonHtml({ id: "card1", ratings: {} }, opts), /data-recycle="card1"/);
  }
});
