// The shared bracket views are mode-agnostic: they only draw the data they are given.
import test from "node:test";
import assert from "node:assert/strict";
import { bracketTreeHtml, pathHtml } from "../js/ui/bracketTree.js";

const rounds = [
  { name: "Semi-final", games: [
    { id: "s1", a: "A", b: "B", winner: "A", score: "101-92", yours: true, next: false },
    { id: "s2", a: "C", b: "D", winner: null, score: null, yours: false, next: false },
  ] },
  { name: "Final", games: [{ id: "f", a: "A", b: null, winner: null, score: null, yours: true, next: true }] },
];
const label = (id) => `Team ${id}`;

test("the tree: one column per round, scores on each side, the winner and your team marked, TBD for an empty slot", () => {
  const h = bracketTreeHtml({ rounds, youId: "A", label, lang: "en" });
  assert.equal((h.match(/class="bt-round"/g) || []).length, 2);
  assert.equal((h.match(/<li class="bt-game/g) || []).length, 3);
  assert.ok(/is-winner[^>]*><span class="bt-name">Team A<\/span><b class="bt-pts">101<\/b>/.test(h), "winner row carries its own score");
  assert.ok(/is-loser[^>]*><span class="bt-name">Team B<\/span><b class="bt-pts">92<\/b>/.test(h));
  assert.equal((h.match(/bt-tbd/g) || []).length, 1, "only the final's empty slot is TBD");
  assert.ok(h.includes("TBD") && h.includes('aria-current="step"') && h.includes("Full bracket"));
  assert.ok((h.match(/is-you/g) || []).length >= 2, "your team is marked wherever it appears");
  assert.ok(bracketTreeHtml({ rounds, youId: "A", label, lang: "zh" }).includes("待定"));
});

test("an unplayed game shows no scores at all (nothing is invented)", () => {
  const h = bracketTreeHtml({ rounds: [rounds[0]], youId: null, label, lang: "en" });
  const second = h.split('<li class="bt-game')[2];
  assert.ok(!second.includes("bt-pts"));
});

test("labels are escaped", () => {
  const h = bracketTreeHtml({ rounds: [{ name: "<b>R</b>", games: [{ id: "x", a: "<img src=x onerror=1>", b: "B", winner: null, score: null, yours: false, next: false }] }], label: String, lang: "en" });
  assert.ok(!h.includes("<img") && !h.includes("<b>R</b>"));
  assert.ok(h.includes("&lt;img"));
});

test("my road: one chip per step, the state shown in both languages, nothing for no steps", () => {
  const steps = [{ name: "八强", state: "won", score: "108–96" }, { name: "半决赛", state: "next", score: "" }, { name: "总决赛", state: "todo", score: "" }];
  const zh = pathHtml({ steps, lang: "zh" });
  assert.ok(zh.includes("我的晋级之路") && zh.includes("胜 108–96") && zh.includes("待出战") && zh.includes("待晋级"));
  assert.equal((zh.match(/class="bt-step/g) || []).length, 3);
  const en = pathHtml({ steps: [{ name: "Final", state: "lost", score: "90–101" }], lang: "en" });
  assert.ok(en.includes("My road") && en.includes("L 90–101") && en.includes("is-lost"));
  assert.equal(pathHtml({ steps: [], lang: "en" }), "");
});
