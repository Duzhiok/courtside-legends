// B430: corrupt-input guards for feedbackDraft + feedLegend + setupCardOrders.
// Valid input stays byte-identical; corrupt input falls back to the existing
// default/empty shape and never fabricates a draft, legend, or order.
import test from "node:test";
import assert from "node:assert/strict";
import {
  FEEDBACK_MODULES, clearDraft, emptyDraft, isBlankDraft, normalizeDraft, readDraft, writeDraft,
} from "../js/data/feedbackDraft.js";
import { legendCardHtml, sideLabel } from "../js/ui/feedLegend.js";
import { orderSelectHtml, setupCardOrdersHtml } from "../js/ui/setupCardOrders.js";
import { createMemoryStorage } from "./helpers/memoryStorage.js";

const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const legend = (over = {}) => legendCardHtml({
  kind: "buzzer", ev: { meta: { shot: { pts: 3 } } }, side: "home", chipHtml: "<i>chip</i>",
  metaHtml: "<i>meta</i>", scoreHtml: "<i>score</i>", actorName: "Ada", avatarHtml: "<i>av</i>",
  escFn: esc, lang: "en", ...over,
});

test("anchor: valid draft / legend / orders render exactly as before", () => {
  assert.deepEqual(normalizeDraft({ category: "bug", module: "career", stars: 4, note: "x" }),
    { category: "bug", module: "career", stars: 4, note: "x" });
  assert.equal(normalizeDraft({ stars: "3" }).stars, 3, "stored numeric-string rating contract kept");
  assert.equal(isBlankDraft({ note: "  ", stars: 0 }), true);
  assert.equal(isBlankDraft({ note: "", stars: 2 }), false);
  const s = createMemoryStorage();
  assert.equal(writeDraft("acc1", { category: "rating", stars: 5, note: "love" }, s), true);
  assert.equal(readDraft("acc1", s).note, "love");
  assert.equal(sideLabel("home", "en"), "HOME");
  assert.equal(sideLabel("away", "zh"), "客队");
  const card = legend();
  assert.match(card, /HIGHLIGHT · HOME/);
  assert.match(card, /Ada hits the key three to take the lead!/);
  assert.match(legend({ kind: "run", run: { points: 12 } }), /HOME has scored 12 straight/);
  assert.match(legend({ kind: "block", ev: { meta: { block: { blockedName: "Bo" } } } }), /Ada rejects Bo!/);
  const sel = orderSelectHtml([{ id: "a", name: "甲", hint: "提示" }], "a", "cls", "标题", "usage");
  assert.equal(sel, '<select class="cls" title="标题" data-ord-key="usage"><option value="a" selected title="提示">甲</option></select>');
  assert.match(setupCardOrdersHtml({ orders: { usage: "balanced" }, ordersManual: true }), /value="balanced" selected/);
});

test("feedbackDraft: coerced stars and throwing getters never fabricate a rating or throw", () => {
  for (const stars of [true, [5], 5n, { valueOf: () => 4 }, Symbol("s"), Infinity]) {
    assert.equal(normalizeDraft({ stars }).stars, 0, String(typeof stars));
  }
  const d = normalizeDraft({ category: "bug", get note() { throw new Error("x"); }, stars: 3 });
  assert.deepEqual(d, { category: "bug", module: "game", stars: 3, note: "" }, "one bad field drops only itself");
  assert.deepEqual(normalizeDraft([{ category: "bug" }]), emptyDraft(), "array is not a draft record");
  assert.throws(() => FEEDBACK_MODULES.push("admin"), "module catalog is frozen");
  assert.equal(normalizeDraft({ module: "admin" }).module, "game");
});

test("feedbackDraft: isBlankDraft tolerates corrupt drafts without inventing content", () => {
  for (const bad of [null, undefined, "x", 42, { note: 42, stars: 0 }, { note: "", stars: "false" }, { get note() { throw new Error("x"); } }]) {
    assert.equal(isBlankDraft(bad), true);
  }
  assert.equal(isBlankDraft({ note: "hi", stars: "false" }), false, "real note still counts");
});

test("feedbackDraft: corrupt owner/storage never writes into another slot or fabricates a draft", () => {
  const s = createMemoryStorage();
  writeDraft("victim", { note: "mine" }, s);
  assert.equal(writeDraft({ toString: () => "victim" }, { note: "evil" }, s), false);
  assert.equal(readDraft("victim", s).note, "mine", "victim slot untouched");
  assert.deepEqual(readDraft({ toString: () => "victim" }, s), emptyDraft());
  clearDraft({ toString: () => "victim" }, s);
  assert.equal(readDraft("victim", s).note, "mine", "corrupt clear is a no-op");
  assert.deepEqual(readDraft(Symbol("o"), s), emptyDraft());
  assert.deepEqual(readDraft("a", { getItem: () => ({ toString: () => '{"note":"fab","stars":5}' }) }), emptyDraft(),
    "non-string stored value is not coerced into a draft");
  assert.equal(writeDraft("a", { note: "x" }, { setItem: "nope", removeItem: () => {} }), false);
  assert.equal(writeDraft("a", { note: "x" }, "storage"), false);
});

