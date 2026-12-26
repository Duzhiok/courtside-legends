// B423: corrupt-input guards for photoBlocklist + pregameCard + confirmModal.
// Valid input is unchanged; corrupt input falls back to the existing
// not-a-portrait / no-card / refused-or-default-label shape and never
// fabricates a portrait verdict, a goal row, or a consent.
import test from "node:test";
import assert from "node:assert/strict";
import { NOT_A_PORTRAIT, isPortrait } from "../js/data/photoBlocklist.js";
import { pregameCardHtml } from "../js/ui/pregameCard.js";
import { confirmAction } from "../js/ui/confirmModal.js";

function fakeDom() {
  const els = {};
  const mk = () => ({ textContent: "", hidden: false, onclick: null, focus() {} });
  const dialog = {
    open: false,
    listeners: new Map(),
    showModal() {
      if (this.open) throw new Error("InvalidStateError");
      this.open = true;
    },
    close() { this.open = false; },
    addEventListener(type, fn) {
      const list = this.listeners.get(type) || [];
      list.push(fn);
      this.listeners.set(type, list);
    },
    removeEventListener(type, fn) {
      const list = this.listeners.get(type) || [];
      this.listeners.set(type, list.filter((x) => x !== fn));
    },
    fire(type) {
      for (const fn of [...(this.listeners.get(type) || [])]) fn();
    },
  };
  els["#app-confirm-dialog"] = dialog;
  els["#app-confirm-title"] = mk();
  els["#app-confirm-message"] = mk();
  els["#app-confirm-accept"] = mk();
  els["#app-confirm-cancel"] = mk();
  return { els, dialog };
}

async function withDom(dom, win, fn) {
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  if (dom === undefined) delete globalThis.document;
  else globalThis.document = dom;
  if (win === undefined) delete globalThis.window;
  else globalThis.window = win;
  try {
    return await fn();
  } finally {
    if (prevDoc === undefined) delete globalThis.document;
    else globalThis.document = prevDoc;
    if (prevWin === undefined) delete globalThis.window;
    else globalThis.window = prevWin;
  }
}

const domOf = ({ els }) => ({ querySelector: (sel) => els[sel] ?? null });
const quietWin = () => ({ alert() {}, confirm: () => true });

test("B423 anchor: valid portrait verdicts, pregame card and confirm accept are unchanged", async () => {
  assert.equal(isPortrait("https://example.com/headshot.jpg"), true);
  assert.equal(isPortrait("https://example.com/Cultural_Centre_bus_station.jpg"), false);
  assert.equal(isPortrait("https://example.com/Cultural%5FCentre%5Fbus%5Fstation.jpg"), false);
  assert.equal(isPortrait("https://example.com/%E0%A4%A.jpg"), true);
  assert.equal(isPortrait(""), false);
  const html = pregameCardHtml(Object.freeze({
    goals: Object.freeze([{ id: "margin", n: 10 }, { id: "assists", n: 35 }]),
    lang: "en",
  }));
  assert.match(html, /Win by 10\+/);
  assert.match(html, /35 team assists/);
  const dom = fakeDom();
  await withDom(domOf(dom), quietWin(), async () => {
    const p = confirmAction("proceed?", { title: "T", acceptLabel: "Go", cancelLabel: "Back" });
    assert.equal(dom.dialog.open, true);
    assert.equal(dom.els["#app-confirm-title"].textContent, "T");
    assert.equal(dom.els["#app-confirm-message"].textContent, "proceed?");
    assert.equal(dom.els["#app-confirm-cancel"].hidden, false);
    dom.els["#app-confirm-accept"].onclick();
    assert.equal(await p, true);
    assert.equal(dom.dialog.open, false);
  });
});

test("B423: isPortrait only trusts a real string; the blocklist cannot be mutated away", () => {
  const corrupt = [
    123, true, {}, [], ["https://example.com/headshot.jpg"],
    { toString: () => "https://example.com/headshot.jpg" },
    { toString() { throw new Error("boom"); } },
    Symbol("url"), new String("https://example.com/headshot.jpg"),
    null, undefined, Number.NaN, Number.POSITIVE_INFINITY,
  ];
  for (const url of corrupt) assert.equal(isPortrait(url), false, String(typeof url));
  assert.equal(Object.isFrozen(NOT_A_PORTRAIT), true);
});

