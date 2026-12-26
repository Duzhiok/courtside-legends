// B433: corrupt-input review of js/ui/myHome/isoGeometry.js + js/reborn/teammateHighlights.js +
// js/ui/setupCardView.js. Valid inputs stay byte-identical; corrupt inputs fall back to each module's
// existing empty/default shape and never fabricate geometry, a win, a stat, or an open drawer.
import test from "node:test";
import assert from "node:assert/strict";
import { proj, shade, poly, box, circleAt, cupAt, wallGroup, wallX, slotRect, footprintPoly } from "../js/ui/myHome/isoGeometry.js";
import { cleanTeammateHighlights, recordTeammateHighlights, teammateHighlightsOf } from "../js/reborn/teammateHighlights.js";
import { KEY_STATS, statTone, setupKeyStats, setupKeyStatsHtml, setupCardSummary, setupCardMoreHtml } from "../js/ui/setupCardView.js";

const ROW = { gameId: "g1", opp: "CHI", won: true, played: true, min: 30, type: "steady", facts: [{ k: "pts", v: 12 }], secondary: [] };
const CARD = { id: "a1", bref: "aaa01", name: "甲", nameEn: "A", pos: "PG" };
const ROSTER = [{ id: "a1", stats: { min: 30, pts: 18, reb: 5, ast: 5, stl: 1, blk: 0, tov: 2, fgm: 7, fga: 15 } }];
const PLAYER = { id: "x1", pos: "PG", stamina: 88, pass: 91, handle: 84, three: 77, speed: 60, roleExpectation: "sixth", targetMinutes: 27, orders: { usage: "organize", defFocus: "auto" } };

test("anchor: valid geometry, teammate recording and setup card are unchanged", () => {
  assert.deepEqual(proj(0, 0), [250, 184]);
  assert.deepEqual(proj(1, 2, 10), [210, 234]);
  assert.equal(shade("#6b4a2b", 0.8), "#563b22");
  assert.match(poly([[0, 0, 0], [1, 0, 0], [1, 1, 0]], "#1f4a35", 'stroke="#d6b25a"'), /^<polygon points="250,184 290,204 250,224" fill="#1f4a35" stroke="#d6b25a"\/>$/);
  assert.match(box(0, 0, 1, 1, 20, "#6b4a2b", { opacity: 0.95, stroke: "#d6b25a" }), /opacity="0\.95"/);
  assert.match(circleAt(0.5, 0.5, 10, 4, "#e2622b"), /^<circle cx="250" cy="194" r="4" fill="#e2622b" \/>$/);
  assert.match(cupAt(100, 50, 1.15), /translate\(100 50\) scale\(1\.15\)/);
  assert.match(wallGroup("left", "<i/>", "mh-collection"), /class="mh-collection"><i\/><\/g>$/);
  assert.equal(wallX("left", 1), 200);
  assert.equal(wallX("right", 1.2), 48);
  assert.deepEqual(slotRect({ side: "right", u: 1, w: 2 }), { x: 40, w: 80 });
  assert.match(footprintPoly(0, 0, 1, 1, "rgba(233,196,106,.28)", 'class="mh-selected"'), /fill="rgba\(233,196,106,\.28\)"/);
  const map = recordTeammateHighlights(undefined, { cards: [CARD], roster: ROSTER, gameId: "g9", opp: "CHI", won: true, heroId: "hero" });
  assert.equal(map.aaa01.rows.length, 1);
  assert.equal(map.aaa01.rows[0].won, true);
  assert.deepEqual(setupKeyStats(PLAYER, "PG").map((s) => s.value), [91, 84, 77, 60]);
  assert.equal(setupCardSummary(PLAYER, "zh"), "第六人 · 27 分钟 · 攻 偏组织 / 防 常规防守");
  assert.match(setupCardMoreHtml(PLAYER, "<i>B</i>", { open: true }), /data-more-for="x1" open>/);
});