test("feedLegend: sideLabel only accepts real home/away strings", () => {
  for (const side of [{ toString: () => "home" }, ["home"], "constructor", "__proto__", "toString", null, Symbol("s")]) {
    assert.equal(sideLabel(side, "en"), "");
  }
});

test("feedLegend: corrupt card input falls back empty/generic, never fabricates a highlight", () => {
  for (const bad of [null, undefined, "x", 42, []]) assert.equal(legendCardHtml(bad), "");
  assert.equal(legend({ escFn: "x" }), "", "no escaper, no unescaped card");
  assert.equal(legend({ kind: "dunk" }), "", "unknown kind is not a buzzer-beater");
  assert.equal(legend({ kind: { toString: () => "buzzer" } }), "");
  const run = legend({ kind: "run", run: { points: "99999" } });
  assert.doesNotMatch(run, /99999/, "string points do not fabricate a run");
  assert.match(run, /scored 0 straight/, "missing/corrupt points keep the existing 0 shape");
  assert.doesNotMatch(legend({ actorName: { toString: () => "Fake" } }), /Fake/);
  assert.match(legend({ actorName: 42 }), /The key shot takes the lead!/);
  const block = legend({ kind: "block", ev: { meta: { block: { blockedName: ["Vic"] } } } });
  assert.doesNotMatch(block, /Vic/);
  assert.match(block, /A huge block in crunch time!/);
  const getter = legend({ kind: "block", ev: { get meta() { throw new Error("x"); } } });
  assert.match(getter, /A huge block in crunch time!/, "throwing meta drops only the names");
});

test("feedLegend: non-string pre-built HTML fragments are dropped, not coerced", () => {
  const card = legend({ chipHtml: Symbol("c"), metaHtml: 42, scoreHtml: ["<b>x</b>"], avatarHtml: { toString: () => "<b>av</b>" } });
  assert.doesNotMatch(card, /42|<b>x<\/b>|<b>av<\/b>|feed-legend-avatar/);
  assert.match(card, /Ada hits the key three/, "the real card still renders");
});

test("setupCardOrders: corrupt list/items/attrs cannot inject or throw", () => {
  assert.equal(orderSelectHtml("abc", "a", "cls", "t"), '<select class="cls" title="t"></select>');
  assert.equal(orderSelectHtml(null, "a", "cls", "t", "usage"),
    '<select class="cls" title="t" data-ord-key="usage"></select>');
  const html = orderSelectHtml(
    [null, "x", { id: 42, name: "n", hint: "h" }, { id: "a", name: 42, hint: "h" },
     { id: "b", name: "乙", hint: "提示" }, { id: "b", name: "dup", hint: "h" },
     { get id() { throw new Error("x"); }, name: "n", hint: "h" }],
    "b", 'c" ony="2', { toString: () => "T" }, 'k" onz="3');
  assert.doesNotMatch(html, /" ony="|" onz="|title="T"|dup/);
  assert.match(html, /<option value="b" selected title="提示">乙<\/option>/);
  assert.equal((html.match(/<option/g) || []).length, 1, "only the one real entry renders, once");
  const hostileId = orderSelectHtml([{ id: 'a" onx="1', name: "n", hint: "h" }], "a", "cls", "t");
  assert.doesNotMatch(hostileId, /onx="/, "option value is escaped");
});

test("setupCardOrders: corrupt player/orders/manual flag keep the blank-card shape", () => {
  const blank = setupCardOrdersHtml({});
  for (const bad of [null, undefined, "x", 42]) assert.equal(setupCardOrdersHtml(bad), blank);
  const fakeManual = setupCardOrdersHtml({ orders: {}, ordersManual: "false" });
  assert.match(fakeManual, /推荐/, '"false" does not fabricate a manual choice');
  const getter = setupCardOrdersHtml({ get orders() { throw new Error("x"); }, ordersManual: true });
  assert.match(getter, /setup-orders-block/, "throwing orders getter still renders the default card");
  assert.doesNotMatch(getter, /推荐/);
  const coerced = setupCardOrdersHtml({ orders: { usage: ["balanced"], aggression: { toString: () => "lock_d" } }, ordersManual: true });
  assert.doesNotMatch(coerced, /value="balanced" selected|value="lock_d" selected/,
    "coerced order values do not select an option");
});
