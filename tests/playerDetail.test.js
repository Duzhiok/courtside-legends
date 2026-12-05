// B198 BIO-3 first slice: player detail page (js/ui/playerDetail.js).
// Four tabs (bio / seasons / honors / card) reading BIO-1 data only.
// Pins: bio totals match playerBiography; season lines ascend with pre-1974
// spg/bpg and pre-1978 tpg as unknown (never 0); honors invents nothing;
// My Card shows owned stars/souls/skills and an honest not-owned state;
// tab switching and re-opens never re-fetch the roster index.
// The controller test runs FIRST in this file: it is the only one that may
// see the biography index unbuilt (the stub builds it once, then every later
// test reuses it).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  biographyFor,
  buildBiographyIndex,
  seasonLinesFor,
} from "../js/data/playerBiography.js";
import {
  PLAYER_DETAIL_TABS,
  bioTabHtml,
  buildPlayerDetailModel,
  cardTabHtml,
  createPlayerDetailView,
  honorsTabHtml,
  playerDetailHtml,
  seasonsTabHtml,
} from "../js/ui/playerDetail.js";

const ROWS = JSON.parse(readFileSync(new URL("../js/data/roster.json", import.meta.url), "utf8")).players;

const kobeCard = {
  id: "bryanko01-2006-lal", bref: "bryanko01", name: "Kobe Bryant", nameEn: "Kobe Bryant",
  season: 2006, team: "LAL", teamLabel: "Los Angeles Lakers", pos: "SG",
  hiddenTier: "superstar", mergeLevel: 3, skills: ["fadeaway"],
};
const account = {
  playerIds: ["bryanko01-2006-lal"],
  cardMods: { "bryanko01-2006-lal": { merges: 3 } },
  gacha: { souls: { bryanko01: 7 } },
};

// --- Minimal fake DOM (same idea as tests/screenShellBatch1.test.js) ---

globalThis.MutationObserver = class {
  observe() {}
  disconnect() {}
};
globalThis.CSS = { escape: (s) => String(s) };