test("isoGeometry: coerced/non-finite numbers and throwing shapes never fabricate geometry", () => {
  for (const bad of ["1", true, [1], null, NaN, Infinity, Symbol("x"), 1n, { valueOf: () => 1 }]) {
    const [sx, sy] = proj(bad, 0);
    assert.ok(Number.isNaN(sx) && Number.isNaN(sy), `proj(${String(bad)})`);
  }
  assert.equal(poly([["0", 0, 0], [1, 0, 0]], "#fff000"), "");
  assert.equal(poly("nope", "#fff000"), "");
  assert.equal(poly([[0, 0, 0]], "#fff000", Symbol("x")).includes("Symbol"), false);
  assert.equal(circleAt(0, 0, 0, "4", "#e2622b"), "");
  assert.equal(circleAt(0, 0, 0, Infinity, "#e2622b"), "");
  assert.equal(cupAt("100", 50, 1), "");
  assert.equal(cupAt(100, 50, "1"), "");
  assert.ok(Number.isNaN(wallX("up", 1)), "unknown side is not the right wall");
  assert.ok(Number.isNaN(wallX("left", "1")));
  assert.deepEqual(slotRect(null), { x: 0, w: 0 });
  assert.deepEqual(slotRect({ side: "left", u: "1", w: 2 }), { x: 0, w: 0 });
  assert.equal(wallGroup("up", "<i/>"), "", "unknown side does not fabricate the right wall");
  assert.equal(wallGroup("left", Symbol("x")), "");
});

test("isoGeometry: fill/stroke/opacity/class injection and bad colours are refused", () => {
  for (const bad of [null, 42, "#zzzzzz", "#abc", 'red"/><script>alert(1)</script>', { toString: () => "#112233" }, Symbol("x")]) {
    assert.equal(shade(bad, 0.8), "none", `shade(${String(bad)})`);
  }
  assert.equal(shade("#112233", "0.5"), "none");
  assert.equal(shade("#112233", Infinity), "none");
  assert.equal(shade("#112233", NaN), "none");
  assert.equal(poly([[0, 0, 0], [1, 0, 0]], 'red"/><script>'), "");
  assert.equal(footprintPoly(0, 0, 1, 1, 'x" onload="alert(1)'), "");
  assert.equal(box(0, 0, 1, 1, 20, 'red"/><script>'), "");
  const nullOpts = box(0, 0, 1, 1, 20, "#6b4a2b", null);
  assert.match(nullOpts, /<polygon/, "null opts fall back to defaults instead of throwing");
  const injected = box(0, 0, 1, 1, 20, "#6b4a2b", { opacity: '0.5" onload="alert(1)', stroke: 'x" onload="alert(1)', z0: "5" });
  assert.doesNotMatch(injected, /onload/);
  assert.doesNotMatch(injected, /opacity=/, "corrupt opacity is omitted, not interpolated");
  assert.match(injected, /stroke="#1b1b1b"/, "corrupt stroke falls back to the default");
  assert.doesNotMatch(wallGroup("left", "<i/>", 'x" onload="alert(1)'), /onload/);
  assert.equal(circleAt(0, 0, 0, 4, 'red"/><script>'), "");
});

test("teammateHighlights clean: __proto__ kept as data, throwing getters isolated, scan capped", () => {
  const dirty = JSON.parse('{"__proto__":{"name":"P","rows":[' + JSON.stringify(ROW) + ']},"aaa01":{"name":"甲","rows":[' + JSON.stringify(ROW) + "]}}");
  const cleaned = cleanTeammateHighlights(dirty);
  assert.equal(Object.getPrototypeOf(cleaned), Object.prototype, "no prototype pollution");
  assert.ok(Object.hasOwn(cleaned, "__proto__"), "the entry survives as own data");
  assert.equal(cleaned.aaa01.rows.length, 1);
  const evil = { good01: { name: "好", rows: [ROW] } };
  Object.defineProperty(evil, "bad01", { enumerable: true, get() { throw new Error("boom"); } });
  assert.deepEqual(Object.keys(cleanTeammateHighlights(evil)), ["good01"]);
  const huge = {};
  for (let i = 0; i < 2000; i++) huge[`p${i}`] = { name: "x", rows: [ROW] };
  assert.ok(Object.keys(cleanTeammateHighlights(huge)).length <= 1024, "entry scan is capped");
  const clash = {};
  clash[`${"a".repeat(80)}1`] = { name: "first", rows: [ROW] };
  clash[`${"a".repeat(80)}2`] = { name: "second", rows: [ROW] };
  assert.equal(cleanTeammateHighlights(clash)["a".repeat(80)].name, "first", "truncation clash keeps the first, never silently overwrites");
  const evilReborn = {};
  Object.defineProperty(evilReborn, "teammateHighlights", { get() { throw new Error("boom"); } });
  assert.deepEqual(teammateHighlightsOf(evilReborn), {});
});

