// B432: corrupt-input review of js/ui/reborn/bubble.js + js/ui/bracketLinks.js + js/ui/coachDrawer.js.
// Valid inputs stay byte-identical; corrupt inputs fall back to each module's existing empty/null/closed
// shape and never fabricate a choice, a join, or a forced-open drawer.
import test from "node:test";
import assert from "node:assert/strict";
import { showAskBubble } from "../js/ui/reborn/bubble.js";
import { bracketPaths, drawBracketLinks, watchBracketLinks } from "../js/ui/bracketLinks.js";
import { createCoachDrawer, drawerState } from "../js/ui/coachDrawer.js";

const ctxFor = (options = ["drive", "pullup", "pass"]) => ({ options, offer: null, observation: { pick: "pass", clarity: "sharp" }, side: "offense", tier: "L1" });

function fakeDom() {
  const doc = { listeners: {}, body: { kids: [], appendChild(el) { this.kids.push(el); } }, activeElement: null };
  doc.addEventListener = (t, f) => { doc.listeners[t] = f; };
  doc.removeEventListener = (t) => { delete doc.listeners[t]; };
  doc.createElement = () => {
    const classes = new Set();
    const el = { innerHTML: "", vars: {}, handlers: {}, offsetWidth: 0 };
    el.style = { setProperty: (k, v) => { el.vars[k] = v; } };
    el.classList = { add: (...c) => c.forEach((x) => classes.add(x)), remove: (...c) => c.forEach((x) => classes.delete(x)), has: (x) => classes.has(x) };
    el.addEventListener = (t, f) => { el.handlers[t] = f; };
    el.remove = () => { doc.body.kids = doc.body.kids.filter((k) => k !== el); };
    el.contains = () => false;
    return el;
  };
  const timers = [];
  const clock = { timers, set: (fn, ms) => { timers.push({ fn, ms, live: true }); return timers.length - 1; }, clear: (id) => { if (timers[id]) timers[id].live = false; } };
  return { doc, clock };
}
const settled = (p) => Promise.race([p, new Promise((r) => setTimeout(() => r("HUNG"), 300))]);

test("anchor: valid bubble key answer, bracket paths and drawer state are unchanged", async () => {
  const { doc, clock } = fakeDom();
  const pace = { ignored: 1 };
  const p = showAskBubble({ context: ctxFor(), lang: "zh", pace, doc, setTimer: clock.set, clearTimer: clock.clear });
  doc.listeners.keydown({ key: "2", target: { tagName: "BODY" } });
  assert.equal(await p, "pullup");
  assert.equal(pace.ignored, 0);
  const items = [
    { id: "a", feeds: [], left: 0, right: 100, mid: 20, yours: true },
    { id: "b", feeds: [], left: 0, right: 100, mid: 80, yours: false },
    { id: "t", feeds: ["a", "b", "ghost"], left: 140, right: 240, mid: 50, yours: true },
  ];
  assert.deepEqual(bracketPaths(items), [
    { d: "M100 20H114V50H140", mine: true },
    { d: "M100 80H114V50H140", mine: false },
  ]);
  assert.deepEqual(drawerState({ paused: true }), { open: true, forced: true });
  assert.deepEqual(drawerState({}), { open: false, forced: false });
});

test("bubble: corrupt opts/context/options resolve null (unanswered), never reject, hang or render", async () => {
  const { doc, clock } = fakeDom();
  const base = { doc, setTimer: clock.set, clearTimer: clock.clear };
  assert.equal(await settled(showAskBubble(null)), null);
  assert.equal(await settled(showAskBubble({ ...base, context: null })), null);
  assert.equal(await settled(showAskBubble({ ...base, context: "drive" })), null);
  assert.equal(await settled(showAskBubble({ ...base, context: ctxFor("drive") })), null);
  assert.equal(await settled(showAskBubble({ ...base, context: ctxFor([]) })), null);
  assert.equal(await settled(showAskBubble({ ...base, context: ctxFor(["drive", 123, null]) })), null);
  assert.equal(await settled(showAskBubble({ ...base, context: ctxFor(['x" onclick="evil', "pass"]) })), null, "option id cannot break out of data-option");
  assert.equal(await settled(showAskBubble({ ...base, context: ctxFor(["drive", "drive"]) })), null);
  assert.equal(await settled(showAskBubble({ ...base, context: ctxFor(Array.from({ length: 500 }, (_, i) => `opt${i}`)) })), null, "unbounded option list is not rendered");
  const evil = {};
  Object.defineProperty(evil, "context", { get() { throw new Error("boom"); } });
  assert.equal(await settled(showAskBubble(evil)), null);
  assert.equal(doc.body.kids.length, 0, "nothing was mounted");
});

