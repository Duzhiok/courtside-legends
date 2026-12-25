import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { setLang, getLang, L, TL, SKILL_EN, applyStaticLang } from "../js/i18n.js";

// B348: trivially-safe subset of B347's recorded unrepaired findings ②-⑤.
// Corrupt inputs fall back to existing default/empty shapes; valid inputs
// stay byte-identical (anchor assertions inline).

const watchdog = readFileSync(new URL("../js/bootWatchdog.js", import.meta.url), "utf8");
const preload = readFileSync(new URL("../js/rosterPreload.js", import.meta.url), "utf8");
const fontCss = readFileSync(new URL("../js/fontCss.js", import.meta.url), "utf8");

function watchdogHarness() {
  const elements = {};
  const el = (id) => (elements[id] ??= { id, hidden: false, innerHTML: "", textContent: "", style: {}, onclick: null });
  el("load-status").textContent = "启动脚本中…";
  el("load-bar").style.width = "0%";
  el("load-watchdog").hidden = true;
  const listeners = {};
  const sandbox = {
    Date: { now: () => 0 },
    setTimeout: () => 1,
    document: { getElementById: el },
    window: { __rosterBootOk: false, addEventListener: (t, fn) => (listeners[t] ??= []).push(fn) },
    localStorage: { removeItem() {} },
    location: { reload() {} },
  };
  vm.createContext(sandbox);
  vm.runInContext(watchdog, sandbox);
  return { el, listeners };
}

test("B348 ②: error handler never writes the progress-signal status (tip carries the message)", () => {
  const h = watchdogHarness();
  h.listeners.error[0]({ message: "boom" });
  assert.equal(h.el("load-status").textContent, "启动脚本中…", "status is the progress signal; writing it hides the refresh tip");
  assert.match(h.el("load-watchdog").innerHTML, /脚本错误：boom/);
  assert.equal(h.el("load-watchdog").hidden, false);
  assert.equal(typeof h.el("btn-force-reload").onclick, "function");
});

test("B348 ②: unhandledrejection shows the refresh tip and survives Symbol / throwing reasons", () => {
  const h = watchdogHarness();
  assert.doesNotThrow(() => h.listeners.unhandledrejection[0]({ reason: Symbol("x") }));
  assert.equal(h.el("load-status").textContent, "启动脚本中…");
  assert.equal(h.el("load-watchdog").hidden, false, "rejection must offer the refresh tip, not only a status line");
  assert.match(h.el("load-watchdog").innerHTML, /加载失败/);
  const evil = { get message() { throw new Error("nope"); } };
  assert.doesNotThrow(() => h.listeners.unhandledrejection[0]({ reason: evil }));
  assert.doesNotThrow(() => h.listeners.error[0]({ message: Symbol("y") }));
  // anchor: a normal rejection message still surfaces
  h.listeners.unhandledrejection[0]({ reason: new Error("net down") });
  assert.match(h.el("load-watchdog").innerHTML, /加载失败：net down/);
});

function fakeDom(nodes, attrs = []) {
  const parent = { tagName: "DIV", closest: () => null };
  for (const n of nodes) n.parentElement = parent;
  globalThis.NodeFilter = { SHOW_TEXT: 4 };
  globalThis.document = {
    documentElement: {},
    createTreeWalker: () => {
      let i = -1;
      return { currentNode: null, nextNode() { i += 1; this.currentNode = nodes[i] ?? null; return this.currentNode; } };
    },
  };
  return { querySelectorAll: () => attrs };
}

