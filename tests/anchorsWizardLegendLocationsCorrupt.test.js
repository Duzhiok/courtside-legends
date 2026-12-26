// B440: corrupt-input review of js/ui/avatar2d/avatar2dAnchors.js +
// js/ui/timeTravel/wizard.js + js/data/hometown/legendLocations.js. Valid
// input stays byte-identical; corrupt input falls back to each module's
// existing empty/default shape and never fabricates anchors, years, deltas,
// origin chips, or catalog records.
import test from "node:test";
import assert from "node:assert/strict";
import { ANCHORS, anchorsFor } from "../js/ui/avatar2d/avatar2dAnchors.js";
import {
  decadeChipsHtml, decadeOf, eraNote, originChipsHtml, originDeltasHtml, philosophyCardsHtml,
} from "../js/ui/timeTravel/wizard.js";
import { LEGEND_LOCATIONS } from "../js/data/hometown/legendLocations.js";

const throwing = (key, rest = {}) => Object.defineProperty({ ...rest }, key, { enumerable: true, get() { throw new Error("boom"); } });

test("anchor: valid anchors, wizard html, and legend locations behave exactly as before", () => {
  assert.equal(anchorsFor("female"), ANCHORS.female);
  assert.equal(anchorsFor("male"), ANCHORS.male);
  assert.equal(anchorsFor("robot"), ANCHORS.male);
  assert.equal(decadeOf(1995), 1990);
  assert.equal(eraNote(1995, "en"), "The Jordan era: defence and physicality");
  assert.equal(eraNote(1940, "en"), "");
  assert.equal(decadeChipsHtml([1950, 1955, 1962], 1955, "en"),
    '<button type="button" class="tt-chip is-on" data-decade-year="1950" aria-pressed="true">1950s</button>'
    + '<button type="button" class="tt-chip" data-decade-year="1962" aria-pressed="false">1960s</button>');
  assert.match(philosophyCardsHtml("analytics", "en"), /tt-pick is-on" role="radio" aria-checked="true" data-philosophy="analytics"/);
  assert.equal(originDeltasHtml({ reputationDelta: 2, pressureDelta: 1 }, "en"),
    '<span class="tt-effects"><span class="tt-eff tt-eff-good"><span class="tt-eff-name">Reputation</span><span class="tt-eff-num">+2</span></span>'
    + '<span class="tt-eff tt-eff-bad"><span class="tt-eff-name">Pressure</span><span class="tt-eff-num">+1</span></span></span>');
  assert.equal(originDeltasHtml({}, "en"), '<span class="tt-faint">No bonuses or penalties</span>');
  assert.equal(originChipsHtml([{ id: "a", label: "甲", labelEn: "A" }], "a", "en"),
    '<button type="button" class="tt-chip tt-chip-origin is-on" role="radio" aria-checked="true" data-origin="a">A</button>');
  assert.ok(LEGEND_LOCATIONS.length > 40);
  assert.equal(LEGEND_LOCATIONS[0].bref, "mingya01");
});

test("avatar2dAnchors: prototype keys and coerced presentations fall back to male, never throw", () => {
  for (const bad of ["constructor", "__proto__", "toString", "hasOwnProperty", "valueOf",
    ["female"], { toString: () => "female" }, 42, true, null, undefined, Symbol("f")]) {
    assert.equal(anchorsFor(bad), ANCHORS.male, String(typeof bad));
  }
  assert.equal(anchorsFor({ toString() { throw new Error("boom"); } }), ANCHORS.male);
});

test("avatar2dAnchors: anchor tables are deep-frozen against catalog corruption", () => {
  for (const set of [ANCHORS.male, ANCHORS.female]) {
    assert.ok(Object.isFrozen(set.regions.shoulders));
    assert.ok(Object.isFrozen(set.armAnchors[0]));
    assert.ok(Object.isFrozen(set.legAnchors[0]));
  }
  assert.throws(() => { ANCHORS.male.regions.shoulders[0] = 0; }, TypeError);
  assert.throws(() => { ANCHORS.female.armAnchors[0][0] = 0; }, TypeError);
});

test("wizard: decadeOf/eraNote only accept finite real numbers", () => {
  for (const bad of ["1995", true, null, undefined, [1995], { valueOf: () => 1995 }, 1995n, NaN, Infinity]) {
    assert.ok(Number.isNaN(decadeOf(bad)), String(typeof bad));
    assert.equal(eraNote(bad, "en"), "");
  }
  assert.equal(eraNote(Symbol("y"), "en"), "");
  assert.equal(eraNote({ valueOf() { throw new Error("boom"); } }, "en"), "");
  assert.equal(decadeOf(1995.7), 1990);
});

test("wizard: decadeChipsHtml rejects non-arrays, coerced/injected years, and caps the scan", () => {
  for (const bad of [null, undefined, "1995", 1995, { 0: 1995, length: 1 }]) {
    assert.equal(decadeChipsHtml(bad, 1995, "en"), "");
  }
  const html = decadeChipsHtml(
    [1995, '"><svg onload=alert(1)>', "1962", true, null, NaN, Infinity, 1970.5, -1980, 10000, { valueOf: () => 1985 }],
    "1995", "en",
  );
  assert.equal(html,
    '<button type="button" class="tt-chip" data-decade-year="1995" aria-pressed="false">1990s</button>');
  assert.doesNotMatch(html, /svg|NaN|Infinity/);
  const many = Array.from({ length: 5000 }, (_, i) => 1000 + i);
  assert.ok((decadeChipsHtml(many, 1995, "en").match(/tt-chip/g) || []).length <= 100);
  assert.equal(decadeChipsHtml(new Proxy([], { get() { throw new Error("trap"); } }), 1995, "en"), "");
});

test("wizard: originDeltasHtml only prints finite real-number deltas, per-field isolated", () => {
  for (const bad of [null, undefined, 42, "x", []]) {
    assert.equal(originDeltasHtml(bad, "en"), '<span class="tt-faint">No bonuses or penalties</span>');
  }
  const html = originDeltasHtml({
    reputationDelta: "5", trustDelta: true, authorityDelta: Infinity, pressureDelta: -3,
  }, "en");
  assert.match(html, /Pressure<\/span><span class="tt-eff-num">−3<\/span>/);
  assert.doesNotMatch(html, /Reputation|Trust|Authority|Infinity/);
  assert.doesNotMatch(originDeltasHtml({ reputationDelta: Symbol("x"), trustDelta: 4n }, "en"), /tt-eff-num/);
  const mixed = originDeltasHtml(throwing("reputationDelta", { trustDelta: 2 }), "en");
  assert.match(mixed, /Trust<\/span><span class="tt-eff-num">\+2<\/span>/);
  assert.doesNotMatch(mixed, /Reputation/);
});

test("wizard: originChipsHtml rejects non-arrays and corrupt entries without fabricating chips", () => {
  for (const bad of [null, undefined, "a", 42, {}]) assert.equal(originChipsHtml(bad, "a", "en"), "");
  const html = originChipsHtml([
    null, 42, "x", { id: 42, label: "甲", labelEn: "A" },
    { id: { toString: () => "b" }, label: "乙", labelEn: "B" },
    { id: "", label: "丙", labelEn: "C" },
    throwing("id", { label: "丁", labelEn: "D" }),
    { id: "ok", label: "戊", labelEn: "E" },
    { id: "nolabel", label: 42, labelEn: { toString: () => "F" } },
  ], "ok", "en");
  assert.match(html, /data-origin="ok"[^>]*>E<\/button>/);
  assert.match(html, /data-origin="nolabel"[^>]*><\/button>/);
  assert.equal((html.match(/tt-chip-origin/g) || []).length, 2);
  const many = Array.from({ length: 500 }, (_, i) => ({ id: `o${i}`, label: "甲", labelEn: "A" }));
  assert.ok((originChipsHtml(many, "o0", "en").match(/tt-chip-origin/g) || []).length <= 100);
  // Corrupt philosophy selection simply selects nothing.
  assert.doesNotMatch(philosophyCardsHtml({ toString: () => "analytics" }, "en"), /is-on/);
  assert.doesNotMatch(philosophyCardsHtml(["analytics"], "en"), /is-on/);
});

test("legendLocations: catalog is deep-frozen against record corruption", () => {
  assert.ok(Object.isFrozen(LEGEND_LOCATIONS));
  for (const record of LEGEND_LOCATIONS) {
    assert.ok(Object.isFrozen(record));
    assert.ok(Object.isFrozen(record.source));
  }
  assert.throws(() => { LEGEND_LOCATIONS.push({ bref: "fake01" }); }, TypeError);
  assert.throws(() => { LEGEND_LOCATIONS[0].bref = "fake01"; }, TypeError);
  assert.throws(() => { LEGEND_LOCATIONS[0].source.ref = "fake"; }, TypeError);
});