test("bubble: corrupt pace/timers/clock/doc cannot hang or reject the game", async () => {
  for (const pace of ["x", null, 42, Object.freeze({ ignored: 0 })]) {
    const { doc, clock } = fakeDom();
    const p = showAskBubble({ context: ctxFor(), pace, doc, setTimer: clock.set, clearTimer: clock.clear });
    clock.timers.filter((t) => t.live).at(-1).fn();
    assert.equal(await settled(p), null, `pace=${String(pace)} times out to null`);
    assert.equal(doc.body.kids.length, 0);
  }
  const a = fakeDom();
  const p1 = showAskBubble({ context: ctxFor(), doc: a.doc, setTimer: a.clock.set, clearTimer: () => { throw new Error("boom"); } });
  a.doc.listeners.keydown({ key: "1", target: { tagName: "BODY" } });
  assert.equal(await settled(p1), "drive", "a throwing clearTimer does not swallow the answer");
  const b = fakeDom();
  const p2 = showAskBubble({ context: ctxFor(), doc: b.doc, setTimer: "nope", clearTimer: null, now: "nope" });
  b.doc.listeners.keydown({ key: "1", target: { tagName: "BODY" } });
  assert.equal(await settled(p2), "drive", "non-function timer/clock fall back to the real ones");
  assert.equal(await settled(showAskBubble({ context: ctxFor(), doc: { body: {} } })), null, "doc without createElement is headless");
  assert.equal(await settled(showAskBubble({ context: ctxFor(), doc: { body: { appendChild() {} }, createElement: () => ({}) } })), null, "corrupt host element resolves null");
});

test("bubble: only an offered option can be answered; corrupt events do not throw", async () => {
  const { doc, clock } = fakeDom();
  let t = 1000;
  const p = showAskBubble({ context: ctxFor(), pace: { ignored: 0 }, doc, setTimer: clock.set, clearTimer: clock.clear, now: () => t });
  const host = doc.body.kids[0];
  t += 1000;
  host.handlers.click({ target: { closest: () => ({ dataset: { option: "notOffered" } }) } });
  assert.equal(doc.body.kids.length, 1, "a chip that was never offered is not an answer");
  host.handlers.click({ target: null });
  host.handlers.click(null);
  host.handlers.click({ target: { closest: () => ({}) } });
  doc.listeners.keydown(null);
  doc.listeners.keydown({ key: 1, target: { tagName: "BODY" } });
  assert.equal(doc.body.kids.length, 1, "corrupt events leave the bubble waiting");
  doc.listeners.keydown({ key: "3", target: { tagName: "BODY" } });
  assert.equal(await settled(p), "pass");
});

