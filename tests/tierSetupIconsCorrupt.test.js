// B410 corrupt-input guards: leagueTierPicker + setupCardRoles + timeTravel icons.
import test from "node:test";
import assert from "node:assert/strict";
import { leagueTierPickerHtml, tierName } from "../js/ui/leagueTierPicker.js";
import { setupCardRoleHtml } from "../js/ui/setupCardRoles.js";
import { icon } from "../js/ui/timeTravel/icons.js";

const star = { id: "p1", stamina: 90, raw: { ppg: 26 }, skills: [], targetMinutes: 36 };

test("anchor: valid tier/setup/icon render unchanged", () => {
  assert.equal(tierName("legends", "en"), "Legends League");
  assert.match(leagueTierPickerHtml("zh", "legends"), /aria-checked="true"/);
  const html = setupCardRoleHtml(star, "zh");
  assert.match(html, /<option value="alpha" selected>/);
  assert.match(html, /value="36"/);
  assert.match(icon("trophy", { size: 26, cls: "big gold" }), /class="tt-ico big gold" width="26"/);
});

test("tierName: prototype keys and coercible ids fabricate no tier name", () => {
  for (const id of ["constructor", "toString", "__proto__", "hasOwnProperty", ["legends"], { toString: () => "legends" }, 42, null, Symbol("x")])
    assert.equal(tierName(id, "zh"), "", String(typeof id));
});

test("picker: corrupt selected checks nothing, never throws", () => {
  for (const sel of ["constructor", ["legends"], { toString: () => "legends" }, Symbol("x"), 1, true])
    assert.equal((leagueTierPickerHtml("zh", sel).match(/aria-checked="true"/g) || []).length, 0);
});

test("setup: non-record / id-less / coercible-id players render nothing", () => {
  for (const p of [null, undefined, "p1", 42, [], {}, { id: "" }, { id: 42 }, { id: { toString: () => "p1" } }, { id: Symbol("x") }])
    assert.equal(setupCardRoleHtml(p, "zh"), "");
  const evil = setupCardRoleHtml({ ...star, id: 'p1"><script>x</script>' }, "zh");
  assert.doesNotMatch(evil, /<script>/);
  assert.match(evil, /data-role-for="p1&quot;&gt;/);
});

test("setup: corrupt role/minutes fall back to inference and the 24 default", () => {
  for (const roleExpectation of ["constructor", "bogus", 42, { toString: () => "bench" }, true]) {
    const html = setupCardRoleHtml({ ...star, roleExpectation }, "zh");
    assert.match(html, /<option value="alpha" selected>/, "inferred, not fabricated");
  }
  for (const targetMinutes of ["36", true, NaN, Infinity, 99, 0, -5, Symbol("x"), { toString: () => "36" }]) {
    const html = setupCardRoleHtml({ ...star, targetMinutes }, "zh");
    assert.match(html, /type="number"[^>]*value="24"/);
    assert.doesNotMatch(html, /over-min|NaN|Infinity/);
  }
});

test("setup: corrupt stamina/skills/raw do not fabricate cap, hint or role", () => {
  const html = setupCardRoleHtml({ id: "p9", stamina: "90", skills: "iron_lungs", raw: { ppg: "26" }, targetMinutes: 36 }, "zh");
  assert.doesNotMatch(html, /体能90|alpha" selected/);
  assert.match(html, /体能50/);
  const throwing = { id: "p9", get stamina() { throw new Error("x"); }, get raw() { throw new Error("x"); }, get targetMinutes() { throw new Error("x"); }, get roleExpectation() { throw new Error("x"); } };
  assert.match(setupCardRoleHtml(throwing, "zh"), /value="24"/);
});

test("icon: prototype/coercible names fabricate no icon", () => {
  for (const name of ["constructor", "toString", "__proto__", ["trophy"], { toString: () => "trophy" }, 42, null, Symbol("x")])
    assert.equal(icon(name), "");
});

test("icon: corrupt opts/size/cls fall back to defaults, no injection", () => {
  assert.match(icon("trophy", null), /width="18"/);
  assert.match(icon("trophy", "big"), /width="18"/);
  for (const size of ["26", true, NaN, Infinity, -4, 0, Symbol("x"), { toString: () => "26" }])
    assert.match(icon("trophy", { size }), /width="18" height="18"/);
  const evil = icon("trophy", { size: '18" onload="x', cls: 'a"><script>x</script>' });
  assert.doesNotMatch(evil, /onload|<script>/);
  const throwing = { get size() { throw new Error("x"); }, get cls() { throw new Error("x"); } };
  assert.match(icon("trophy", throwing), /class="tt-ico " width="18"/);
});