test("B423: pregameCard survives a lying/throwing goals length and caps the scan", () => {
  const throwing = new Proxy([{ id: "margin", n: 10 }], {
    get(target, key) {
      if (key === "length") throw new Error("len");
      return target[key];
    },
  });
  assert.equal(pregameCardHtml({ goals: throwing }), "");
  const lying = new Proxy([{ id: "margin", n: 10 }], {
    get(target, key) {
      if (key === "length") return "1";
      return target[key];
    },
  });
  assert.equal(pregameCardHtml({ goals: lying }), "");
  const huge = new Array(5000);
  huge[4999] = { id: "margin", n: 10 };
  assert.equal(pregameCardHtml({ goals: huge }), "");
  const near = new Array(50);
  near[49] = { id: "margin", n: 10 };
  assert.match(pregameCardHtml({ goals: near }), /赢下 10 分以上/);
  assert.equal(pregameCardHtml({ goals: [{ id: "constructor", n: 1 }, { id: "__proto__", n: 1 }] }), "");
});

test("B423: confirmAction corrupt options/labels fall back to defaults, notice must be real true", async () => {
  for (const options of [null, [], "yes", 42, { get title() { throw new Error("t"); } }]) {
    const dom = fakeDom();
    await withDom(domOf(dom), quietWin(), async () => {
      const p = confirmAction("proceed?", options);
      assert.equal(dom.dialog.open, true);
      assert.equal(typeof dom.els["#app-confirm-title"].textContent, "string");
      assert.notEqual(dom.els["#app-confirm-title"].textContent, "");
      dom.els["#app-confirm-cancel"].onclick();
      assert.equal(await p, false);
    });
  }
  const dom = fakeDom();
  await withDom(domOf(dom), quietWin(), async () => {
    const p = confirmAction("proceed?", {
      title: 123,
      acceptLabel: { toString: () => "Forged" },
      cancelLabel: Symbol("cancel"),
      notice: "false",
    });
    assert.notEqual(dom.els["#app-confirm-title"].textContent, 123);
    assert.notEqual(dom.els["#app-confirm-accept"].textContent, "Forged");
    assert.equal(typeof dom.els["#app-confirm-cancel"].textContent, "string");
    assert.equal(dom.els["#app-confirm-cancel"].hidden, false);
    dom.dialog.fire("cancel");
    assert.equal(await p, false);
  });
});

test("B423: a non-string confirm message is refused, never shown as fabricated text", async () => {
  for (const message of [123, {}, Symbol("m"), null, undefined, { toString: () => "Forged?" }]) {
    const dom = fakeDom();
    let alerted = null;
    const win = { alert: (m) => { alerted = m; }, confirm: () => true };
    await withDom(domOf(dom), win, async () => {
      assert.equal(await confirmAction(message), false);
      assert.equal(await confirmAction(message, { notice: true }), false);
      assert.equal(dom.dialog.open, false);
      assert.equal(alerted, null);
    });
  }
});

test("B423: an overlapping confirm supersedes cleanly instead of throwing or hanging", async () => {
  const dom = fakeDom();
  await withDom(domOf(dom), quietWin(), async () => {
    const first = confirmAction("first?");
    const second = confirmAction("second?");
    assert.equal(await first, false);
    assert.equal(dom.dialog.open, true);
    assert.equal(dom.els["#app-confirm-message"].textContent, "second?");
    dom.els["#app-confirm-accept"].onclick();
    assert.equal(await second, true);
    assert.equal(dom.dialog.open, false);

    const third = confirmAction("third?");
    const fourth = confirmAction("fourth?");
    assert.equal(await third, false);
    dom.dialog.fire("cancel");
    assert.equal(await fourth, false);
    assert.equal(dom.dialog.open, false);
  });
});

test("B423: missing/throwing DOM falls back or refuses; showModal/focus failures never hang", async () => {
  await withDom(undefined, undefined, async () => {
    assert.equal(await confirmAction("proceed?"), false);
  });
  const throwingDoc = { querySelector() { throw new Error("dom"); } };
  await withDom(throwingDoc, { alert() {}, confirm: () => false }, async () => {
    assert.equal(await confirmAction("proceed?"), false);
  });
  await withDom(throwingDoc, { alert() {}, confirm: () => { throw new Error("native"); } }, async () => {
    assert.equal(await confirmAction("proceed?"), false);
  });
  const dom = fakeDom();
  dom.dialog.open = true; // opened by something else: showModal would throw
  await withDom(domOf(dom), quietWin(), async () => {
    assert.equal(await confirmAction("proceed?"), false);
  });
  const dom2 = fakeDom();
  dom2.els["#app-confirm-accept"].focus = () => { throw new Error("focus"); };
  await withDom(domOf(dom2), quietWin(), async () => {
    const p = confirmAction("proceed?");
    dom2.els["#app-confirm-accept"].onclick();
    assert.equal(await p, true);
  });
});