test("bracketPaths: corrupt items/coords/feeds fabricate no join and do not throw", () => {
  assert.deepEqual(bracketPaths(null), []);
  assert.deepEqual(bracketPaths("x"), []);
  assert.deepEqual(bracketPaths([null, 42, "a"]), []);
  const good = { id: "a", feeds: [], left: 0, right: 100, mid: 20, yours: true };
  const target = (over) => ({ id: "t", feeds: ["a"], left: 140, right: 240, mid: 50, yours: true, ...over });
  assert.deepEqual(bracketPaths([good, target({ left: "140" })]), [], "string coordinate is not coerced into a join");
  assert.deepEqual(bracketPaths([good, target({ mid: NaN })]), []);
  assert.deepEqual(bracketPaths([{ ...good, right: Infinity }, target({})]), []);
  assert.deepEqual(bracketPaths([{ ...good, mid: true }, target({})]), [], "boolean coordinate is not 1px");
  assert.deepEqual(bracketPaths([good, target({ feeds: "a" })]), [], "string feeds is not a feeder list");
  assert.deepEqual(bracketPaths([good, target({ feeds: [123, null, {}] })]), []);
  assert.equal(bracketPaths([{ ...good, yours: "false" }, target({})])[0].mine, false, '"false" does not light the road');
  assert.equal(bracketPaths([good, target({ feeds: ["a", "a", "t"] })]).length, 1, "duplicate and self feeds draw one join");
  assert.equal(bracketPaths([good, { ...good, mid: 999 }, target({})])[0].d, "M100 20H114V50H140", "duplicate id keeps the first card");
  const evil = { id: "e", feeds: [], left: 0, right: 10 };
  Object.defineProperty(evil, "mid", { get() { throw new Error("boom"); } });
  assert.deepEqual(bracketPaths([evil, target({ feeds: ["e"] })]), [], "throwing getter entry is skipped");
});

test("bracketPaths: scan is capped", () => {
  const items = Array.from({ length: 5000 }, (_, i) => ({ id: `g${i}`, feeds: i ? [`g${i - 1}`] : [], left: i * 10, right: i * 10 + 5, mid: i, yours: false }));
  assert.ok(bracketPaths(items).length <= 512, "item scan capped");
  const many = [{ id: "a", feeds: [], left: 0, right: 100, mid: 20, yours: false },
    { id: "t", feeds: Array.from({ length: 5000 }, () => "a"), left: 140, right: 240, mid: 50, yours: false }];
  assert.equal(bracketPaths(many).length, 1);
});

test("draw/watchBracketLinks: corrupt roots/trees do not throw or block other trees", () => {
  drawBracketLinks(null);
  drawBracketLinks({});
  watchBracketLinks(null);
  watchBracketLinks({});
  let touched = 0;
  const closed = { querySelector: () => { touched++; return null; }, querySelectorAll: () => [], getBoundingClientRect: () => ({}), clientWidth: 0 };
  watchBracketLinks({ querySelectorAll: () => [{}, closed] });
  assert.equal(touched, 1, "a corrupt tree does not stop the next one");
});

test("coachDrawer: only real true opens/forces; corrupt deps do not throw", () => {
  assert.deepEqual(drawerState(null), { open: false, forced: false });
  assert.deepEqual(drawerState({ paused: "false" }), { open: false, forced: false });
  assert.deepEqual(drawerState({ userOpen: 1 }), { open: false, forced: false });
  const evil = {};
  Object.defineProperty(evil, "paused", { get() { throw new Error("boom"); } });
  assert.deepEqual(drawerState(evil), { open: false, forced: false });

  const d0 = createCoachDrawer(null);
  d0.setPaused("false");
  assert.equal(d0.isOpen(), false, '"false" does not force the drawer open');
  d0.setPaused(true);
  assert.equal(d0.isOpen(), true);

  const d1 = createCoachDrawer({ panel: {}, button: "x", getLang: "en" });
  d1.toggle();
  assert.equal(d1.isOpen(), true, "corrupt panel/button/getLang still leave a working state machine");

  const classes = new Set();
  const panel = { classList: { toggle: (c, on) => (on ? classes.add(c) : classes.delete(c)), contains: (c) => classes.has(c) } };
  const button = { textContent: "", attrs: {}, setAttribute(k, v) { this.attrs[k] = v; }, addEventListener() {} };
  const d2 = createCoachDrawer({ panel, button, getLang: () => { throw new Error("boom"); } });
  assert.equal(button.textContent, "教练席 ▾", "throwing getLang falls back to zh");
  d2.setPaused(true);
  assert.equal(panel.classList.contains("coach-open"), true);
  assert.equal(button.textContent, "教练席 ▴");
});
