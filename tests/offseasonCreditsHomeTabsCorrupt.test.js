// B434: corrupt-input review of offseasonRecap + creditsView + homeTabs.
// Valid input must stay byte-identical; corrupt input falls back to each
// module's existing empty/default shape and never fabricates text, labels,
// numbers, links, or tab state.
import test from "node:test";
import assert from "node:assert/strict";
import { offseasonRecap } from "../js/ui/offseasonRecap.js";
import { creditRows, creditsHtml } from "../js/ui/creditsView.js";
import { HOME_CATEGORIES, categoryForMode, wireHomeTabs } from "../js/ui/homeTabs.js";
import { esc } from "../js/core/html.js";

const base = (over = {}) => ({ completed: { result: { log: [] } }, enteredYear: 2031, lang: "zh", ...over });

test("anchor: valid recap / credits / tabs are unchanged", () => {
  assert.equal(
    offseasonRecap(base({ completed: { result: { log: [{ name: "涨", delta: 3, before: 61, after: 64, retired: true }] } } })),
    "已进入 2031 赛季。\n\n休赛期亮点：\n涨 OVR 61→64\n\n本队退役：\n涨 退役",
  );
  const rows = creditRows({ "Al A.jpg": { artist: "Al", artistUrl: null, license: "CC0", licenseUrl: null, page: "https://example.org/a", brefs: ["aaa01"] } });
  assert.deepEqual(rows.map((r) => [r.file, r.players]), [["Al A.jpg", ["aaa01"]]]);
  assert.match(creditsHtml({ rows }, esc), /共 1 张照片/);
  assert.equal(categoryForMode("ranked"), "players");
  assert.equal(categoryForMode(Symbol("x")), null);
});

test("offseasonRecap: null/non-object input and corrupt log never throw or fabricate", () => {
  for (const bad of [null, undefined, 42, "x", Symbol("s")]) {
    const text = offseasonRecap(bad);
    assert.equal(typeof text, "string");
    assert.ok(!text.includes("undefined") && !text.includes("NaN"), `no fabricated words for ${String(bad)}`);
  }
  const log = [null, "junk", { name: 123, delta: 5, before: 60, after: 65 }, { name: "假涨", delta: "5", before: 60, after: 65 },
    { name: "假退", retired: "false" }, { name: Symbol("n"), delta: 1, before: 1, after: 2 }];
  const text = offseasonRecap(base({ completed: { result: { log } } }));
  assert.ok(!text.includes("123") && !text.includes("假涨") && !text.includes("假退"), "coerced entries are dropped");
  assert.ok(text.includes("本队本轮成长与续约变化较小。"), "falls back to the quiet-break line");
  assert.equal(offseasonRecap(base({ completed: { result: { log: "nope" } } })).includes("变化较小"), true);
  assert.ok(!offseasonRecap(base({ enteredYear: Symbol("y") })).includes("Symbol"), "corrupt year is not coerced into the header");
});

test("offseasonRecap: corrupt goal/reputation/prophecy/poach/retirement/XP sections are dropped, not fabricated", () => {
  const text = offseasonRecap(base({
    resolvedGoal: { goal: { label: "夺冠" }, achieved: "false", trustDelta: 5 },
    nextGoal: { label: 42 },
    settledReputation: { from: "10", to: Infinity },
    prophecy: { hit: "false", name: "某人", best: 90, trust: 1, reputation: 1 },
    poachOffer: { teamName: { toString: () => "假队" } },
    coachRetirement: { age: "65", tier: "constructor" },
    lifetimeXp: { gained: "100", levelAfter: 3 },
  }));
  for (const fabricated of ["达成", "42", "Infinity", "预言", "假队", "挂靴", "undefined", "账号经验"]) {
    assert.ok(!text.includes(fabricated), `no fabricated ${fabricated}`);
  }
  // A goal whose trust delta is corrupt drops the section rather than printing a made-up number.
  assert.ok(!offseasonRecap(base({ resolvedGoal: { goal: { label: "夺冠" }, achieved: true, trustDelta: NaN } })).includes("赛季目标"));
  assert.ok(!offseasonRecap(base({ resolvedGoal: { goal: null, achieved: true, trustDelta: 1 } })).includes("赛季目标"));
  // Valid sections still render exactly as before.
  const ok = offseasonRecap(base({
    resolvedGoal: { goal: { label: "夺冠" }, achieved: true, trustDelta: 5 },
    coachRetirement: { age: 65, tier: "great" },
    lifetimeXp: { gained: 100, levelAfter: 3 },
  }));
  assert.ok(ok.includes("赛季目标【夺冠】：达成 ✅（信任度 +5）"));
  assert.ok(ok.includes("你今年 65 岁") && ok.includes("生涯评级：一代名帅"));
  assert.ok(ok.includes("账号经验 +100（Lv.3）"));
});

