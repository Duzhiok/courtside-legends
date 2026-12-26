// B443: corrupt-input review of teamColors + avatarStage + marketPhoneTabs.
// Valid input is byte-identical; corrupt input falls back to the existing
// neutral / no-stage / players / zeros / no-op shape and never fabricates a
// palette, a stage, a tab, or a count.
import test from "node:test";
import assert from "node:assert/strict";
import { NEUTRAL_COLORS, NEUTRAL_TEAMS, TEAM_COLORS, teamColors } from "../js/data/teamColors.js";
import { createStage } from "../js/ui/avatarStage.js";
import { TABS, cleanTab, tabCounts, wireMarketPhoneTabs } from "../js/ui/marketPhoneTabs.js";

const boom = () => { throw new Error("boom"); };

class Group {
  constructor() { this.children = []; this.scale = { v: 1, setScalar(s) { this.v = s; } }; this.position = { y: 0 }; this.name = ""; }
  add(...c) { this.children.push(...c); }
  traverse(fn) { fn(this); for (const c of this.children) fn(c); }
}
class SMesh { constructor(g, m) { this.geometry = g; this.material = m; this.rotation = { x: 0 }; this.position = { y: 0 }; } }
const geo = class { constructor(...a) { this.args = a; } dispose() { this.disposed = true; } };
const mat = class { constructor(o) { Object.assign(this, o); } dispose() { this.disposed = true; } };
const StageT = { Group, Mesh: SMesh, CylinderGeometry: geo, CircleGeometry: geo, TorusGeometry: geo,
  PlaneGeometry: geo, MeshStandardMaterial: mat, MeshBasicMaterial: mat,
  CanvasTexture: class { constructor(c) { this.image = c; } }, SRGBColorSpace: "srgb" };
function stubDocument(ctx) {
  const prev = globalThis.document;
  globalThis.document = { createElement: () => ({ width: 0, height: 0, getContext: () => ctx }) };
  return () => { if (prev === undefined) delete globalThis.document; else globalThis.document = prev; };
}
const shadowCtx = () => ({ createRadialGradient: () => ({ addColorStop() {} }), fillRect() {} });

/** Minimal market screen stand-in: only what wireMarketPhoneTabs touches. */
function fakeMarket() {
  const handlers = {};
  const btn = (tab, n) => ({ dataset: { marketTab: tab }, attrs: {}, tabIndex: 0,
    setAttribute(k, v) { this.attrs[k] = v; }, querySelector: () => n, focus() { this.focused = true; } });
  const ns = [{ textContent: "" }, { textContent: "" }, { textContent: "" }];
  const btns = [btn("players", ns[0]), btn("coaches", ns[1]), btn("skills", ns[2])];
  const screen = { dataset: { marketTab: "coaches" },
    classList: { set: new Set(), toggle(c) { this.set.has(c) ? this.set.delete(c) : this.set.add(c); return this.set.has(c); } } };
  const tabs = { querySelectorAll: () => btns, querySelector: (q) => btns.find((b) => q.includes(b.dataset.marketTab)) || null,
    addEventListener: (t, fn) => { handlers[t] = fn; }, removeEventListener: (t) => { delete handlers[t]; } };
  const list = { querySelectorAll: (q) => ({ ".market-row": [1, 2], ".career-coach-card": [1], ".career-skill-card": [] }[q.replace(":scope > ", "")] || []) };
  const empty = { hidden: false };
  const toggle = { attrs: {}, setAttribute(k, v) { this.attrs[k] = v; },
    addEventListener: (t, fn) => { handlers[`toggle:${t}`] = fn; }, removeEventListener() {} };
  const els = { "#screen-market": screen, "#market-phone-tabs": tabs, "#free-agent-list": list,
    "#market-tab-empty": empty, "#btn-market-roster-toggle": toggle, "#btn-market-premium-toggle": null };
  return { doc: { querySelector: (q) => els[q] ?? null }, screen, btns, ns, empty, toggle, handlers };
}

