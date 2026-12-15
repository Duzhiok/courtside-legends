// T17: index.html loads the entry module with a dated cache-busting
// version (js/app.js?v=YYYYMMDD<letter><n>). The token sat at 20261111t1
// for over a month while app.js kept changing, so browsers could serve a
// stale cached entry. This pins the shape — a dated token must be there —
// without pinning the exact value, so future bumps stay a one-line edit.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");

test("index.html loads app.js exactly once, as a module", () => {
  const tags = html.match(/<script[^>]*src="js\/app\.js[^"]*"[^>]*>/g) || [];
  assert.equal(tags.length, 1);
  assert.match(tags[0], /type="module"/);
});

test("the app.js cache version is a dated token, not missing or free-form", () => {
  const m = html.match(/src="js\/app\.js\?v=(\d{8}[a-z]\d+)"/);
  assert.ok(m, "app.js?v= must be YYYYMMDD<letter><n>, e.g. 20261215a1");
  const [, y, mo, d] = m[1].match(/^(\d{4})(\d{2})(\d{2})/);
  const date = new Date(Date.UTC(+y, +mo - 1, +d));
  assert.equal(date.getUTCFullYear(), +y);
  assert.equal(date.getUTCMonth(), +mo - 1);
  assert.equal(date.getUTCDate(), +d);
});
