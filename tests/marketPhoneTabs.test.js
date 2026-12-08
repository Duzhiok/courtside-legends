// B231: the phone market's categories. The behaviour is proven in a real browser (scripts/qa/market-phone-tabs.mjs); this pins what a browser run would only
// catch late: the pure counting, and that the three places that must agree (the markup, the CSS filter, the module) do.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { TABS, tabCounts, cleanTab } from "../js/ui/marketPhoneTabs.js";

const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const css = readFileSync(new URL("../css/marketPhone.css", import.meta.url), "utf8");

/** A shelf stand-in: only what tabCounts reads. `:scope > sel` counts the direct children that carry the class. */
const shelf = (kinds) => ({ querySelectorAll: (q) => kinds.filter((k) => `:scope > .${k}` === q) });

test("tabCounts counts each kind of card by the class it already has", () => {
  const list = shelf(["market-row", "market-row", "market-row", "career-coach-card", "career-skill-card", "career-skill-card"]);
  assert.deepEqual(tabCounts(list), { players: 3, coaches: 1, skills: 2 });
});

test("tabCounts on a missing or empty shelf is zeros, never a throw", () => {
  assert.deepEqual(tabCounts(null), { players: 0, coaches: 0, skills: 0 });
  assert.deepEqual(tabCounts(shelf([])), { players: 0, coaches: 0, skills: 0 });
});

test("cleanTab accepts the known tabs and falls back to players for anything else", () => {
  for (const t of TABS) assert.equal(cleanTab(t), t);
  for (const bad of [undefined, null, "", "Coaches", "__proto__", 3, {}]) assert.equal(cleanTab(bad), "players");
});

test("the markup, the module and the CSS filter name the same tabs", () => {
  const inHtml = [...html.matchAll(/class="market-tab"[^>]*data-market-tab="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(inHtml, TABS, "index.html tabs match TABS, in order");
  for (const t of TABS.filter((x) => x !== "players")) assert.ok(css.includes(`[data-market-tab="${t}"]`), `the CSS filters the ${t} tab`);
});

test("every phone rule is gated to the career market, so the two-player market keeps its own layout", () => {
  const phone = css.slice(css.indexOf("@media (max-width: 560px)"));
  const gate = "#screen-market.active:has(#career-coach-panel:not([hidden]))";
  const slice3 = phone.slice(phone.indexOf("Slice 3."));
  const selectors = slice3.split("\n").filter((l) => /\{/.test(l) && !/^\s*\/\*/.test(l)).map((l) => l.trim());
  assert.ok(selectors.length > 20);
  const ungated = selectors.filter((l) => !l.includes(gate));
  assert.deepEqual(ungated, [], "no slice-3 rule may apply outside the career market");
});

test("the phone controls do not exist on a desktop", () => {
  const base = css.slice(0, css.indexOf("@media"));
  for (const id of ["#market-phone-tabs", "#market-tab-empty", "#btn-market-roster-toggle", "#btn-market-premium-toggle"]) assert.ok(base.includes(id), `${id} is display:none by default`);
});

test("the rules paragraph of premium recruiting is moved, never removed", () => {
  assert.match(css, /#premium-market > p\.tiny \{ order: 9; \}/);
  assert.ok(!/#premium-market[^{]*p\.tiny[^{]*\{[^}]*display: none/.test(css), "nothing hides the rules text");
});
