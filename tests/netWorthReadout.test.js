// B115① mansion/estate, S1 first slice (?exp=estate): a pure derived
// net-worth readout — house price + owned-furniture catalog prices + coach
// cash — on the My Home full screen and the career finance card. No new
// field, no money moved, no settle, no engine change; no career at all
// reads furniture-only, never a fabricated coach. Prices come from the
// CURRENT catalog (sofa ¤250, star poster ¤150), never the design doc's
// figures.
import test from "node:test";
import assert from "node:assert/strict";
import { setLang, getLang } from "../js/i18n.js";
import { createMemoryStorage } from "./helpers/memoryStorage.js";
import { experimentOn } from "../js/core/experiments.js";
import { furnitureLeg, netWorthLine, netWorthReadout } from "../js/career/netWorth.js";
import { createCoachProfile } from "../js/career/coachProfile.js";
import { financeModel } from "../js/ui/timeTravel/financeCard.js";
import { createMyHome } from "../js/ui/myHome/myHomeScreen.js";

globalThis.MutationObserver = class {
  observe() {}
  disconnect() {}
};
globalThis.CSS = { escape: (s) => String(s) };

/** Fresh experiment env per test: ?exp=estate remembers into a fresh store, ?exp=off / "" starts clean. */
function setExp(search) {
  globalThis.localStorage = createMemoryStorage();
  globalThis.location = { search };
}

const CJK = /[\u4e00-\u9fff]/;

/** A career coach with a mansion and ¤42 cash (HOUSE_TIERS.mansion.cost is 150). */
const richCoach = () => createCoachProfile({ housing: "mansion", cash: 42 });
/** An account owning the sofa (¤250) and the star poster (¤150): furniture ¤400. */
const furnishedAccount = () => ({ shop: { owned: { "furniture-sofa": true, "furniture-star-poster": true } } });

function rootWithCoach(coachOverrides = {}) {
  return {
    leagueCareer: { season: { year: 1996 } },
    story: { eventLog: [], employment: { status: "active" }, timelineDivergence: 0 },
    coach: createCoachProfile(coachOverrides),
  };
}

test("the experiment registers: ?exp=estate turns it on, ?exp=off clears it, an unknown name never does", () => {
  assert.equal(experimentOn("estate", { search: "?exp=estate", storage: createMemoryStorage() }), true);
  assert.equal(experimentOn("estate", { search: "?exp=off", storage: createMemoryStorage('["estate"]') }), false);
  assert.equal(experimentOn("estate", { search: "?exp=typo", storage: createMemoryStorage() }), false);
});

test("legs sum to total: mansion ¤150 + furniture ¤400 + cash ¤42 = ¤592", () => {
  const r = netWorthReadout(richCoach(), furnishedAccount());
  assert.equal(r.hasCareer, true);
  assert.deepEqual(r.house, { tierId: "mansion", value: 150 });
  assert.deepEqual(r.furniture, { count: 2, value: 400 });
  assert.deepEqual(r.cash, { value: 42 });
  assert.equal(r.total, 592);
  assert.equal(r.house.value + r.furniture.value + r.cash.value, r.total, "the three legs add up to the total");
});

test("no house reads as ¤0 for that leg, never a crash; an unknown tier id does the same", () => {
  const noHouse = netWorthReadout(createCoachProfile({ housing: null, cash: 42 }), furnishedAccount());
  assert.deepEqual(noHouse.house, { tierId: null, value: 0 });
  assert.equal(noHouse.total, 442);
  const unknown = netWorthReadout(createCoachProfile({ housing: "castle", cash: 42 }), furnishedAccount());
  assert.deepEqual(unknown.house, { tierId: null, value: 0 });
  assert.equal(unknown.total, 442);
  assert.equal(netWorthLine(noHouse, "zh"), "净资产：¤442（无住房 ¤0 · 家具 ×2 ¤400 · 现金 ¤42）");
});

