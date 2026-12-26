// B424: corrupt-input guards for arenaHoop + avatar2dJersey + epilogue.
// Valid input is unchanged; corrupt input falls back to the existing
// no-trim / no-kit / no-number / neutral-label / empty shape and never
// fabricates hoop geometry, a jersey number, a record, or a title count.
import test from "node:test";
import assert from "node:assert/strict";
import { addHoopDetails } from "../js/engine/arena/arenaHoop.js";
import { jerseyKit, paintJerseyNumber } from "../js/ui/avatar2d/avatar2dJersey.js";
import { reasonLabel, stintCardHtml, verdictHtml } from "../js/ui/timeTravel/epilogue.js";

class Obj {
  constructor() { this.position = { x: 0, y: 0, z: 0, set(x, y, z) { this.x = x; this.y = y; this.z = z; } }; this.children = []; }
  add(...c) { this.children.push(...c); }
}
const FakeT = {
  Mesh: class extends Obj { constructor(g, m) { super(); this.geometry = g; this.material = m; } },
  BoxGeometry: class extends Obj { constructor(w, h, d) { super(); this.args = [w, h, d]; } },
  MeshStandardMaterial: class extends Obj { constructor(o) { super(); Object.assign(this, o); } },
};
const hoop = (opts, T = FakeT, group = new Obj()) => { addHoopDetails(T, group, opts); return group; };
const boom = () => { throw new Error("boom"); };
const COLORS = { primary: "#112233", secondary: "#445566", trim: "#778899" };
const STINT = { teamId: "LAL", startYear: 1995, seasons: 3, wins: 150, losses: 96, championships: 1, reason: "retired" };
const CTX = { teamName: "湖人", colors: { primary: "#552583", secondary: "#fdb927" } };

test("anchor: valid hoop trim, jersey kit/paint and epilogue cards are unchanged", () => {
  const g = hoop({ rimZ: 12.61, s: 1, rimY: 3.05, padColor: "#216747" });
  assert.equal(g.children.length, 10);
  assert.ok(g.children.every((m) => [m.position.x, m.position.y, m.position.z].every(Number.isFinite)));
  assert.equal(g.children.at(-1).material.color, "#216747");
  assert.deepEqual(jerseyKit({ family: "modern_fitted", colors: COLORS, number: 23 }),
    { shirt: "#112233", pants: "#445566", trim: "#778899", number: "23", family: "modern_fitted", simplified: false });
  const ops = [];
  const ctx = { save() {}, restore() {}, strokeText: (...a) => ops.push(a), fillText: (...a) => ops.push(a) };
  assert.equal(paintJerseyNumber(ctx, { number: "23", pants: "#445566", trim: "#778899" }), true);
  assert.deepEqual(ops.map((a) => a[0]), ["23", "23"]);
  assert.equal(reasonLabel("poached", "en"), "Poached away");
  assert.match(stintCardHtml(STINT, CTX, "zh"), /150-96/);
  assert.match(verdictHtml({ status: "retired", tone: "success", endingLabel: "名人堂级教头" }, "zh"), /data-tone="success"/);
});

test("arenaHoop: corrupt opts/geometry adds nothing instead of fabricating positions", () => {
  for (const opts of [null, undefined, "x", 42, [], {}, { rimZ: "12.61", s: 1 }, { rimZ: 12.61, s: "1" },
    { rimZ: 12.61, s: true }, { rimZ: 12.61, s: [1] }, { rimZ: 12.61, s: 0 }, { rimZ: 12.61, s: 2 },
    { rimZ: NaN, s: 1 }, { rimZ: Infinity, s: -1 }, { rimZ: { valueOf: () => 12 }, s: 1 },
    { rimZ: 12n, s: 1 }, { rimZ: Symbol("z"), s: 1 }, { get rimZ() { boom(); }, s: 1 }]) {
    assert.equal(hoop(opts).children.length, 0);
  }
  assert.equal(hoop({ rimZ: 1, s: 1 }, null).children.length, 0);
  assert.doesNotThrow(() => addHoopDetails(FakeT, null, { rimZ: 1, s: 1 }));
  assert.doesNotThrow(() => addHoopDetails(null, new Obj(), { rimZ: 1, s: 1 }));
});

test("arenaHoop: corrupt rimY/padColor fall back to the existing defaults", () => {
  for (const bad of ["3.05", NaN, Infinity, true, [3], { valueOf: () => 3 }, Symbol("y")]) {
    const g = hoop({ rimZ: 12.61, s: 1, rimY: bad });
    assert.equal(g.children.length, 10);
    assert.ok(g.children.every((m) => Number.isFinite(m.position.y)), String(bad));
  }
  for (const bad of [{}, [], Symbol("c"), "red;evil", 0x1000000, -1, 1.5, NaN]) {
    assert.equal(hoop({ rimZ: 12.61, s: 1, padColor: bad }).children.at(-1).material.color, 0x216747, String(bad));
  }
  assert.equal(hoop(Object.freeze({ rimZ: -12.61, s: -1 })).children.length, 10, "frozen opts still work");
});

