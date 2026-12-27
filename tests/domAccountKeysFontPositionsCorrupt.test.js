// B458 corrupt-input review: timeTravel/dom + accountKeys + fontCss + positions.
// Pure corrupt-input guards only: valid inputs byte-identical, corrupt inputs fall back to the
// existing default/empty/refusal shapes, never fabricating a node/key/font state/slot.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { $ } from "../js/ui/timeTravel/dom.js";
import {
  ACTIVE_ACCOUNT_KEY, ACCOUNTS_KEY, ACCOUNT_STORE_VERSION, CORRUPT_ACCOUNTS_KEY, GUEST_AXP_KEY,
} from "../js/data/accountKeys.js";
import { normalizePos } from "../js/data/positions.js";

test("anchor: valid lookup/keys/font/pos unchanged", () => {
  const node = { id: "tt-hq" };
  const root = { querySelector: (s) => (s === "#tt-hq" ? node : null) };
  assert.equal($("#tt-hq", root), node);
  assert.equal($("#missing", root), null);
  assert.deepEqual(
    [ACTIVE_ACCOUNT_KEY, ACCOUNTS_KEY, ACCOUNT_STORE_VERSION, CORRUPT_ACCOUNTS_KEY, GUEST_AXP_KEY],
    ["cls_active_account", "cls_accounts_v1", 1, "cls_accounts_v1_corrupt", "cls_guest_axp"],
  );
  const src = readFileSync(new URL("../js/fontCss.js", import.meta.url), "utf8");
  assert.doesNotMatch(src, /^\s*(import|export)\b/m, "classic script: no imports/exports");
  const link = { media: "print" };
  globalThis.document = { getElementById: (id) => (id === "font-css" ? link : null) };
  try { new Function(src)(); } finally { delete globalThis.document; }
  assert.equal(link.media, "all");
  for (const [pos, slot] of [["PG", "PG"], ["pg", "PG"], ["G", "SG"], ["F-C", "C"], ["Point Guard", "PG"], ["", "SF"]]) {
    assert.equal(normalizePos(pos), slot, `pos ${JSON.stringify(pos)}`);
  }
});

test("$: corrupt root/selector reads as no-match (null), never throws", () => {
  const root = { querySelector: () => ({}) };
  for (const badRoot of [null, undefined, {}, { querySelector: "x" }, 5, "root",
    { querySelector() { throw new Error("boom"); } },
    new Proxy({}, { get() { throw new Error("boom"); } })]) {
    // undefined root means the document default; in Node there is no document, so it too is null
    assert.equal($("#tt-hq", badRoot), null, `root ${typeof badRoot}`);
  }
  for (const badSel of [null, undefined, 5, Symbol("s"), ["#tt-hq"], { toString: () => "#tt-hq" }]) {
    assert.equal($(badSel, root), null, `selector ${typeof badSel}`);
  }
});

test("accountKeys: key constants are distinct non-empty strings, version a positive integer", () => {
  const keys = [ACTIVE_ACCOUNT_KEY, ACCOUNTS_KEY, CORRUPT_ACCOUNTS_KEY, GUEST_AXP_KEY];
  assert.equal(new Set(keys).size, keys.length);
  for (const k of keys) assert.match(k, /^cls_[a-z0-9_]+$/);
  assert.equal(Number.isSafeInteger(ACCOUNT_STORE_VERSION) && ACCOUNT_STORE_VERSION > 0, true);
});

test("fontCss: corrupt document/link never breaks boot", () => {
  const src = readFileSync(new URL("../js/fontCss.js", import.meta.url), "utf8");
  const run = (doc) => {
    if (doc === undefined) delete globalThis.document; else globalThis.document = doc;
    try { assert.doesNotThrow(() => new Function(src)()); } finally { delete globalThis.document; }
  };
  run(undefined);
  run(null);
  run({});
  run({ getElementById() { throw new Error("boom"); } });
  run({ getElementById: () => ({ set media(v) { throw new Error("boom"); } }) });
  run({ getElementById: () => "not-a-link" });
  run({ getElementById: () => null });
});

test("normalizePos: overlong string reads as missing (SF), never fabricates a slot from a stray letter", () => {
  assert.equal(normalizePos("x".repeat(100000) + "G"), "SF");
  assert.equal(normalizePos("G".repeat(100000)), "SF");
  assert.equal(normalizePos(" ".repeat(1000) + "C"), "SF");
});