test("no career omits the house and cash legs honestly: furniture-only, never fabricated", () => {
  const r = netWorthReadout(null, furnishedAccount());
  assert.equal(r.hasCareer, false);
  assert.equal(r.house, null);
  assert.equal(r.cash, null);
  assert.deepEqual(r.furniture, { count: 2, value: 400 });
  assert.equal(r.total, 400);
  assert.equal(netWorthLine(r, "zh"), "净资产：¤400（家具 ×2 ¤400）");
  assert.equal(netWorthLine(r, "en"), "Net worth: ¤400 (Furniture ×2 ¤400)");
});

test("a guest with no account and no career reads ¤0 across the board", () => {
  const r = netWorthReadout(null, null);
  assert.deepEqual(r, { house: null, furniture: { count: 0, value: 0 }, cash: null, total: 0, hasCareer: false });
  assert.equal(netWorthLine(r, "zh"), "净资产：¤0（家具 ¤0）");
});

test("a furniture id missing from the catalog reads ¤0, never a crash", () => {
  assert.deepEqual(furnitureLeg(["sofa", "ghost-piece"]), { count: 2, value: 250 });
  assert.deepEqual(furnitureLeg(["ghost-piece"]), { count: 1, value: 0 });
  assert.deepEqual(furnitureLeg(null), { count: 0, value: 0 });
});

test("bilingual labels: the English line carries no Chinese residue", () => {
  const r = netWorthReadout(richCoach(), furnishedAccount());
  assert.equal(netWorthLine(r, "zh"), "净资产：¤592（豪宅 ¤150 · 家具 ×2 ¤400 · 现金 ¤42）");
  assert.equal(netWorthLine(r, "en"), "Net worth: ¤592 (Mansion ¤150 · Furniture ×2 ¤400 · Cash ¤42)");
  assert.equal(CJK.test(netWorthLine(r, "en")), false);
  assert.equal(CJK.test(netWorthLine(r, "zh")), true);
});

test("finance card: flag off leaves the model exactly as it was; flag on adds the one line", () => {
  const root = rootWithCoach({ housing: "mansion", cash: 42 });
  const off = financeModel(root, "zh");
  assert.equal(off.netWorth, null);
  assert.equal(off.cash, 42);
  assert.equal(off.housingLabel, "豪宅");
  const on = financeModel(root, "zh", { estate: true, account: furnishedAccount() });
  assert.equal(on.netWorth, "净资产：¤592（豪宅 ¤150 · 家具 ×2 ¤400 · 现金 ¤42）");
  assert.equal(on.cash, off.cash, "the readout never changes the card's own numbers");
  assert.equal(on.housingLabel, off.housingLabel);
  const onEn = financeModel(root, "en", { estate: true, account: furnishedAccount() });
  assert.equal(onEn.netWorth, "Net worth: ¤592 (Mansion ¤150 · Furniture ×2 ¤400 · Cash ¤42)");
  assert.equal(CJK.test(onEn.netWorth), false);
});

/* ------------------------------------------------------------------ */
/* My Home full screen (minimal fake DOM, same idea as                */
/* tests/screenShellBatch4.test.js — small element stubs, no jsdom)    */
/* ------------------------------------------------------------------ */

function makeClassList() {
  const set = new Set();
  return { add: (c) => set.add(c), remove: (c) => set.delete(c), contains: (c) => set.has(c) };
}

function makeEl(tag = "div") {
  const listeners = new Map();
  const el = {
    tagName: tag.toUpperCase(),
    children: [],
    dataset: {},
    style: {},
    classList: makeClassList(),
    id: "",
    className: "",
    textContent: "",
    _html: "",
    setAttribute(k, v) { el[k] = v; },
    getAttribute(k) { return el[k] ?? null; },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    removeEventListener() {},
    appendChild(child) { el.children.push(child); child.parent = el; return child; },
    querySelector(sel) { return el.querySelectorAll(sel)[0] || null; },
    querySelectorAll(sel) {
      const out = [];
      const walk = (node) => {
        for (const child of node.children || []) {
          if (matchesSelector(child, sel)) out.push(child);
          walk(child);
        }
      };
      walk(el);
      return out;
    },
    hasChildNodes() { return el.children.length > 0 || el._html !== ""; },
    remove() {},
  };
  Object.defineProperty(el, "innerHTML", {
    get: () => el._html,
    set: (v) => {
      el._html = v;
      if (v.includes("panel-head") && v.includes("screen-shell-body")) {
        el.children = parseShellHtml(v);
        for (const c of el.children) c.parent = el;
      }
    },
    configurable: true,
  });
  return el;
}