test("avatar2dJersey: kit only from real hex strings; number never coerced into existence", () => {
  for (const bad of [true, [7], { valueOf: () => 7 }, { toString: () => "7" }, 7n, Symbol("7"), "0x7", " 7", "007", 7.5]) {
    assert.equal(jerseyKit({ colors: COLORS, number: bad }).number, null, String(bad));
  }
  assert.equal(jerseyKit({ colors: COLORS, number: "07" }).number, "7");
  for (const colors of [{ ...COLORS, primary: ["#112233"] }, { ...COLORS, primary: { toString: () => "#112233" } },
    { ...COLORS, primary: Symbol("c") }, "x", [COLORS.primary, COLORS.secondary, COLORS.trim]]) {
    assert.equal(jerseyKit({ colors, number: 7 }), null);
  }
  assert.equal(jerseyKit({ get colors() { boom(); } }), null);
  assert.equal(jerseyKit({ colors: COLORS, get number() { boom(); } }).number, null);
  assert.equal(jerseyKit(Object.freeze({ colors: Object.freeze(COLORS), number: 0 })).number, "0");
});

test("avatar2dJersey: painter refuses corrupt kit/ctx/anchor instead of throwing or painting junk", () => {
  const ops = [];
  const ctx = { save() {}, restore() {}, strokeText: (...a) => ops.push(a), fillText: (...a) => ops.push(a) };
  for (const kit of [{ number: 7, pants: "#445566", trim: "#778899" }, { number: { toString: () => "7" } },
    { number: "7", pants: "evil", trim: "#778899" }, { number: "123" }, null, "7", []]) {
    assert.equal(paintJerseyNumber(ctx, kit), false);
  }
  assert.equal(ops.length, 0);
  const kit = { number: "7", pants: "#445566", trim: "#778899" };
  assert.equal(paintJerseyNumber({ fillText() {} }, kit), false, "ctx without save/restore/strokeText");
  assert.equal(paintJerseyNumber(ctx, kit, null), true, "corrupt anchor falls back to the default anchor");
  assert.deepEqual(ops.at(-1).slice(1), [511, 462, 200]);
  assert.equal(paintJerseyNumber(ctx, kit, { x: "1", y: NaN, size: Infinity, maxWidth: -5 }), true);
  assert.deepEqual(ops.at(-1).slice(1), [511, 462, 200]);
});

test("epilogue: reasonLabel only reads own real-string keys", () => {
  for (const bad of [["fired"], { toString: () => "fired" }, "constructor", "__proto__", "toString", Symbol("r"), 42, null]) {
    assert.equal(reasonLabel(bad, "en"), "Left the team", String(bad));
  }
  assert.doesNotThrow(() => reasonLabel({ toString: boom }, "zh"));
});

test("epilogue: stint card tolerates corrupt stint/ctx and never injects or fabricates stats", () => {
  for (const bad of [null, undefined, "x", 42, []]) assert.equal(stintCardHtml(bad, CTX), "");
  assert.match(stintCardHtml(STINT, null), /150-96/, "corrupt ctx still renders the real stint");
  const html = stintCardHtml({ ...STINT, wins: "<b>9</b>", losses: "96", championships: "<img src=x onerror=alert(1)>", seasons: "3" }, CTX);
  assert.doesNotMatch(html, /<img|onerror|<b>9/);
  assert.match(html, /0-0/);
  assert.doesNotMatch(html, /tt-pill-gold/, "corrupt championship count makes no title pill");
  for (const bad of [true, Infinity, 1.5, { valueOf: () => 2 }]) {
    assert.doesNotMatch(stintCardHtml({ ...STINT, championships: bad }, CTX), /tt-pill-gold/, String(bad));
  }
  const evilColors = stintCardHtml(STINT, { teamName: "T", colors: { primary: 'red" style="x', secondary: "#ffffff" } });
  assert.doesNotMatch(evilColors, /style="x/);
  assert.doesNotThrow(() => stintCardHtml({ get wins() { boom(); } }, CTX));
  assert.match(stintCardHtml(Object.freeze(STINT), Object.freeze(CTX)), /150-96/);
});

test("epilogue: verdict banner only from a real vm with real string fields", () => {
  for (const bad of [null, undefined, "x", 42, []]) assert.equal(verdictHtml(bad), "");
  const html = verdictHtml({ status: { toString: () => "retired" }, tone: 'success" data-x="1', tierLabel: 42, endingLabel: { toString: () => "End" }, note: true }, "en");
  assert.match(html, /data-tone="neutral"/);
  assert.match(html, /data-status=""/);
  assert.match(html, /This chapter is over/);
  assert.doesNotMatch(html, /data-x|End/);
  assert.doesNotThrow(() => verdictHtml({ get status() { boom(); } }));
  assert.match(verdictHtml(Object.freeze({ status: "fired", tone: "hard", endingLabel: "Done" }), "en"), /data-tone="hard"/);
});