function makeClassList() {
  const set = new Set();
  return {
    add: (c) => set.add(c),
    remove: (c) => set.delete(c),
    contains: (c) => set.has(c),
  };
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
    setAttribute(k, v) {
      el[k] = v;
    },
    getAttribute(k) {
      return el[k] ?? null;
    },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    listenerCount(type) {
      return (listeners.get(type) || []).length;
    },
    fire(type, event = {}) {
      for (const fn of listeners.get(type) || []) fn(event);
    },
    appendChild(child) {
      el.children.push(child);
      child.parent = el;
      return child;
    },
    querySelector(sel) {
      return el.querySelectorAll(sel)[0] || null;
    },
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
  };
  Object.defineProperty(el, "innerHTML", {
    get: () => el._html,
    set: (v) => {
      v = String(v);
      el._html = v;
      // The shell's head markup is materialised so mountScreen's
      // querySelector calls find real elements; anything else is just text.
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

function makeDoc() {
  const app = makeEl("div");
  app.id = "app";
  const body = makeEl("body");
  const doc = {
    body,
    createElement: (tag) => makeEl(tag),
    querySelector: (sel) => (sel === "#app" ? app : null),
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
  return { doc, app };
}

const doc = makeDoc().doc;
globalThis.document = doc;
const bodyHtml = () => doc.getElementById("player-detail-body")?.innerHTML || "";

// ---------------------------------------------------------------- controller

test("controller: index builds once on first open; tab switches and re-opens never re-fetch", async () => {
  let builds = 0;
  const shown = [];
  const view = createPlayerDetailView({
    getLang: () => "zh",
    getAccount: () => account,
    show: (name) => shown.push(name),
    goBack: () => {},
    ensureBiographyIndex: async () => {
      builds += 1;
      buildBiographyIndex(ROWS);
    },
  });
  await view.open({ card: kobeCard, ovr: 97 });
  assert.equal(builds, 1, "roster index built once on first open");
  assert.deepEqual(shown, ["playerDetail"]);
  assert.match(bodyHtml(), /Kobe Bryant/);
  assert.match(bodyHtml(), /1997–2016/);
  assert.match(bodyHtml(), /生涯简介/);

  assert.equal(view.selectTab("seasons"), true);
  assert.match(bodyHtml(), /data-pd-season="2006"/);
  assert.match(bodyHtml(), /35\.4/);
  assert.equal(view.selectTab("honors"), true);
  assert.match(bodyHtml(), /暂无已核实的历史荣誉数据/);
  assert.equal(view.selectTab("card"), true);
  assert.match(bodyHtml(), /★★★☆☆/);
  assert.match(bodyHtml(), /球魂/);
  assert.equal(builds, 1, "tab switches do not re-fetch the index");

  // Same player re-opens on its current tab; a second open still builds nothing.
  await view.open({ card: kobeCard, ovr: 97 });
  assert.equal(builds, 1, "re-open does not re-fetch the index");
  assert.match(bodyHtml(), /★★★☆☆/, "same-player re-open keeps the current tab");
  // A different player resets to the bio tab — and still builds nothing.
  await view.open({ bref: "jordami01" });
  assert.equal(builds, 1, "opening another player does not re-fetch the index");
  assert.match(bodyHtml(), /1985–2003/);
  assert.equal(view.selectTab("bogus"), false, "unknown tab is refused");
  assert.equal(view.selectTab("bio"), false, "re-selecting the active tab is a no-op");
});

// ---------------------------------------------------------------- model + bio tab

test("model: owned card reads stars from mergeLevel and souls from gacha.souls", () => {
  const model = buildPlayerDetailModel({ card: kobeCard, ovr: 97, account });
  assert.equal(model.owned, true);
  assert.equal(model.stars, 3);
  assert.equal(model.souls, 7);
  assert.equal(model.bio.name, "Kobe Bryant");
  assert.equal(model.lines.length, 20);
});

test("model: stars fall back to cardMods merges when mergeLevel is absent; not-owned cards read no stars or souls", () => {
  const unmerged = { ...kobeCard };
  delete unmerged.mergeLevel;
  assert.equal(buildPlayerDetailModel({ card: unmerged, ovr: 97, account }).stars, 3);
  const stranger = { ...kobeCard, id: "bryanko01-2008-lal", season: 2008 };
  const notOwned = buildPlayerDetailModel({ card: stranger, ovr: 96, account });
  assert.equal(notOwned.owned, false);
  assert.equal(notOwned.stars, 0);
  assert.equal(notOwned.souls, 0);
});

test("bio tab: totals match BIO-1 (Kobe 33,633 pts over 1,346 games), nickname + birth year shown, unknown listed honestly", () => {
  const model = buildPlayerDetailModel({ card: kobeCard, ovr: 97, account });
  assert.equal(model.bio.careerTotals.pts, biographyFor("bryanko01").careerTotals.pts);
  const html = bioTabHtml(model, "zh");
  assert.match(html, /33,633/, "gp-weighted career points from the roster rows");
  assert.match(html, /1,346/);
  assert.match(html, /<td>25<\/td>/, "career ppg average");
  assert.match(html, /黑曼巴/);
  assert.match(html, /出生于 1978 年/);
  assert.match(html, /荣誉/);
  assert.match(html, /出生地/);
  assert.match(html, /选秀/);
  assert.match(html, /身高/);
  assert.match(html, /体重/);
  assert.doesNotMatch(html, /出生年份/, "birth year is known for Kobe, so it is not unknown");
  assert.match(html, /20 个赛季/);
  assert.match(html, /LAL/);
});

test("bio tab: one-season pre-recording player lists steals/blocks/turnovers/birthYear as unknown", () => {
  const model = buildPlayerDetailModel({ bref: "grozaal01" });
  assert.equal(model.owned, false);
  const html = bioTabHtml(model, "zh");
  assert.match(html, /Alex Groza/);
  assert.match(html, /1951–1951 · 1 个赛季/);
  assert.match(html, /抢断/);
  assert.match(html, /盖帽/);
  assert.match(html, /失误/);
  assert.match(html, /出生年份/);
  assert.doesNotMatch(html, /出生于/, "no birth year to show");
});

test("bio tab: English labels, no Chinese UI copy", () => {
  const model = buildPlayerDetailModel({ card: kobeCard, ovr: 97, account });
  const html = bioTabHtml(model, "en");
  assert.match(html, /Career total/);
  assert.match(html, /Per game/);
  assert.match(html, /Unknown/);
  assert.match(html, /Born 1978/);
  assert.doesNotMatch(html, /生涯总计|场均|出生于|未知/);
});

// ---------------------------------------------------------------- seasons tab

function seasonBlock(html, season) {
  const parts = html.split(`data-pd-season="${season}"`);
  assert.equal(parts.length, 2, `exactly one ${season} block`);
  return parts[1].split('data-pd-season="')[0];
}

test("seasons tab: lines ascend; Kobe rookie season flagged, 2005-06 shows 35.4 ppg at age 28", () => {
  const lines = seasonLinesFor("bryanko01");
  assert.deepEqual(lines.map((l) => l.season), lines.map((l) => l.season).sort((a, b) => a - b));
  const model = buildPlayerDetailModel({ card: kobeCard, ovr: 97, account });
  const html = seasonsTabHtml(model, "zh");
  const block06 = seasonBlock(html, 2006);
  assert.match(block06, /2006 · LAL · SG · 28岁/);
  assert.match(block06, /35\.4/);
  assert.doesNotMatch(block06, /估算/, "Kobe's birth year is known: age is not estimated");
  assert.match(seasonBlock(html, 1997), /新秀赛季/);
});

test("seasons tab: pre-1974 steals/blocks/turnovers render as unknown, never 0 (Wilt 1960)", () => {
  // MUTATION CHECK: rendering null as 0 here breaks the unknown count
  // below. Verified by temporarily patching the stat cell to render 0
  // for null: this test then failed and the patch was reverted.
  const model = buildPlayerDetailModel({ bref: "chambwi01" });
  const html = seasonsTabHtml(model, "zh");
  const block = seasonBlock(html, 1960);
  assert.match(block, /1960 · /);
  assert.match(block, /37\.6/, "the recorded stats are still real numbers");
  assert.equal((block.match(/未知/g) || []).length, 3, "spg + bpg + tpg all unknown in 1960");
  assert.doesNotMatch(block, /<b>0<\/b>/, "no unrecorded stat is shown as 0");
});

test("seasons tab: 1974/1978 recording boundaries (Kareem 1975 vs 1978)", () => {
  const model = buildPlayerDetailModel({ bref: "abdulka01" });
  const html = seasonsTabHtml(model, "zh");
  const block75 = seasonBlock(html, 1975);
  assert.match(block75, /<b>1<\/b>/, "steals were recorded in 1975");
  assert.match(block75, /3\.3/, "blocks were recorded in 1975");
  assert.equal((block75.match(/未知/g) || []).length, 1, "only turnovers are unknown in 1975");
  const block78 = seasonBlock(html, 1978);
  assert.match(block78, /3\.4/, "turnovers were recorded from 1978");
  assert.equal((block78.match(/未知/g) || []).length, 0);
});

test("seasons tab: estimated age is marked, 1951 debut has no rookie flag (Groza)", () => {
  const model = buildPlayerDetailModel({ bref: "grozaal01" });
  const html = seasonsTabHtml(model, "zh");
  const block = seasonBlock(html, 1951);
  assert.match(block, /估算/);
  assert.doesNotMatch(block, /新秀赛季/, "career starts at the dataset's first season: rookie status unknowable");
});

// ---------------------------------------------------------------- honors tab

test("honors tab: honest unknown, no fabricated honor, career vs current-season honors kept separate", () => {
  const html = honorsTabHtml(buildPlayerDetailModel({ card: kobeCard, ovr: 97, account }), "zh");
  assert.match(html, /生涯荣誉/);
  assert.match(html, /暂无已核实的历史荣誉数据/);
  assert.match(html, /本赛季卡片荣誉/);
  assert.match(html, /本卡暂无游戏内荣誉记录/);
  assert.match(html, /2006 · Los Angeles Lakers · SG/);
  assert.doesNotMatch(html, /总冠军|MVP|全明星|获得|🏆|🥇/, "no honor is named, counted or claimed");
});

// ---------------------------------------------------------------- my card tab

test("my card tab: owned card shows stars, souls and skill chips", () => {
  const html = cardTabHtml(buildPlayerDetailModel({ card: kobeCard, ovr: 97, account }), "zh");
  assert.match(html, /★★★☆☆/);
  assert.match(html, /3\/5/);
  assert.match(html, /球魂/);
  assert.match(html, /7/);
  assert.match(html, /skill-chip/);
  assert.match(html, /2006 · Los Angeles Lakers · SG · OVR 97/);
});

test("my card tab: not-owned player says so honestly, with no stars or souls", () => {
  const html = cardTabHtml(buildPlayerDetailModel({ bref: "jordami01" }), "zh");
  assert.match(html, /尚未拥有该球员的卡片/);
  assert.doesNotMatch(html, /★|pd-stars/, "no star display without an owned card");
  assert.doesNotMatch(html, /球魂：\d/, "no souls count without an owned card");
});

// ---------------------------------------------------------------- whole page

test("detail page: four tabs, invalid tab falls back to bio, unknown bref is an honest empty state", () => {
  const model = buildPlayerDetailModel({ card: kobeCard, ovr: 97, account });
  const html = playerDetailHtml(model, "zh", "bogus");
  for (const label of ["生涯简介", "赛季履历", "荣誉高光", "我的卡片"]) assert.match(html, new RegExp(label));
  assert.match(html, /1997–2016/, "invalid tab falls back to the bio tab");
  assert.deepEqual(PLAYER_DETAIL_TABS, ["bio", "seasons", "honors", "card"]);
  assert.match(playerDetailHtml(buildPlayerDetailModel({ bref: "nobody00" }), "zh"), /找不到该球员的档案/);
  const en = playerDetailHtml(model, "en", "seasons");
  assert.match(en, /Bio/);
  assert.match(en, /Seasons/);
  assert.match(en, /Honors/);
  assert.match(en, /My Card/);
});
