// The coach style block's base rule gives its chips a fixed LIGHT fill; the dark arena market recolours the text. A class that got the light text but kept the
// light fill is pale on pale: .coach-style-none measured 1.03:1 in a real browser (scripts/qa/coach-compare.mjs, only on runs that drew a coach with no lean).
// The browser run depends on which coaches the dice draw, so the invariant is checked on the source: every class the base rule fills must be refilled by the arena.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (p) => readFileSync(new URL(`../css/${p}`, import.meta.url), "utf8");
const rules = (css) => [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({ selector: m[1].trim(), body: m[2] }));

test("every coach-style class the base stylesheet fills with a light colour is refilled by the arena market", () => {
  const filled = [];
  for (const { selector, body } of rules(read("style.css"))) {
    if (!/\bbackground\s*:\s*#[0-9a-f]{3,8}\b/i.test(body)) continue;
    for (const part of selector.split(",")) { const m = part.trim().match(/^\.(coach-style-[a-z-]+)$/); if (m) filled.push(m[1]); }
  }
  assert.ok(filled.includes("coach-style-chip") && filled.includes("coach-style-none"), `the base rule fills the chip and the no-lean note (found: ${filled})`);
  const arena = rules(read("arena.css")).filter((r) => r.selector.includes("#screen-market.arena"));
  for (const cls of filled) {
    const refilled = arena.some((r) => new RegExp(`\\.${cls}(?![-\\w])`).test(r.selector) && !/\bi\b\s*$/.test(r.selector.split(",").find((s) => s.includes(cls)) || "") && /\bbackground\s*:/.test(r.body));
    assert.ok(refilled, `.${cls} keeps its light fill under the arena theme`);
  }
});
