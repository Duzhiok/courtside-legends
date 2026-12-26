// B405: corrupt-input review of js/ui/needsLine.js, js/ui/resultStyle.js,
// js/data/positions.js. Valid inputs must stay byte-identical; corrupt
// inputs must not fabricate character labels / pace-tactics sentences /
// roster slots or let throwing getters/toString penetrate.
import test from "node:test";
import assert from "node:assert/strict";
import { needsLineHtml } from "../js/ui/needsLine.js";
import { resultStyleLine } from "../js/ui/resultStyle.js";
import { normalizePos } from "../js/data/positions.js";

const boom = (msg) => { throw new Error(msg); };

test("needsLineHtml: valid focus unchanged (anchor)", () => {
  assert.equal(
    needsLineHtml(["development", "financial"], "zh"),
    "性格倾向（游戏推断）: <span class=\"nowrap\">渴望成长</span> · <span class=\"nowrap\">金钱导向</span>",
  );
  assert.equal(needsLineHtml(["loyalty"], "en"), "Character (game inference): <span class=\"nowrap\">Loyal</span>");
});

test("needsLineHtml: non-array focus renders nothing, never throws", () => {
  for (const junk of [null, undefined, "loyalty", 42, true, Symbol("f"), { 0: "loyalty", length: 1 }, { map: () => ["x"] }]) {
    assert.equal(needsLineHtml(junk, "zh"), "", `focus ${typeof junk}`);
  }
  assert.equal(needsLineHtml([], "en"), "", "no labels, no prefix-only claim");
});

test("needsLineHtml: unknown/prototype/non-string ids dropped, valid kept", () => {
  assert.equal(
    needsLineHtml(["constructor", "__proto__", "toString", "nope", "loyalty"], "en"),
    "Character (game inference): <span class=\"nowrap\">Loyal</span>",
  );
  for (const junk of [42, null, undefined, Symbol("i"), ["loyalty"], { toString: () => "loyalty" }]) {
    assert.equal(needsLineHtml([junk], "zh"), "", `id ${typeof junk} fabricates no label`);
  }
});

test("needsLineHtml: throwing entries/getters isolated per entry", () => {
  const focus = ["loyalty", "mentorship"];
  Object.defineProperty(focus, "0", { get() { boom("entry"); } });
  assert.equal(needsLineHtml(focus, "en"), "Character (game inference): <span class=\"nowrap\">Mentor</span>");
  const hostile = new Proxy([], { get() { boom("proxy"); } });
  assert.equal(needsLineHtml(hostile, "zh"), "");
});

const VALID_STYLE = { poss: 91, doubles: 4, tactics: { balanced: 60, pnr_spam: 31 }, core: 34.5, deep: 9 };

test("resultStyleLine: valid counts unchanged (anchor)", () => {
  assert.equal(resultStyleLine(VALID_STYLE, "zh"), "节奏 91 回合 · 主要进攻：均衡进攻 66%、高频挡拆 34% · 包夹 4 次 · 核心出场 34.5 分钟 · 轮换 9 人");
  assert.equal(resultStyleLine(null, "zh"), "");
  assert.equal(resultStyleLine(undefined, "en"), "");
});

test("resultStyleLine: truthy non-record / corrupt pace fabricates no sentence", () => {
  for (const junk of ["91", 91, true, Symbol("s"), ["x"], () => {}]) {
    assert.equal(resultStyleLine(junk, "zh"), "", `s ${typeof junk}`);
  }
  for (const poss of ["91", true, [91], NaN, Infinity, 0, -5, null, { valueOf: () => 91 }]) {
    assert.equal(resultStyleLine({ ...VALID_STYLE, poss }, "zh"), "", `poss ${String(poss)}`);
  }
});

test("resultStyleLine: corrupt doubles/core/deep dropped, valid pace kept", () => {
  const line = resultStyleLine({ poss: 91, doubles: "4", tactics: {}, core: "34.5", deep: 2.5 }, "zh");
  assert.equal(line, "节奏 91 回合");
  assert.equal(resultStyleLine({ poss: 91, doubles: Infinity, tactics: {}, core: NaN, deep: "9" }, "en"), "pace 91 possessions");
});

test("resultStyleLine: corrupt tactics never fabricate a tactics clause", () => {
  for (const tactics of ["balanced", 42, ["balanced"], { balanced: "60" }, { balanced: NaN }, { balanced: -3 }, { nope: 91 }, { constructor: 91 }]) {
    assert.equal(resultStyleLine({ poss: 91, doubles: 0, tactics }, "zh"), "节奏 91 回合", `tactics ${JSON.stringify(tactics)}`);
  }
  // A corrupt sibling does not poison the valid tactic's share.
  assert.equal(
    resultStyleLine({ poss: 91, doubles: 0, tactics: { balanced: 91, nope: 91, pnr_spam: "x" } }, "zh"),
    "节奏 91 回合 · 主要进攻：均衡进攻 100%",
  );
});

test("resultStyleLine: throwing getters isolated per field", () => {
  const s = { doubles: 4, tactics: {}, core: 30, deep: 8 };
  Object.defineProperty(s, "poss", { get() { boom("poss"); } });
  assert.equal(resultStyleLine(s, "zh"), "", "unreadable pace is nothing counted");
  const t = { poss: 91, doubles: 0 };
  Object.defineProperty(t, "tactics", { get() { boom("tactics"); } });
  Object.defineProperty(t, "core", { get() { boom("core"); } });
  assert.equal(resultStyleLine(t, "zh"), "节奏 91 回合");
  const hostileTactics = { poss: 91, doubles: 0, tactics: { get balanced() { boom("bal"); }, pnr_spam: 91 } };
  assert.equal(resultStyleLine(hostileTactics, "zh"), "节奏 91 回合 · 主要进攻：高频挡拆 100%");
});

test("normalizePos: valid strings unchanged (anchor)", () => {
  for (const [pos, slot] of [["PG", "PG"], ["pg", "PG"], ["G", "SG"], ["SG", "SG"], ["F", "SF"], ["SF", "SF"], ["PF", "PF"], ["F-C", "C"], ["C", "C"], ["", "SF"]]) {
    assert.equal(normalizePos(pos), slot, `pos ${JSON.stringify(pos)}`);
  }
  assert.equal(normalizePos(null), "SF");
  assert.equal(normalizePos(undefined), "SF");
});

test("normalizePos: non-strings fall back to SF, never coerced into a slot", () => {
  for (const junk of [Symbol("p"), ["PG"], { toString: () => "C" }, { toString() { boom("ts"); } }, 5, true, new String("PG")]) {
    assert.equal(normalizePos(junk), "SF", `pos ${typeof junk}`);
  }
});
