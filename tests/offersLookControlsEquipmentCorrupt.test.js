// B429: corrupt-input guards for reborn offersView + avatarLookControls +
// trainingEquipment. Valid input is unchanged; corrupt input falls back to
// the existing empty/refusal/no-op shape, never fabricating an offer result,
// a control state, or an equipment purchase.
import test from "node:test";
import assert from "node:assert/strict";
import { offersClick, offersHtml } from "../js/ui/reborn/offersView.js";
import { nextTabId, patchFromSlider, selectTab, showValue, syncControls } from "../js/ui/avatarLookControls.js";
import { buyBlocker, buyEquipment, equipmentEffect, ownedEquipment, sessionMs } from "../js/data/trainingEquipment.js";

const boom = () => { throw new Error("boom"); };
const evil = (key) => { const o = {}; Object.defineProperty(o, key, { get: boom }); return o; };
const locked = (player, year = 2026) => offersHtml({ reborn: { player, timeline: { events: [] } }, year, rows: [], card: {}, lang: "en" });
const empty = { teamId: "LAL", seasonLog: [] };

// --- fake DOM for avatarLookControls ---
const tabEl = (id) => ({ dataset: { tab: id }, attrs: {}, tabIndex: 9, setAttribute(k, v) { this.attrs[k] = v; } });
const paneEl = (id) => ({ dataset: { mwPane: id }, hidden: false });
const rangeEl = (key, value) => ({ name: `mw-build-${key}`, dataset: { key }, value });
const BUILD = [["height", "185"], ["shoulders", "50"], ["waist", "50"], ["arms", "50"], ["legs", "50"]];
function fakeRoot({ tabs = [], panes = [], ranges = [], radios = [], age = null, note = null, outs = {} } = {}) {
  const calls = [];
  return {
    calls,
    querySelectorAll(sel) {
      if (sel === ".mw-tab") return tabs;
      if (sel === ".mw-pane") return panes;
      if (sel.includes("data-mw-build")) return ranges;
      if (sel.includes("mw-look-body")) return radios;
      return [];
    },
    querySelector(sel) {
      calls.push(sel);
      if (!/^\[data-out="[A-Za-z-]+"\]|input\[name="mw-age"\]|#mw-build-state$/.test(sel)) throw new SyntaxError(`bad selector ${sel}`);
      if (sel === 'input[name="mw-age"]') return age;
      if (sel === "#mw-build-state") return note;
      return outs[sel.slice(11, -2)] ?? null;
    },
  };
}

test("anchor: valid locked offer card, tab/slider controls and equipment numbers are unchanged", () => {
  const html = locked({ ...empty, tradeRequest: { year: 2026, to: "LAL" } });
  assert.match(html, /data-testid="offers-result"/);
  assert.match(html, /You already asked LAL for a trade/);
  assert.match(locked({ ...empty, teamOffer: { year: 2026, to: "BOS" } }), /BOS offered, and you accepted/);
  assert.match(offersHtml({ reborn: { player: empty, timeline: { events: [] } }, year: 2026, rows: [], card: {}, lang: "en" }), /No team came calling/);
  assert.equal(offersClick({ target: { closest: () => null } }, { reborn: { player: empty }, year: 2026, rows: [], card: {} }), null);

  const tabs = ["identity", "face", "body", "hair", "outfit"].map(tabEl);
  const panes = ["identity", "face", "body", "hair", "outfit"].map(paneEl);
  assert.equal(selectTab(fakeRoot({ tabs, panes }), "body"), true);
  assert.equal(tabs[2].attrs["aria-selected"], "true");
  assert.equal(tabs[2].tabIndex, 0);
  assert.deepEqual(panes.map((p) => p.hidden), [true, true, false, true, true]);
  assert.equal(nextTabId("outfit", "ArrowRight"), "identity");
  const ranges = BUILD.map(([k, v]) => rangeEl(k, v));
  assert.deepEqual(patchFromSlider(fakeRoot({ ranges }), ranges[0]), { build: { height: 185, shoulders: 50, waist: 50, arms: 50, legs: 50 } });
  assert.deepEqual(patchFromSlider(fakeRoot(), { name: "mw-age", value: "30" }), { appearanceAge: 30 });
  const out = { textContent: "" };
  showValue(fakeRoot({ outs: { height: out } }), rangeEl("height", "185"));
  assert.equal(out.textContent, "185 cm");
  const syncRanges = BUILD.map(([k]) => rangeEl(k, "0"));
  const age = { name: "mw-age", dataset: {}, value: "0" };
  const note = { textContent: "x" };
  const radios = [{ value: "standard", checked: false }, { value: "broad", checked: true }];
  syncControls(fakeRoot({ ranges: syncRanges, age, note, radios }), {}, "en");
  assert.deepEqual(syncRanges.map((r) => r.value), ["185", "50", "50", "50", "50"]);
  assert.equal(age.value, "28");
  assert.equal(note.textContent, "");
  assert.deepEqual(radios.map((r) => r.checked), [true, false]);

  const acc = { gold: 5000, academy: { equipment: ["pace1", "bay1"] } };
  assert.deepEqual(ownedEquipment(acc), ["bay1", "pace1"]);
  assert.deepEqual(equipmentEffect(acc), { extraSlots: 1, timeCut: 0.1 });
  assert.equal(sessionMs(acc, "fullDay"), Math.round(24 * 3600 * 1000 * 0.9));
  assert.equal(buyBlocker(acc, "bay2"), null);
  assert.deepEqual(buyEquipment(acc, "bay2", { save: () => {} }), { id: "bay2", price: 1600 });
  assert.equal(acc.gold, 3400);
});

test("offersHtml: corrupt argument/reborn/player/year/getters fall back to no card", () => {
  for (const arg of [null, undefined, 42, "x", [], Symbol("s")]) assert.equal(offersHtml(arg), "", String(typeof arg));
  assert.equal(offersHtml(evil("reborn")), "");
  for (const reborn of [null, 42, "x", [], Symbol("s"), {}, { player: null }, { player: "x" }, { player: [] }, evil("player")]) {
    assert.equal(offersHtml({ reborn, year: 2026, rows: [], card: {}, lang: "en" }), "");
  }
  for (const year of ["2026", NaN, Infinity, null, Symbol("y"), 2026n]) {
    assert.equal(locked({ ...empty, tradeRequest: { year: 2026, to: "WSB" } }, year), "", String(typeof year));
  }
  // Corrupt rows/card must not throw out of the view or fabricate a no-offers card.
  assert.equal(offersHtml({ reborn: { player: empty, timeline: { events: [] } }, year: 2026, rows: Symbol("r"), card: Symbol("c"), lang: "en" }), "");
});

test("offersHtml: corrupt result records never fabricate an accepted/asked/struck line", () => {
  const cases = [
    { tradeRequest: { year: 2026, to: ["LAL"] } },
    { tradeRequest: { year: 2026, to: 42 } },
    { tradeRequest: { year: 2026 } },
    { teamOffer: { year: 2026, to: Symbol("t") } },
    { teamOffer: { year: 2026, to: "" } },
    { negotiation: { outcome: "struck", year: 2026, to: { toString: () => "LAL" } } },
    { negotiation: { outcome: "struck", year: 2026 } },
  ];
  for (const patch of cases) assert.equal(locked({ ...empty, ...patch }), "", JSON.stringify(Object.keys(patch)));
  const player = { ...empty };
  Object.defineProperty(player, "teamOffer", { get: boom });
  assert.equal(locked(player), "");
});

test("offersClick: corrupt event/context/dataset is not ours, stale targets refuse instead of throwing", () => {
  const ctx = { reborn: { player: empty, timeline: { events: [] } }, year: 2026, rows: [], card: {} };
  const press = (dataset) => ({ target: { closest: (sel) => (sel.includes("accept") ? { dataset } : null) } });
  for (const event of [null, undefined, 42, {}, { target: null }, { target: {} }, { target: { closest: "x" } }, { target: { closest: boom } }, evil("target")]) {
    assert.equal(offersClick(event, ctx), null);
  }
  assert.equal(offersClick(press({ offerAccept: "LAL" }), null), null);
  for (const dataset of [undefined, null, {}, { offerAccept: "" }, { offerAccept: ["LAL"] }, { offerAccept: 42 }, { offerAccept: Symbol("t") }, evil("offerAccept")]) {
    assert.equal(offersClick(press(dataset), ctx), null);
  }
  assert.equal(offersClick(press({ offerAccept: "XXX" }), ctx), null, "a team that did not offer refuses, no throw");
});

test("avatarLookControls tabs: corrupt root/entries are no-ops, unknown current fabricates no arrow move", () => {
  for (const root of [null, undefined, 42, "x", [], {}, { querySelectorAll: "x" }, { querySelectorAll: boom }]) {
    assert.equal(selectTab(root, "body"), false);
  }
  assert.equal(selectTab(fakeRoot(), "constructor"), false);
  assert.equal(selectTab(fakeRoot(), Symbol("t")), false);
  const tabs = [null, tabEl("identity"), evil("dataset"), tabEl("body")];
  const panes = [paneEl("identity"), null, paneEl("body")];
  assert.equal(selectTab(fakeRoot({ tabs, panes }), "body"), true, "corrupt entries are skipped, valid ones still apply");
  assert.equal(tabs[1].attrs["aria-selected"], "false");
  assert.equal(tabs[3].attrs["aria-selected"], "true");
  assert.deepEqual([panes[0].hidden, panes[2].hidden], [true, false]);
  let touched = 0;
  const huge = Array.from({ length: 5000 }, () => ({ dataset: { tab: "identity" }, setAttribute() { touched += 1; } }));
  selectTab(fakeRoot({ tabs: huge, panes: [] }), "body");
  assert.ok(touched <= 1000, `scan capped, touched ${touched}`);

  assert.equal(nextTabId("nope", "ArrowRight"), null);
  assert.equal(nextTabId("nope", "ArrowLeft"), null);
  assert.equal(nextTabId(["body"], "ArrowRight"), null);
  assert.equal(nextTabId("nope", "Home"), "identity");
  assert.equal(nextTabId(Symbol("c"), "End"), "outfit");
  assert.equal(nextTabId("body", Symbol("k")), null);
});

test("avatarLookControls sliders: corrupt key/value/root fabricate no readout or patch", () => {
  const out = { textContent: "keep" };
  const root = fakeRoot({ outs: { height: out } });
  for (const [r, input] of [[null, rangeEl("height", "185")], [root, null], [root, {}], [root, rangeEl('x"] , body', "1")],
    [root, rangeEl("height", Symbol("v"))], [root, rangeEl("height", { toString: () => "999" })], [root, evil("name")]]) {
    showValue(r, input);
    assert.equal(out.textContent, "keep");
  }
  assert.ok(root.calls.every((s) => !s.includes("body")), "corrupt key never reaches a selector");

  for (const value of ["", "false", "Infinity", "NaN", null, Symbol("v"), 30n, { toString: () => "30" }]) {
    assert.deepEqual(patchFromSlider(fakeRoot(), { name: "mw-age", value }), {}, String(typeof value));
  }
  assert.deepEqual(patchFromSlider(null, null), {});
  const badBuilds = [
    BUILD.map(([k, v]) => rangeEl(k, k === "waist" ? "" : v)),
    [...BUILD.map(([k, v]) => rangeEl(k, v)), rangeEl("__proto__", "5")],
    [...BUILD.map(([k, v]) => rangeEl(k, v)), rangeEl("constructor", "5")],
    BUILD.slice(0, 4).map(([k, v]) => rangeEl(k, v)),
    [...BUILD.map(([k, v]) => rangeEl(k, v)), rangeEl("height", "190")],
    [null, ...BUILD.map(([k, v]) => rangeEl(k, v))],
    Array.from({ length: 5000 }, () => rangeEl("height", "185")),
  ];
  for (const ranges of badBuilds) assert.deepEqual(patchFromSlider(fakeRoot({ ranges }), ranges[0] ?? {}), {});
  assert.equal({}.polluted, undefined);
});

test("syncControls: corrupt root/look/entries skip without writing undefined or half-syncing", () => {
  syncControls(null, {}, "en");
  syncControls(fakeRoot(), evil("build"), "en");
  const ranges = [rangeEl("height", "0"), rangeEl("nope", "keep"), null, evil("dataset"), rangeEl("waist", "0")];
  const note = { textContent: "keep" };
  Object.defineProperty(note, "textContent", { set: boom });
  const radios = [null, { value: "standard", checked: false }, evil("value")];
  syncControls(fakeRoot({ ranges, note, radios }), {}, "en");
  assert.equal(ranges[0].value, "185");
  assert.equal(ranges[1].value, "keep", "unknown slider key is not written undefined");
  assert.equal(ranges[4].value, "50");
  assert.equal(radios[1].checked, true);
});

test("trainingEquipment reads: corrupt account/academy/list/getters own nothing, scan is capped", () => {
  for (const account of [null, 42, "x", [], Symbol("a"), evil("academy"), { academy: "x" }, { academy: [] }, { academy: evil("equipment") }]) {
    assert.deepEqual(ownedEquipment(account), []);
    assert.deepEqual(equipmentEffect(account), { extraSlots: 0, timeCut: 0 });
  }
  const throwing = ["bay1"];
  Object.defineProperty(throwing, "0", { get: boom });
  throwing.push("pace1");
  assert.deepEqual(ownedEquipment({ academy: { equipment: throwing } }), ["pace1"], "one throwing entry does not lose the rest");
  const huge = Array.from({ length: 200000 }, () => "junk");
  huge.push("bay1");
  assert.deepEqual(ownedEquipment({ academy: { equipment: huge } }), [], "scan capped before the planted tail");
  assert.deepEqual(ownedEquipment({ academy: { equipment: [["bay1"], { toString: () => "pace1" }, "bay1"] } }), ["bay1"]);
});

test("trainingEquipment buy/session: prototype/coerced ids and corrupt gold refuse, never charge", () => {
  for (const id of ["constructor", "__proto__", "toString", ["bay1"], 42, Symbol("i"), null]) {
    assert.ok(buyBlocker({ gold: 99999 }, id) instanceof Error, String(typeof id));
    assert.throws(() => sessionMs({}, id), Error);
  }
  assert.throws(() => sessionMs({}, "nope"), Error);
  for (const gold of ["99999", "false", Infinity, NaN, true, { toString: () => "99999" }, 99999n]) {
    assert.ok(buyBlocker({ gold }, "bay1") instanceof Error, String(typeof gold));
  }
  assert.ok(buyBlocker(evil("gold"), "bay1") instanceof Error);
  assert.ok(buyBlocker({ gold: 99999, academy: "x" }, "bay1") instanceof Error);

  const acc = { gold: 5000 };
  assert.throws(() => buyEquipment(acc, "bay1", { save: "x" }), Error);
  assert.throws(() => buyEquipment(acc, "bay1", null), Error);
  assert.deepEqual(acc, { gold: 5000 }, "refused before any charge or install");
  const setter = { gold: 5000 };
  Object.defineProperty(setter, "academy", { get: () => undefined, set: boom });
  assert.throws(() => buyEquipment(setter, "bay1", { save: () => {} }), Error);
  assert.equal(setter.gold, 5000, "a failed install rolls the charge back");
  const saveBoom = { gold: 5000 };
  assert.throws(() => buyEquipment(saveBoom, "bay1", { save: boom }), Error);
  assert.deepEqual(saveBoom, { gold: 5000 }, "a failed save leaves no half-purchase in memory");
});
