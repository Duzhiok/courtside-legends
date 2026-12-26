// B403: corrupt-input review of js/ui/foldedNote.js, js/ui/teamStats.js, js/ui/valueBadge.js.
// Valid inputs must stay byte-identical; corrupt inputs must not fabricate text/readings/badges
// or let throwing coercions/getters penetrate.
import test from "node:test";
import assert from "node:assert/strict";
import { foldedNoteHtml } from "../js/ui/foldedNote.js";
import { meterText } from "../js/ui/teamStats.js";
import { valueBadge, valueBadgeHtml } from "../js/ui/valueBadge.js";

test("foldedNoteHtml: valid literal summary + trusted html unchanged", () => {
  assert.equal(
    foldedNoteHtml("这是怎么判断的", "正文 <b>加粗</b>"),
    '<details class="folded-note"><summary class="tiny">这是怎么判断的</summary><p class="tiny">正文 <b>加粗</b></p></details>',
  );
});

test("foldedNoteHtml: non-string summary/html render empty, never fabricated text", () => {
  const empty = '<details class="folded-note"><summary class="tiny"></summary><p class="tiny"></p></details>';
  for (const junk of [null, undefined, 42, true, {}, ["x"], Symbol("s")]) {
    assert.equal(foldedNoteHtml(junk, junk), empty, String(typeof junk));
  }
  assert.equal(
    foldedNoteHtml(null, "正文"),
    '<details class="folded-note"><summary class="tiny"></summary><p class="tiny">正文</p></details>',
  );
});

test("foldedNoteHtml: throwing toString does not penetrate", () => {
  const evil = { toString() { throw new Error("boom"); } };
  assert.doesNotThrow(() => foldedNoteHtml(evil, evil));
});

test("meterText: valid numbers and the documented numeric-string contract unchanged", () => {
  assert.equal(meterText(78.00500000000001), "78");
  assert.equal(meterText(74.5), "75");
  assert.equal(meterText(0), "0");
  assert.equal(meterText("61.4"), "61");
});

test("meterText: coercion junk fabricates no reading", () => {
  for (const junk of [true, false, [78], [], { valueOf: () => 78 }, 78n, Symbol("s")]) {
    assert.equal(meterText(junk), "0", String(typeof junk));
  }
});

test("meterText: throwing valueOf does not penetrate", () => {
  const evil = { valueOf() { throw new Error("boom"); } };
  assert.equal(meterText(evil), "0");
});

test("valueBadge: valid badges unchanged", () => {
  assert.deepEqual(valueBadge({ valueArchetype: "overpaid" }, { owned: true }), { text: "高薪低能", cls: "overpaid" });
  assert.deepEqual(valueBadge({ valueArchetype: "bargain" }, { scouted: true }), { text: "妖人", cls: "bargain" });
  assert.equal(valueBadge({ valueArchetype: "overpaid" }), null);
});

test("valueBadge: corrupt player/options yield null, never throw", () => {
  const overpaid = { valueArchetype: "overpaid" };
  for (const junk of [null, undefined, "overpaid", 42, true, [overpaid]]) {
    assert.equal(valueBadge(junk, { owned: true }), null, String(typeof junk));
  }
  assert.equal(valueBadge(overpaid, null), null);
  assert.equal(valueBadge(overpaid, "owned"), null);
  const evil = {};
  Object.defineProperty(evil, "valueArchetype", { get() { throw new Error("boom"); } });
  assert.equal(valueBadge(evil, { owned: true }), null);
});

test("valueBadgeHtml: valid badge unchanged, nothing renders nothing", () => {
  assert.equal(valueBadgeHtml({ text: "高薪低能", cls: "overpaid" }), '<span class="value-badge overpaid">高薪低能</span>');
  assert.equal(valueBadgeHtml({ text: "妖人", cls: "bargain" }), '<span class="value-badge bargain">妖人</span>');
  assert.equal(valueBadgeHtml({ text: "板凳匪徒", cls: "bench-bandit" }), '<span class="value-badge bench-bandit">板凳匪徒</span>');
  assert.equal(valueBadgeHtml(null), "");
});

test("valueBadgeHtml: corrupt badge fabricates no span and injects nothing", () => {
  for (const junk of ["x", 42, true, {}, { text: "高薪低能" }, { cls: "overpaid" },
    { text: 42, cls: "overpaid" }, { text: "", cls: "overpaid" },
    { text: "<script>alert(1)</script>", cls: "overpaid" },
    { text: "高薪低能", cls: 'overpaid" onmouseover="alert(1)' },
    { text: "高薪低能", cls: "unknown-class" }]) {
    assert.equal(valueBadgeHtml(junk), "", JSON.stringify(junk));
  }
  const evil = {};
  Object.defineProperty(evil, "cls", { get() { throw new Error("boom"); } });
  assert.equal(valueBadgeHtml(evil), "");
});
