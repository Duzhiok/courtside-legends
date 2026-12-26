// B436: corrupt-input review of js/ui/bracketTree.js + js/ui/timeTravel/choices.js + js/ui/reborn/avatarChip.js.
// Valid input stays byte-identical; corrupt input falls back to each module's existing
// empty/default shape and never fabricates text, labels, numbers, or state.
import test from "node:test";
import assert from "node:assert/strict";
import { bracketTreeHtml, pathHtml } from "../js/ui/bracketTree.js";
import { choiceDeckHtml, confirmBarHtml, mountDeck } from "../js/ui/timeTravel/choices.js";
import { createAvatarChips } from "../js/ui/reborn/avatarChip.js";

const evil = { toString: () => "<img src=x onerror=alert(1)>" };
const thrower = (key) => Object.defineProperty({}, key, { enumerable: true, get() { throw new Error("boom"); } });
const tick = () => new Promise((resolve) => setImmediate(resolve));

function fakeChipRoot(classes = ["reborn-report"]) {
  const make = (tag) => ({
    tag, className: "", children: [], attrs: {}, isConnected: true, alt: "", src: "",
    setAttribute(k, v) { this.attrs[k] = v; },
    append(child) { this.children.push(child); },
    prepend(child) { this.children.unshift(child); },
  });
  const doc = { createElement: make };
  const sections = classes.map((cls) => Object.assign(make("section"), { cls, ownerDocument: doc }));
  return { ownerDocument: doc, sections, querySelectorAll: (s) => sections.filter((x) => `.${x.cls}` === s) };
}

