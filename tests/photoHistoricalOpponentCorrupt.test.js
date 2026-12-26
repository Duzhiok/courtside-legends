import test from "node:test";
import assert from "node:assert/strict";
import { wikimediaFile } from "../js/data/photoSource.js";
import { teamNameFor } from "../js/data/historicalTeams.js";
import { opponentLabel } from "../js/ui/opponentLabel.js";

const COMMONS = "https://upload.wikimedia.org/wikipedia/commons/a/ab/Shaq_Heat.jpg";
const throwing = { toString() { throw new Error("boom"); } };

test("anchor: valid inputs unchanged", () => {
  assert.equal(wikimediaFile(COMMONS), "Shaq Heat.jpg");
  assert.equal(wikimediaFile("https://example.com/x.jpg"), null);
  assert.equal(wikimediaFile(null), null);
  assert.equal(teamNameFor(1991, "CHI"), "公牛");
  assert.equal(teamNameFor(1900, "CHI"), "CHI");
  assert.equal(teamNameFor(undefined, "CHI"), "CHI");
  assert.equal(opponentLabel("SEA|2008", "zh"), "2008 超音速");
  assert.equal(opponentLabel("SEA|2008", "en"), "2008 SuperSonics");
  assert.equal(opponentLabel("ZZZ|1999", "zh"), "1999 ZZZ");
  assert.equal(opponentLabel("LAL", "zh"), "湖人");
  assert.equal(opponentLabel(undefined, "zh"), "");
});

test("wikimediaFile: non-string coercion fabricates no credit file, never throws", () => {
  assert.equal(wikimediaFile({ toString: () => COMMONS }), null);
  assert.equal(wikimediaFile([COMMONS]), null);
  assert.equal(wikimediaFile(throwing), null);
  assert.equal(wikimediaFile(Symbol("x")), null);
  assert.equal(wikimediaFile(123), null);
  assert.equal(wikimediaFile(true), null);
  assert.equal(wikimediaFile(Infinity), null);
});

test("teamNameFor: corrupt year fabricates no historical name, never throws", () => {
  assert.equal(teamNameFor("1991", "CHI"), "CHI");
  assert.equal(teamNameFor([1991], "CHI"), "CHI");
  assert.equal(teamNameFor({ toString: () => "1991" }, "CHI"), "CHI");
  assert.equal(teamNameFor(throwing, "CHI"), "CHI");
  assert.equal(teamNameFor(Symbol("y"), "CHI"), "CHI");
  assert.equal(teamNameFor(1991.5, "CHI"), "CHI");
  assert.equal(teamNameFor(Infinity, "CHI"), "CHI");
  assert.equal(teamNameFor(true, "CHI"), "CHI");
  assert.equal(teamNameFor(null, "CHI"), "CHI");
});

test("teamNameFor: corrupt teamId returns empty string, never the corrupt value", () => {
  for (const bad of [123, true, null, undefined, {}, [], Symbol("t"), throwing, Infinity]) {
    assert.equal(teamNameFor(1991, bad), "");
  }
  assert.equal(teamNameFor(1991, ""), "");
  assert.equal(teamNameFor(1991, "XXX"), "XXX");
});

test("opponentLabel: prototype keys fabricate no name", () => {
  for (const abbr of ["__proto__", "constructor", "toString", "hasOwnProperty", "valueOf"]) {
    assert.equal(opponentLabel(`${abbr}|2008`, "zh"), `2008 ${abbr}`);
    assert.equal(opponentLabel(abbr, "en"), abbr);
    assert.equal(typeof opponentLabel(abbr, "zh"), "string");
  }
});

test("opponentLabel: non-string key coercion fabricates no label, never throws", () => {
  assert.equal(opponentLabel({ toString: () => "SEA|2008" }, "zh"), "");
  assert.equal(opponentLabel(["SEA|2008"], "zh"), "");
  assert.equal(opponentLabel(throwing, "zh"), "");
  assert.equal(opponentLabel(Symbol("k"), "zh"), "");
  assert.equal(opponentLabel(2008, "zh"), "");
  assert.equal(opponentLabel(true, "zh"), "");
  assert.equal(opponentLabel(null, "zh"), "");
  assert.equal(opponentLabel(Infinity, "zh"), "");
});

test("opponentLabel: corrupt season segment fabricates no season label", () => {
  assert.equal(opponentLabel("SEA|abc", "zh"), "超音速");
  assert.equal(opponentLabel("SEA|Infinity", "zh"), "超音速");
  assert.equal(opponentLabel("SEA|2008.5", "zh"), "超音速");
  assert.equal(opponentLabel("SEA|", "zh"), "超音速");
  assert.equal(opponentLabel("SEA|2008|extra", "zh"), "超音速");
  assert.equal(opponentLabel("|2008", "zh"), "");
  assert.equal(opponentLabel("SEA|2008", "xx"), "2008 超音速");
});