function parseShellHtml(html) {
  const head = makeEl("div");
  head.classList.add("panel-head");
  const btn = makeEl("button");
  btn.id = html.match(/<button[^>]*id="([^"]+)"/)?.[1] || "";
  btn.classList.add("nav-back");
  const span = makeEl("span");
  span.textContent = html.match(/<button[^>]*>[\s\S]*?<span>([^<]*)<\/span>/)?.[1] || "";
  btn.children = [span];
  span.parent = btn;
  const h2 = makeEl("h2");
  h2.id = html.match(/<h2 id="([^"]+)"/)?.[1] || "";
  h2.textContent = html.match(/<h2[^>]*>([^<]*)<\/h2>/)?.[1] || "";
  head.children = [btn, h2];
  btn.parent = head;
  h2.parent = head;
  const body = makeEl("div");
  body.id = html.match(/<div class="screen-shell-body" id="([^"]+)"/)?.[1] || "";
  body.classList.add("screen-shell-body");
  return [head, body];
}

function matchesSelector(node, selector) {
  if (!selector) return false;
  if (selector.startsWith("#")) return node.id === selector.slice(1);
  if (selector.startsWith(".")) return node.classList.contains(selector.slice(1));
  return node.tagName?.toLowerCase() === selector.toLowerCase();
}

function installDoc() {
  const app = makeEl("div");
  app.id = "app";
  const body = makeEl("body");
  const doc = {
    body,
    activeElement: null,
    defaultView: null,
    createElement: (tag) => makeEl(tag),
    querySelector: (sel) => {
      if (sel === "#app") return app;
      if (sel.startsWith("#")) return doc.getElementById(sel.slice(1));
      return null;
    },
    getElementById: (id) => {
      const walk = (node) => {
        if (node.id === id) return node;
        for (const child of node.children || []) {
          const found = walk(child);
          if (found) return found;
        }
        return null;
      };
      return walk(app) || walk(body);
    },
  };
  globalThis.document = doc;
  return app;
}

function makeMyHome() {
  return createMyHome({
    getLang,
    getModel: () => ({ account: furnishedAccount(), cards: [], trophyCount: 0, portrait: null, name: "" }),
    show: () => {},
    goBack: () => {},
    onOpenShop: () => {},
    getCareerRoot: () => ({ coach: richCoach() }),
  });
}

test("My Home: flag on shows the one net-worth line, in the current language", () => {
  installDoc();
  setExp("?exp=estate");
  setLang("zh");
  const home = makeMyHome();
  const el = home.mount();
  home.open();
  const body = el.querySelector("#my-home-body");
  assert.ok(body.innerHTML.includes('data-testid="net-worth"'), "the line is mounted");
  assert.ok(body.innerHTML.includes("净资产：¤592（豪宅 ¤150 · 家具 ×2 ¤400 · 现金 ¤42）"), "zh line, legs sum to the total");
  setLang("en");
  el.__shellRelocalize();
  assert.ok(body.innerHTML.includes("Net worth: ¤592 (Mansion ¤150 · Furniture ×2 ¤400 · Cash ¤42)"), "en line, no Chinese residue");
  assert.equal(CJK.test(body.innerHTML.match(/Net worth: [^<]*/)[0]), false);
  setLang("zh");
  setExp("");
});

test("My Home: flag off leaves the screen exactly as it was — no net-worth line", () => {
  installDoc();
  setExp("");
  setLang("zh");
  const home = makeMyHome();
  const el = home.mount();
  home.open();
  const body = el.querySelector("#my-home-body");
  assert.equal(body.innerHTML.includes("net-worth"), false, "no readout without the flag");
  assert.equal(body.innerHTML.includes("净资产"), false);
  setLang("zh");
});
