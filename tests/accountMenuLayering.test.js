/**
 * Regression: the compact home banner painted over the open account/login menu.
 *
 * The profile popover's own z-index cannot rescue it: arena.css gives .topbar a
 * backdrop-filter, which makes the whole bar a stacking context, while the later
 * .home-banner is isolated. The bar therefore needs an explicit layer above page
 * content. It stays below overlay dialogs (40), the fixed tab bar (50), and toasts (60).
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const homeCss = readFileSync(new URL("../css/home.css", import.meta.url), "utf8");
const arenaCss = readFileSync(new URL("../css/arena.css", import.meta.url), "utf8");
const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");

function ruleBody(css, selector) {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = css.match(new RegExp(`(?:^|\\n)${escaped}\\s*\\{([^}]*)\\}`));
  assert.ok(match, `${selector} rule must exist`);
  return match[1];
}

test("account menu layer sits above the quick-play banner but below dialogs and toasts", () => {
  const topbar = ruleBody(homeCss, ".topbar");
  assert.match(topbar, /position:\s*relative\s*;/, "topbar must establish its layer explicitly");
  const z = topbar.match(/z-index:\s*(\d+)\s*;/);
  assert.ok(z, "topbar must declare a z-index for its account popover");
  assert.ok(Number(z[1]) > 0, "topbar layer must beat later isolated page content");
  assert.ok(Number(z[1]) < 40, "topbar must stay below overlay dialogs");

  assert.match(ruleBody(homeCss, ".profile-panel"), /position:\s*absolute\s*;/);
  assert.match(arenaCss, /body:has\(\.screen\.arena\.active\) \.topbar\s*\{[^}]*backdrop-filter:/s,
    "the stacking-context trigger this regression guards must remain visible in arena.css");
  assert.match(ruleBody(homeCss, ".home-banner"), /isolation:\s*isolate\s*;/,
    "the banner remains isolated; the fix belongs to the topbar layer");
  assert.match(html, /css\/home\.css\?v=20261218a1/, "home.css cache token must move with the layering fix");
});