test("anchor: valid input renders exactly as before", async () => {
  const tree = bracketTreeHtml({
    rounds: [{ name: "Final", games: [{ id: "f", feeds: ["s1", "s2"], group: "East", a: "A", b: "B", winner: "A", score: "101-92", yours: true, next: true }] }],
    youId: "A", label: (id) => `Team ${id}`, lang: "en",
  });
  assert.match(tree, /bt bt-linked/);
  assert.match(tree, /<li class="bt-game is-yours is-next" data-id="f" data-feeds="s1,s2" aria-current="step">/);
  assert.match(tree, /is-winner is-you"><span class="bt-name">Team A<\/span><b class="bt-pts">101<\/b>/);
  assert.match(pathHtml({ steps: [{ name: "Final", state: "won", score: "101–92" }], lang: "en" }), /is-won"><small>Final<\/small><b>W 101–92<\/b>/);
  assert.match(choiceDeckHtml([{ id: "a", label: "Go", description: "d", effects: { trust: 3 } }], { attr: "data-event-choice", lang: "en" }), /data-event-choice="a"[\s\S]*<strong>Go<\/strong>/);
  assert.match(confirmBarHtml("en", { confirmLabel: "Lock it" }), />Lock it<\/button>/);
  const root = fakeChipRoot();
  assert.equal(createAvatarChips({ capture: async () => "data:image/jpeg;base64,AAA" }).decorate(root, { skin: "warm" }), 1);
  await tick();
  assert.equal(root.sections[0].children[0].children[0].src, "data:image/jpeg;base64,AAA");
});

test("bracketTree: non-record input, corrupt rounds/games and throwing getters degrade, never throw", () => {
  for (const bad of [null, undefined, "x", 42, []]) {
    assert.match(bracketTreeHtml(bad), /class="bt" role="group"/, "empty tree shape");
    assert.equal(pathHtml(bad), "");
  }
  assert.match(bracketTreeHtml({ rounds: "x" }), /class="bt"/);
  const h = bracketTreeHtml({ rounds: [null, { name: evil, games: [null, "x", { a: "A", b: "B" }] }, thrower("name"), { name: "R2", games: "nope" }], lang: "en" });
  assert.equal((h.match(/class="bt-round"/g) || []).length, 3, "corrupt round dropped, the rest render");
  assert.equal((h.match(/<li class="bt-game/g) || []).length, 1);
  assert.ok(!h.includes("onerror"), "coerced round name never printed");
  assert.match(bracketTreeHtml({ rounds: [{ name: "R", games: [{ a: "A", b: null }] }], label: "not-a-function", lang: "en" }), /bt-name">A</, "corrupt label falls back to the id");
  assert.match(bracketTreeHtml({ rounds: [{ name: "R", games: [{ a: "A", b: null }] }], label: () => { throw new Error("x"); }, lang: "en" }), /bt-name">A</);
  assert.match(bracketTreeHtml({ rounds: [{ name: "R", games: [{ a: "A", b: null }] }], label: () => evil, lang: "en" }), /bt-name">A</, "non-string label result falls back to the id");
});

test("bracketTree: coerced ids/scores/flags never fabricate a team, score, winner or next game", () => {
  const h = bracketTreeHtml({
    rounds: [{ name: "R", games: [{
      id: evil, feeds: "ab", group: evil, a: false, b: 0, winner: "false",
      score: { toString: () => "101-92" }, yours: "false", next: "false",
    }, {
      id: "g2", feeds: ["s1", evil, 7, ""], a: "A", b: "B", winner: evil, score: Symbol("s"), yours: 1, next: 1,
    }] }],
    youId: evil, label: String, lang: "en",
  });
  assert.equal((h.match(/bt-tbd/g) || []).length, 2, "non-string sides are TBD, not fabricated teams");
  assert.ok(!h.includes("bt-pts"), "coerced score never printed");
  assert.ok(!h.includes("is-winner") && !h.includes("is-loser") && !h.includes("is-you"));
  assert.ok(!h.includes("is-yours") && !h.includes("is-next") && !h.includes("aria-current"), '"false"/1 never fabricate yours/next');
  assert.ok(!h.includes("onerror") && !h.includes("data-id=\"&lt;"), "coerced game id omitted");
  assert.match(h, /data-id="g2" data-feeds="s1"/, "only real string feeds survive");
  assert.ok(!h.includes("bt-linked") === false, "a real feed still links");
});

test("pathHtml: unknown/prototype states and corrupt steps drop instead of throwing or fabricating", () => {
  assert.equal(pathHtml({ steps: "won" }), "");
  assert.equal(pathHtml({ steps: [null, { name: "F", state: "bogus" }, { name: "F", state: "constructor", score: "1-2" }, { name: "F", state: "toString" }] }), "");
  const h = pathHtml({ steps: [{ name: evil, state: "won", score: evil }, thrower("state"), { name: "Final", state: "next", score: 42 }], lang: "en" });
  assert.equal((h.match(/class="bt-step/g) || []).length, 2);
  assert.match(h, /is-won"><small><\/small><b>W<\/b>/, "coerced name/score omitted, state kept");
  assert.ok(!h.includes("onerror"));
  const many = pathHtml({ steps: Array.from({ length: 5000 }, () => ({ name: "R", state: "todo" })) });
  assert.ok((many.match(/class="bt-step/g) || []).length <= 64, "step scan capped");
});

test("choices: corrupt deck/attr/choice never injects or fabricates a selectable card", () => {
  assert.equal(choiceDeckHtml(null, { attr: "data-x" }), "");
  assert.equal(choiceDeckHtml("abc", { attr: "data-x" }), "");
  assert.equal(choiceDeckHtml([{ id: "a", label: "L" }], null).includes("onclick"), false);
  const injected = choiceDeckHtml([{ id: "a", label: "L", description: "d" }], { attr: 'data-x" onclick="evil' });
  assert.ok(!injected.includes("onclick"), "attr is never interpolated raw");
  const h = choiceDeckHtml([
    null, { id: evil, label: "X" }, { id: "", label: "X" }, thrower("id"),
    { id: "ok", label: 123, description: true, effects: "nope" },
  ], { attr: "data-event-choice", lang: "en" });
  assert.equal((h.match(/tt-choice"/g) || []).length, 1, "only the card with a real id renders");
  assert.match(h, /data-event-choice="ok"/);
  assert.ok(!h.includes("123") && !h.includes(">true<") && !h.includes("onerror"), "coerced label/description omitted");
  const many = choiceDeckHtml(Array.from({ length: 5000 }, (_, i) => ({ id: `c${i}`, label: "L" })), { attr: "data-x" });
  assert.ok((many.match(/tt-choice"/g) || []).length <= 100, "deck scan capped");
});

test("choices: confirm bar and mountDeck tolerate corrupt opts/DOM/callbacks", async () => {
  assert.match(confirmBarHtml("en", null), /Lock it in/);
  assert.match(confirmBarHtml("en", { confirmLabel: evil }), /Lock it in/, "coerced label falls back to the default");
  assert.match(confirmBarHtml("en", thrower("confirmLabel")), /Lock it in/);
  assert.equal(mountDeck(null, {}), undefined);
  assert.equal(mountDeck({ querySelector: () => null }, null), undefined);
  assert.equal(mountDeck({ querySelector: () => { throw new Error("x"); } }, { idOf: () => "a", labelOf: () => "A", confirmText: () => "?", onConfirm: () => {} }), undefined);
  // A deck whose callbacks/DOM pieces are corrupt: clicks neither throw nor reject, busy always clears.
  const item = { disabled: false, classList: { toggle() {} }, setAttribute() {} };
  const text = { textContent: "" };
  const buttons = [{ disabled: false }, { disabled: false }];
  const deck = { dataset: {}, querySelectorAll: () => [item], contains: () => true };
  const bar = { hidden: true, querySelector: () => text, querySelectorAll: () => buttons };
  const scope = { querySelector: (s) => (s === ".tt-deck" ? deck : bar) };
  mountDeck(scope, {
    itemSelector: 42,
    idOf: () => { throw new Error("id boom"); },
    labelOf: () => evil,
    confirmText: () => 42,
    onConfirm: async () => {},
  });
  deck.onclick(null);
  deck.onclick({ target: {} });
  deck.onclick({ target: { closest: () => item } });
  assert.equal(bar.hidden, false);
  assert.equal(text.textContent, "", "coerced confirm text never printed");
  await bar.onclick({ target: { closest: () => ({ dataset: { act: "confirm" } }) } });
  assert.equal(deck.dataset.busy, undefined, "busy cleared after a throwing idOf");
  assert.ok(buttons.every((b) => b.disabled === false));
});

test("avatarChip: corrupt opts/capture/look/root degrade to no chip, never throw or fabricate", async () => {
  const root = fakeChipRoot();
  assert.equal(createAvatarChips(null).decorate(root, { skin: "warm" }), 1, "explicit corrupt opts place only the empty chip shell, never the real renderer");
  assert.equal(createAvatarChips({ capture: "x" }).decorate(root, { skin: "warm" }), 1, "chip shell still placed");
  await tick();
  assert.equal(root.sections[0].children[0].children.length, 0, "non-function capture fills nothing");
  const syncThrow = createAvatarChips({ capture: () => { throw new Error("sync"); } });
  assert.equal(syncThrow.decorate(fakeChipRoot(), { skin: "warm" }), 1);
  await tick();
  for (const look of ["false", 42, ["warm"], (() => { const o = {}; o.self = o; return o; })(), { n: 1n }, thrower("skin")]) {
    assert.equal(createAvatarChips({ capture: async () => "data:image/jpeg;base64,AAA" }).decorate(fakeChipRoot(), look), 0, "corrupt look gets no chip");
  }
  for (const badRoot of [null, "false", 42, {}, { querySelectorAll: () => { throw new Error("x"); } }, { ownerDocument: {}, querySelectorAll: () => [] }]) {
    assert.equal(createAvatarChips({ capture: async () => "data:image/jpeg;base64,AAA" }).decorate(badRoot, { skin: "warm" }), 0);
  }
});

test("avatarChip: only a real bounded data-image portrait is cached and shown", async () => {
  for (const url of ["https://evil.example/x.png", "javascript:alert(1)", 42, evil, `data:image/jpeg;base64,${"A".repeat(50000)}`]) {
    const root = fakeChipRoot();
    createAvatarChips({ capture: async () => url }).decorate(root, { skin: "warm" });
    await tick();
    assert.equal(root.sections[0].children[0].children.length, 0, `corrupt portrait ${String(url).slice(0, 30)} never shown`);
  }
  // Cache is bounded: many distinct looks do not grow it without limit (oldest redrawn).
  let drawn = 0;
  const chips = createAvatarChips({ capture: async () => { drawn += 1; return "data:image/jpeg;base64,AAA"; } });
  for (let i = 0; i < 40; i += 1) { chips.decorate(fakeChipRoot(), { skin: `s${i}` }); await tick(); }
  assert.equal(drawn, 40);
  chips.decorate(fakeChipRoot(), { skin: "s39" });
  await tick();
  assert.equal(drawn, 40, "recent portrait still cached");
  chips.decorate(fakeChipRoot(), { skin: "s0" });
  await tick();
  assert.equal(drawn, 41, "oldest portrait was evicted, not kept forever");
});