test("anchor: valid colours, stage, counts, tab and wiring are unchanged", () => {
  assert.deepEqual(teamColors("LAL"), { primary: "#552583", secondary: "#FDB927" });
  assert.deepEqual(teamColors("SEA"), { primary: "#00653A", secondary: "#FFC200" });
  assert.equal(teamColors("NBA"), NEUTRAL_COLORS);
  assert.equal(teamColors("XXX"), NEUTRAL_COLORS);
  assert.equal(Object.keys(TEAM_COLORS).length, 60); // + 4 NEUTRAL_TEAMS = the roster's 64 codes
  const restore = stubDocument(shadowCtx());
  try {
    const stage = createStage(StageT);
    assert.equal(stage.group.name, "ShowcaseStage");
    assert.equal(stage.group.children.length, 4);
    stage.place(2);
    assert.equal(stage.group.scale.v, 0.6);
    stage.dispose();
    assert.ok(stage.group.children.every((c) => c.geometry.disposed && c.material.disposed));
  } finally { restore(); }
  assert.deepEqual(tabCounts({ querySelectorAll: () => [1, 2] }), { players: 2, coaches: 2, skills: 2 });
  assert.equal(cleanTab("skills"), "skills");
  const m = fakeMarket();
  const dispose = wireMarketPhoneTabs(m.doc);
  assert.equal(m.screen.dataset.marketTab, "coaches");
  assert.deepEqual(m.ns.map((n) => n.textContent), ["2", "1", "0"]);
  assert.equal(m.btns[1].attrs["aria-selected"], "true");
  assert.equal(m.empty.hidden, true);
  m.handlers.click({ target: { closest: () => m.btns[2] } });
  assert.equal(m.screen.dataset.marketTab, "skills");
  assert.equal(m.empty.hidden, false);
  m.handlers.keydown({ key: "ArrowRight" });
  assert.equal(m.screen.dataset.marketTab, "players");
  assert.equal(m.btns[0].focused, true);
  m.handlers["toggle:click"]();
  assert.equal(m.toggle.attrs["aria-expanded"], "true");
  dispose();
  assert.deepEqual(Object.keys(m.handlers), ["toggle:click"]);
});

test("teamColors: prototype/coerced/throwing codes are neutral, catalogues frozen", () => {
  for (const bad of ["constructor", "__proto__", "toString", "hasOwnProperty", "valueOf",
    ["LAL"], { toString: () => "LAL" }, { toString: boom }, Symbol("c"), 42, true, null, undefined, "lal", ""]) {
    assert.equal(teamColors(bad), NEUTRAL_COLORS, String(typeof bad));
  }
  assert.ok(Object.isFrozen(TEAM_COLORS) && Object.isFrozen(TEAM_COLORS.LAL));
  assert.ok(Object.isFrozen(NEUTRAL_COLORS) && Object.isFrozen(NEUTRAL_TEAMS));
  assert.throws(() => { TEAM_COLORS.LAL.primary = "#000000"; }, TypeError);
  assert.equal(teamColors("LAL").primary, "#552583");
});

test("createStage: throwing constructors/shapes return null, corrupt shadow still stages", () => {
  for (const bad of [{ ...StageT, Group: class { constructor() { boom(); } } },
    { ...StageT, Mesh: class { constructor() { boom(); } } },
    { ...StageT, CylinderGeometry: class { constructor() { boom(); } } },
    { ...StageT, Group: class { constructor() { this.scale = {}; this.position = {}; } } }, // no add
    { ...StageT, Mesh: class { constructor(g, m) { this.geometry = g; this.material = m; } } }, // no rotation/position
    { ...StageT, Group: () => ({}) }]) { // arrow: not constructible
    assert.equal(createStage(bad), null);
  }
  const restore = stubDocument({ createRadialGradient: () => ({ addColorStop: boom }), fillRect: boom });
  try {
    const stage = createStage(StageT);
    assert.equal(stage.group.children.length, 4);
    assert.equal(stage.group.children[3].material.map, null);
  } finally { restore(); }
  const restore2 = stubDocument(shadowCtx());
  try {
    const stage = createStage({ ...StageT, CanvasTexture: class { constructor() { boom(); } } });
    assert.equal(stage.group.children[3].material.map, null);
    stage.group.scale = null; // corrupt after build: place must not throw
    assert.doesNotThrow(() => stage.place(2));
    let kills = 0;
    stage.group.children[0].material = Array.from({ length: 10000 }, () => ({ dispose() { kills++; } }));
    stage.dispose();
    assert.ok(kills <= 64, `material scan capped, got ${kills}`);
  } finally { restore2(); }
});

