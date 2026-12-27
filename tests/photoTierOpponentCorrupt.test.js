// B454: corrupt-input review of photoSource + leagueTierPref + opponentLabel.
// Valid input stays byte-identical; corrupt input falls back to the existing
// null / FIRST_CHOICE / "" shapes and never fabricates a credit file name, a
// tier, or an opponent label.
import test from "node:test";
import assert from "node:assert/strict";
import { wikimediaFile } from "../js/data/photoSource.js";
import { readTierPref, writeTierPref, FIRST_CHOICE, TIER_PREF_KEY } from "../js/myteam/leagueTierPref.js";
import { opponentLabel } from "../js/ui/opponentLabel.js";

const COMMONS = "https://thumb.wikimedia.org/wikipedia/commons/thumb/a/ab/";

test("photoSource: a real Commons URL still yields its file name byte-identically", () => {
  assert.equal(wikimediaFile(`${COMMONS}Shaq_Heat.jpg/330px-Shaq_Heat.jpg`), "Shaq Heat.jpg");
  assert.equal(wikimediaFile("https://upload.wikimedia.org/wikipedia/commons/a/ab/Shaq_Heat.jpg"), "Shaq Heat.jpg");
  // A credited name may carry a quote / unicode once percent-decoded: keep it.
  assert.equal(wikimediaFile(`${COMMONS}%22Quote%22_%C3%89mile.jpg`), '"Quote" Émile.jpg');
  assert.equal(wikimediaFile(`${COMMONS}Bad%ZZencoding.jpg`), "Bad%ZZencoding.jpg", "invalid percent-encoding keeps the raw segment");
  for (const junk of [undefined, null, 42, true, {}, [], Symbol("u"), "https://example.com/a/ab/X.jpg"]) {
    assert.equal(wikimediaFile(junk), null, String(junk));
  }
});

test("photoSource: an unbounded or impossible file name fabricates no credit name", () => {
  assert.equal(wikimediaFile(`${COMMONS}${"A".repeat(100000)}.jpg/330px-x.jpg`), null, "100k-char segment");
  assert.equal(wikimediaFile(`${COMMONS}${"A".repeat(300)}.jpg`), null, "longer than any Commons title");
  assert.equal(wikimediaFile(`${COMMONS}%3Csvg_onload%3Dalert(1)%3E.jpg`), null, "decoded HTML");
  assert.equal(wikimediaFile(`${COMMONS}a%0Ab.jpg`), null, "decoded control character");
  assert.equal(wikimediaFile(`${COMMONS}..%2F..%2Fetc.jpg`), null, "decoded path traversal");
  assert.equal(wikimediaFile(`${COMMONS}Shaq.jpg%23fragment`), null, "a fragment marker is not part of a file name");
  assert.equal(wikimediaFile(`${COMMONS}_.jpg`), " .jpg", "a leading space from an underscore is a real shape");
  assert.equal(wikimediaFile(`${COMMONS}_`), null, "nothing but whitespace is no file name");
});

test("leagueTierPref: corrupt storage/id fall back, never fabricate a tier (anchor)", () => {
  assert.equal(readTierPref({ getItem: () => "legends" }), "legends");
  assert.equal(readTierPref({ getItem: () => ({ toString: () => "legends" }) }), FIRST_CHOICE, "no coercion");
  assert.equal(readTierPref({ getItem: () => 123 }), FIRST_CHOICE);
  assert.equal(readTierPref({ getItem: () => "__proto__" }), FIRST_CHOICE);
  assert.equal(readTierPref(new Proxy({}, { get() { throw new Error("p"); } })), FIRST_CHOICE);
  const evil = {};
  Object.defineProperty(evil, "getItem", { get() { throw new Error("g"); } });
  assert.equal(readTierPref(evil), FIRST_CHOICE);
  assert.equal(readTierPref(null), FIRST_CHOICE);
  assert.equal(readTierPref("legends"), FIRST_CHOICE, "a primitive is not a store");
  let stored = null;
  assert.equal(writeTierPref("legends", { setItem(k, v) { stored = [k, v]; } }), true);
  assert.deepEqual(stored, [TIER_PREF_KEY, "legends"]);
  for (const junk of ["__proto__", "constructor", "", 42, null, { toString: () => "legends" }]) {
    assert.equal(writeTierPref(junk, { setItem() { throw new Error("must not be called"); } }), false, String(junk));
  }
  assert.equal(writeTierPref("legends", "str"), false);
  assert.equal(writeTierPref("legends", { setItem: "nope" }), false);
  assert.equal(writeTierPref("legends", new Proxy({}, { get() { throw new Error("p"); } })), false);
});

test("opponentLabel: known and unknown abbreviations still label byte-identically", () => {
  assert.equal(opponentLabel("SEA|2008", "zh"), "2008 超音速");
  assert.equal(opponentLabel("SEA|2008", "en"), "2008 SuperSonics");
  assert.equal(opponentLabel("ZZZ|1999", "zh"), "1999 ZZZ", "unknown abbreviation stays readable");
  assert.equal(opponentLabel("LAL", "zh"), "湖人");
  assert.equal(opponentLabel("sea|2008", "zh"), "2008 sea", "lowercase is unknown, not coerced to a known team");
  assert.equal(opponentLabel("SEA|2008", Symbol("lang")), "2008 超音速", "junk lang is not English");
  for (const junk of [undefined, null, 42, true, {}, [], Symbol("k"), "", "|2008", "__proto__|2008", "constructor", "toString|2008"]) {
    assert.equal(opponentLabel(junk, "zh"), junk === "__proto__|2008" ? "2008 __proto__" : junk === "constructor" ? "constructor" : junk === "toString|2008" ? "2008 toString" : "", String(junk));
  }
});

test("opponentLabel: an unbounded or non-abbreviation key fabricates no label", () => {
  assert.equal(opponentLabel(`${"Z".repeat(100000)}|2008`, "zh"), "", "100k-char abbreviation");
  assert.equal(opponentLabel(`${"Z".repeat(17)}|2008`, "zh"), "", "longer than any abbreviation");
  assert.equal(opponentLabel('"><svg onload=x>|2008', "zh"), "", "HTML is not an abbreviation");
  assert.equal(opponentLabel(" SEA |2008", "zh"), "", "whitespace padding is not an abbreviation");
  assert.equal(opponentLabel("SE A|2008", "zh"), "");
  assert.equal(opponentLabel("SEA\n|2008", "zh"), "", "control character");
});