test("creditRows: corrupt credits/brefs/nameOf degrade to empty players, never throw or coerce", () => {
  assert.throws(() => creditRows(null), TypeError, "existing contract kept");
  const rows = creditRows({
    "B.jpg": null,
    "A.jpg": { artist: "A", license: "CC0", page: "https://example.org/a", brefs: "aaa01" },
    "C.jpg": { artist: "C", license: "CC0", page: "https://example.org/c", brefs: [123, null, "ccc01"] },
  });
  assert.equal(rows.length, 3);
  assert.deepEqual(rows.find((r) => r.file === "B.jpg").players, []);
  assert.deepEqual(rows.find((r) => r.file === "A.jpg").players, [], "string brefs is not split into players");
  assert.deepEqual(rows.find((r) => r.file === "C.jpg").players, ["ccc01"]);
  // nameOf returning junk falls back to the bref id (the documented unknown-player behaviour).
  const named = creditRows({ "A.jpg": { brefs: ["aaa01"] } }, () => undefined);
  assert.deepEqual(named[0].players, ["aaa01"]);
  assert.deepEqual(creditRows({ "A.jpg": { brefs: ["aaa01"] } }, "not-a-function")[0].players, ["aaa01"]);
});

test("creditsHtml: corrupt rows/shown/localCount/esc never throw, fabricate counts, or emit unsafe links", () => {
  for (const bad of [null, undefined, { rows: "nope" }, { rows: [null, 42, { file: 7, players: "x" }] }]) {
    const html = creditsHtml(bad, esc);
    assert.equal(typeof html, "string");
    assert.ok(!html.includes("undefined") && !html.includes("NaN"));
  }
  const rows = creditRows({ "A.jpg": { artist: "A", artistUrl: { toString: () => "https://evil.example" }, license: "CC0", licenseUrl: "javascript:alert(1)", page: "https://example.org/a", brefs: ["aaa01"] } });
  const html = creditsHtml({ rows, localCount: "5", shown: "1" }, esc);
  assert.ok(!html.includes("evil.example"), "coerced artistUrl is not rendered as a link");
  assert.ok(!html.includes("javascript:"), "non-http licence URL stays plain text / dropped");
  assert.ok(!html.includes("另有 5 位"), "string localCount is not fabricated into the intro");
  assert.ok(!html.includes("加载更多"), "corrupt shown falls back to showing all, no fake remainder");
  assert.equal(typeof creditsHtml({ rows }, null), "string", "missing esc does not throw");
  assert.ok(!creditsHtml({ rows: [{ file: "A.jpg", artist: "<b>x</b>", license: "CC0", page: null, players: ["<i>p</i>"] }] }, null).includes("<b>x</b>"),
    "missing esc still escapes (no raw HTML injection)");
});

test("homeTabs: catalog is frozen and corrupt wiring inputs return null / no-op", () => {
  assert.ok(Object.isFrozen(HOME_CATEGORIES));
  assert.ok(HOME_CATEGORIES.every((cat) => Object.isFrozen(cat) && Object.isFrozen(cat.modes)));
  assert.equal(wireHomeTabs(null), null);
  assert.equal(wireHomeTabs({}), null);
  assert.equal(wireHomeTabs({ querySelectorAll: () => { throw new Error("boom"); } }), null);
});

test("homeTabs: activate only accepts known categories; corrupt onActivate/elements are isolated", () => {
  const mkEl = (category) => ({
    dataset: { category },
    classList: { toggle(cls, on) { this[cls] = on; } },
    attrs: {},
    setAttribute(k, v) { this.attrs[k] = v; },
    addEventListener(type, fn) { this.click = fn; },
    closest: () => screen,
    hidden: false,
  });
  const screen = { dataset: {} };
  const tabs = [mkEl("world"), mkEl("players"), null, { dataset: { category: 42 } }];
  const panels = [mkEl("world"), mkEl("players")];
  const doc = {
    querySelectorAll: (sel) => (sel.includes("home-tab") ? tabs : panels),
    getElementById: () => screen,
  };
  const activate = wireHomeTabs(doc, { onActivate: "not-a-function" });
  assert.equal(typeof activate, "function");
  assert.equal(screen.dataset.homeTab, "world", "default tab still activates");
  activate("players");
  assert.equal(screen.dataset.homeTab, "players");
  assert.equal(panels[0].hidden, true);
  assert.equal(panels[1].hidden, false);
  activate(Symbol("nope"));
  activate("not-a-tab");
  assert.equal(screen.dataset.homeTab, "players", "unknown category is a no-op, panels stay put");
  assert.equal(panels[1].hidden, false);
});