test("teammateHighlights record: no fabricated win/identity, corrupt opts/cards isolated", () => {
  const lost = recordTeammateHighlights(undefined, { cards: [CARD], roster: ROSTER, gameId: "g9", opp: "CHI", won: "false", heroId: "hero" });
  assert.equal(lost.aaa01.rows[0].won, false, '"false" is not a win');
  assert.deepEqual(recordTeammateHighlights(undefined, { cards: [CARD], roster: ROSTER, gameId: 9 }), {}, "non-string gameId records nothing");
  assert.deepEqual(recordTeammateHighlights({ aaa01: { name: "甲", rows: [ROW] } }, null).aaa01.rows.length, 1, "null opts keep the cleaned map");
  const evilCard = { id: "e1" };
  Object.defineProperty(evilCard, "bref", { enumerable: true, get() { throw new Error("boom"); } });
  const mixed = recordTeammateHighlights(undefined, {
    cards: [evilCard, { id: "n1", bref: 123, name: "N" }, { id: "n2", bref: { toString: () => "aaa01" }, name: "N" }, CARD],
    roster: ROSTER, gameId: "g9", opp: { toString: () => "CHI" }, won: true, heroId: "hero",
  });
  assert.deepEqual(Object.keys(mixed), ["n1", "n2", "aaa01"], "corrupt bref falls back to the real string id, never a coerced key");
  assert.notEqual(mixed.aaa01.rows[0].opp, "CHI", "coerced opp is not stored");
  const many = Array.from({ length: 500 }, (_, i) => ({ id: `c${i}`, bref: `b${i}`, name: "x" }));
  const capped = recordTeammateHighlights(undefined, { cards: many, roster: [], gameId: "g9" });
  assert.ok(Object.keys(capped).length <= 128, "card scan is capped");
});

test("setupCardView stats: prototype/coerced positions and coerced values never fabricate a stat", () => {
  for (const pos of ["constructor", "__proto__", ["PG"], { toString: () => "PG" }, Symbol("PG")]) {
    assert.deepEqual(setupKeyStats(PLAYER, pos).map((s) => s.key), ["scoring", "three", "defense", "speed"], `pos ${String(pos)} falls back to SF`);
  }
  const corrupt = { pass: "91", handle: true, three: Infinity, speed: [60] };
  assert.deepEqual(setupKeyStats(corrupt, "PG").map((s) => s.value), [0, 0, 0, 0]);
  const evil = { handle: 84, three: 77, speed: 60 };
  Object.defineProperty(evil, "pass", { enumerable: true, get() { throw new Error("boom"); } });
  assert.deepEqual(setupKeyStats(evil, "PG").map((s) => s.value), [0, 84, 77, 60], "one throwing stat does not sink the card");
  assert.equal(statTone("90"), "lo");
  assert.equal(statTone(Infinity), "lo");
  assert.equal(statTone(Symbol("x")), "lo");
  assert.ok(Object.isFrozen(KEY_STATS) && Object.isFrozen(KEY_STATS.PG), "stat table is frozen");
});

test("setupCardView html/summary: no fabricated stamina, role, minutes or open drawer", () => {
  for (const stamina of ["88", true, Infinity, Symbol("x"), { valueOf: () => 88 }]) {
    assert.doesNotMatch(setupKeyStatsHtml({ ...PLAYER, stamina }, "PG"), /setup-stamina/, `stamina ${String(stamina)}`);
  }
  assert.match(setupCardSummary(null, "zh"), / · 24 分钟 · /, "null player reads as defaults, never throws");
  for (const roleExpectation of ["constructor", "__proto__", ["sixth"], { toString: () => "sixth" }]) {
    assert.doesNotMatch(setupCardSummary({ ...PLAYER, roleExpectation }, "zh"), /^Object ·/, `role ${String(roleExpectation)}`);
  }
  for (const targetMinutes of ["27", Infinity, Symbol("x"), { toString: () => "27" }, -5]) {
    assert.match(setupCardSummary({ ...PLAYER, targetMinutes }, "zh"), / · 24 分钟 · /, `minutes ${String(targetMinutes)}`);
  }
  assert.doesNotMatch(setupCardMoreHtml(PLAYER, "<i>B</i>", { open: "false" }), / open>/, '"false" does not open the drawer');
  assert.match(setupCardMoreHtml(PLAYER, "<i>B</i>", null), /data-more-for="x1">/, "null opts fall back to defaults");
  assert.doesNotMatch(setupCardMoreHtml(PLAYER, Symbol("x"), {}), /Symbol/);
  assert.match(setupCardMoreHtml({ ...PLAYER, id: { toString: () => "x1" } }, "", {}), /data-more-for=""/, "coerced id is not rendered");
});