test("tabCounts/cleanTab: corrupt shelf is zeros per kind, TABS frozen, no coercion", () => {
  for (const bad of [undefined, 42, "list", {}, { querySelectorAll: 1 }, { querySelectorAll: boom },
    { querySelectorAll: () => null }, { querySelectorAll: () => ({ length: "3" }) },
    { querySelectorAll: () => ({ length: NaN }) }, { querySelectorAll: () => ({ length: -1 }) },
    { querySelectorAll: () => ({ length: 2.5 }) }, { get querySelectorAll() { boom(); } }]) {
    assert.deepEqual(tabCounts(bad), { players: 0, coaches: 0, skills: 0 });
  }
  const mixed = { querySelectorAll: (q) => (q.includes("coach") ? boom() : [1, 2, 3]) };
  assert.deepEqual(tabCounts(mixed), { players: 3, coaches: 0, skills: 3 });
  assert.ok(Object.isFrozen(TABS));
  for (const bad of [["coaches"], { toString: () => "coaches" }, "constructor", Symbol("t")]) {
    assert.equal(cleanTab(bad), "players");
  }
});

test("wireMarketPhoneTabs: corrupt doc/screen/buttons/events never throw or fabricate", () => {
  for (const bad of [null, 42, "doc", {}, { querySelector: boom }, { querySelector: () => null },
    { get querySelector() { boom(); } }]) {
    const dispose = wireMarketPhoneTabs(bad);
    assert.equal(typeof dispose, "function");
    assert.doesNotThrow(dispose);
  }
  assert.doesNotThrow(() => wireMarketPhoneTabs()()); // no document in node: no-op
  // screen without dataset/classList, tabs without listener/query shapes
  const bare = { "#screen-market": {}, "#market-phone-tabs": { querySelectorAll: boom },
    "#free-agent-list": {}, "#market-tab-empty": {}, "#btn-market-roster-toggle": {},
    "#btn-market-premium-toggle": { addEventListener: boom, removeEventListener: boom } };
  const dispose = wireMarketPhoneTabs({ querySelector: (q) => bare[q] ?? null });
  assert.doesNotThrow(dispose);
  // corrupt buttons are isolated; valid ones still paint
  const m = fakeMarket();
  m.doc.querySelector = ((orig) => (q) => q === "#market-phone-tabs"
    ? { ...orig(q), querySelectorAll: () => [null, "btn", { get dataset() { boom(); } }, m.btns[1]] }
    : orig(q))(m.doc.querySelector);
  assert.doesNotThrow(() => wireMarketPhoneTabs(m.doc)());
  assert.equal(m.btns[1].attrs["aria-selected"], "true");
  // corrupt events
  const m2 = fakeMarket();
  wireMarketPhoneTabs(m2.doc);
  for (const e of [null, undefined, {}, { target: null }, { target: {} },
    { target: { closest: boom } }, { target: { closest: () => ({}) } },
    { target: { closest: () => ({ dataset: { marketTab: "bogus" } }) } }]) {
    assert.doesNotThrow(() => m2.handlers.click(e));
  }
  assert.equal(m2.screen.dataset.marketTab, "players"); // bogus tab -> default, never fabricated
  for (const e of [null, {}, { key: "ArrowRight" }]) assert.doesNotThrow(() => m2.handlers.keydown(e));
});