test("B348 ③: applyStaticLang tolerates corrupt roots instead of throwing mid-walk", () => {
  setLang("en");
  try {
    assert.doesNotThrow(() => applyStaticLang({}));
    assert.doesNotThrow(() => applyStaticLang(123));
    assert.doesNotThrow(() => applyStaticLang("x"));
    // root whose querySelectorAll throws / returns non-iterable
    const node = { nodeValue: "中投" };
    const root = fakeDom([node]);
    root.querySelectorAll = () => { throw new Error("bad root"); };
    assert.doesNotThrow(() => applyStaticLang(root));
    assert.equal(node.nodeValue, "MID", "text pass still applied before the attr pass fails");
    // node whose parent has no closest()
    const node2 = { nodeValue: "三分" };
    const root2 = fakeDom([node2]);
    node2.parentElement = { tagName: "DIV" };
    assert.doesNotThrow(() => applyStaticLang(root2));
  } finally {
    setLang("zh");
    delete globalThis.document;
    delete globalThis.NodeFilter;
  }
});

test("B348 ③: a legitimately rewritten node is re-baselined, not overwritten by the stale original", () => {
  const node = { nodeValue: "中投" };
  const root = fakeDom([node]);
  try {
    setLang("en");
    applyStaticLang(root);
    assert.equal(node.nodeValue, "MID");
    node.nodeValue = "三分"; // dynamic code rewrites the chrome text
    applyStaticLang(root);
    assert.equal(node.nodeValue, "Three", "new text must win over the stale original");
    setLang("zh");
    applyStaticLang(root);
    assert.equal(node.nodeValue, "三分", "restore returns the new original");
    // anchor: untouched node still round-trips
    setLang("en");
    applyStaticLang(root);
    assert.equal(node.nodeValue, "Three");
  } finally {
    setLang("zh");
    delete globalThis.document;
    delete globalThis.NodeFilter;
  }
});

test("B348 ③: SKILL_EN prototype keys read undefined; setLang corrupt value keeps the preference; L/TL fall back to zh", () => {
  assert.equal(SKILL_EN.constructor, undefined);
  assert.equal(SKILL_EN.toString, undefined);
  assert.equal(SKILL_EN.__proto__, undefined);
  assert.equal(SKILL_EN.death_wrap, "Death Wrap", "anchor: real entries unchanged");
  setLang("en");
  try {
    assert.equal(setLang("EN"), "en", "corrupt lang must not clobber the en preference");
    assert.equal(setLang(null), "en");
    assert.equal(getLang(), "en");
    assert.equal(L("中投"), "中投", "missing en falls back to zh, not undefined");
    assert.equal(L("中投", "MID"), "MID", "anchor");
    assert.equal(TL("en", "中投"), "中投");
  } finally {
    setLang("zh");
  }
  assert.equal(setLang("zh"), "zh", "anchor: valid setLang still works");
});

function preloadHarness({ marker = null, head = true, existing = false } = {}) {
  const appended = [];
  const sandbox = {
    localStorage: { getItem: () => marker },
    document: {
      head: head ? { appendChild: (l) => appended.push(l) } : null,
      createElement: () => ({}),
      querySelector: () => (existing ? {} : null),
    },
  };
  vm.createContext(sandbox);
  vm.runInContext(preload, sandbox);
  return appended;
}

test("B348 ④: rosterPreload dedupes an existing preload link and tolerates a null head", () => {
  assert.equal(preloadHarness().length, 1, "anchor: first-time visitor still preloads");
  assert.equal(preloadHarness({ existing: true }).length, 0, "duplicate include must not append a second link");
  assert.equal(preloadHarness({ marker: "v1|x" }).length, 0, "anchor: returning visitor still skips");
  assert.doesNotThrow(() => preloadHarness({ head: false }));
});

test("B348 ⑤: fontCss survives a throwing getElementById and still switches the link on", () => {
  const link = { media: "print" };
  const ok = { document: { getElementById: () => link } };
  vm.createContext(ok);
  vm.runInContext(fontCss, ok);
  assert.equal(link.media, "all", "anchor");
  const bad = { document: { getElementById: () => { throw new Error("dom gone"); } } };
  vm.createContext(bad);
  assert.doesNotThrow(() => vm.runInContext(fontCss, bad));
});
