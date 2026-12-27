// B455: corrupt-input review of shortfall + teamStats + historicalTeams.
// Valid input stays byte-identical; corrupt input falls back to the existing
// 0 / "0" / "" shapes and never fabricates an amount, a meter reading, or a
// team name.
import test from "node:test";
import assert from "node:assert/strict";
import { shortfall, shortfallLabel } from "../js/ui/shortfall.js";
import { meterText } from "../js/ui/teamStats.js";
import { teamNameFor } from "../js/data/historicalTeams.js";

test("anchors: plain shortfall, meter rounding, historical names unchanged", () => {
  assert.equal(shortfall(447, 200), 247);
  assert.equal(shortfall(447.6, 200.4), 248);
  assert.equal(shortfall(100, undefined), 100);
  assert.equal(shortfallLabel(447, 200), "差钱 ¤247");
  assert.equal(shortfall(447, 1e21), 0, "gold past the price still affords it");
  assert.equal(meterText(78.00500000000001), "78");
  assert.equal(meterText(74.5), "75");
  assert.equal(meterText("61.4"), "61");
  assert.equal(meterText("-61.4"), "-61");
  assert.equal(meterText(-0.4), "0");
  assert.equal(teamNameFor(1991, "CHI"), "公牛");
  assert.equal(teamNameFor(1991, "XXX"), "XXX", "unknown abbreviation stays readable");
  assert.equal(teamNameFor(1991, "chi"), "chi", "lowercase is unknown, not coerced to a known team");
  assert.equal(teamNameFor(1991, "__proto__"), "__proto__", "prototype key is just an unknown id");
  assert.equal(teamNameFor(undefined, "CHI"), "CHI");
});

test("shortfall: an unsafe-integer price fabricates no amount", () => {
  assert.equal(shortfall(1e21, 0), 0, "no scientific-notation coin amount");
  assert.equal(shortfallLabel(1e21, 0), "差钱 ¤0");
  assert.equal(shortfall(9007199254740993, 0), 0, "past safe-integer precision the price is corrupt");
  assert.equal(shortfall(-1e21, 0), 0);
});

test("meterText: an unsafe-integer or non-decimal reading fabricates nothing", () => {
  assert.equal(meterText(1e21), "0", "no scientific-notation meter");
  assert.equal(meterText(-1e21), "0");
  assert.equal(meterText("0x10"), "0", "hex is not the documented decimal-string contract");
  assert.equal(meterText("0b101"), "0");
  assert.equal(meterText("1e3"), "0", "exponent form is not a sim reading");
  assert.equal(meterText(" 61.4 "), "0", "whitespace padding");
  assert.equal(meterText("+61"), "0");
  assert.equal(meterText(".5"), "0");
  assert.equal(meterText("61."), "0");
  assert.equal(meterText(`${"0".repeat(100000)}61`), "0", "unbounded numeric string");
});

test("teamNameFor: a non-abbreviation id fabricates no team name", () => {
  assert.equal(teamNameFor(1991, `${"Z".repeat(100000)}`), "", "100k-char id");
  assert.equal(teamNameFor(1991, "Z".repeat(17)), "", "longer than any abbreviation");
  assert.equal(teamNameFor(1991, '"><svg onload=x>'), "", "HTML is not a team id");
  assert.equal(teamNameFor(1991, " CHI "), "", "whitespace padding is not a team id");
  assert.equal(teamNameFor(1991, "SE A"), "");
  assert.equal(teamNameFor(1991, "CHI\n"), "", "control character");
});

test("corrupt anchors: coercion junk still falls back, never throws", () => {
  for (const junk of [NaN, Infinity, true, {}, [], Symbol("p")]) {
    assert.equal(shortfall(junk, 0), 0, `price ${String(junk)}`);
    assert.equal(meterText(junk), "0", `meter ${String(junk)}`);
    assert.equal(teamNameFor(1991, junk), "", `teamId ${String(junk)}`);
  }
  assert.equal(shortfall("447", 0), 0, "string price");
  assert.equal(teamNameFor(1991, "447"), "447", "a word-token unknown id stays readable");
  assert.equal(shortfall(447, "200"), 447, "string gold reads as the existing missing-gold 0");
  assert.equal(teamNameFor("1991", "CHI"), "CHI", "coerced year fabricates no historical name");
  assert.equal(teamNameFor(1991.5, "CHI"), "CHI");
});
