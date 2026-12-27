// B456: corrupt-input review of js/data/bodyRange.js, js/data/playoffRounds.js,
// js/ui/foldedNote.js, js/data/feedbackTransport.js. Valid inputs byte-identical;
// corrupt inputs fall back to existing empty/null/no-shift shapes, never fabricate.
import test from "node:test";
import assert from "node:assert/strict";
import { HEIGHT_RANGE, WEIGHT_RANGE, BODY_SHIFT_PER_CM } from "../js/data/bodyRange.js";
import { PLAYOFF_ROUND_NAMES } from "../js/data/playoffRounds.js";
import { foldedNoteHtml } from "../js/ui/foldedNote.js";
import { getFeedbackTransport, setFeedbackTransport } from "../js/data/feedbackTransport.js";

test("anchor: body ranges, shifts and round names unchanged and frozen", () => {
  assert.deepEqual({ ...HEIGHT_RANGE }, { min: 175, max: 229 });
  assert.deepEqual({ ...WEIGHT_RANGE }, { min: 65, max: 160 });
  assert.deepEqual({ ...BODY_SHIFT_PER_CM },
    { speed: -0.45, pass: -0.1, steal: -0.2, block: 0.35, rebound: 0.3, paint: 0.15 });
  assert.deepEqual(PLAYOFF_ROUND_NAMES.map((r) => [r.zh, r.en]), [
    ["首轮", "First round"], ["分区半决赛", "Conference semifinals"],
    ["分区决赛", "Conference finals"], ["总决赛", "NBA Finals"],
  ]);
  for (const o of [HEIGHT_RANGE, WEIGHT_RANGE, BODY_SHIFT_PER_CM, PLAYOFF_ROUND_NAMES, ...PLAYOFF_ROUND_NAMES]) {
    assert.ok(Object.isFrozen(o));
  }
});

test("bodyRange/playoffRounds: prototype keys fabricate no shift or label", () => {
  // Callers do (BODY_SHIFT_PER_CM[attribute] || 0) * (heightCm - 200): a prototype
  // hit is a function/object, so the product was NaN and poisoned the cap.
  for (const key of ["constructor", "toString", "valueOf", "hasOwnProperty", "__proto__"]) {
    assert.equal(BODY_SHIFT_PER_CM[key], undefined, key);
    assert.equal(HEIGHT_RANGE[key], undefined, key);
    assert.equal(WEIGHT_RANGE[key], undefined, key);
    for (const round of PLAYOFF_ROUND_NAMES) assert.equal(round[key], undefined, key);
  }
});

test("foldedNoteHtml: valid note unchanged; oversized summary/html render empty, not truncated markup", () => {
  assert.equal(
    foldedNoteHtml("这是怎么判断的", "正文 <b>加粗</b>"),
    '<details class="folded-note"><summary class="tiny">这是怎么判断的</summary><p class="tiny">正文 <b>加粗</b></p></details>',
  );
  const huge = "x".repeat(100000);
  assert.equal(
    foldedNoteHtml(huge, "正文"),
    '<details class="folded-note"><summary class="tiny"></summary><p class="tiny">正文</p></details>',
  );
  assert.equal(
    foldedNoteHtml("标题", huge),
    '<details class="folded-note"><summary class="tiny">标题</summary><p class="tiny"></p></details>',
  );
});

test("feedbackTransport: real adapters register; junk, classes and revoked proxies stay unregistered", async () => {
  try {
    const adapter = async () => true;
    setFeedbackTransport(adapter);
    assert.equal(getFeedbackTransport(), adapter);
    const syncAdapter = () => true;
    setFeedbackTransport(syncAdapter);
    assert.equal(getFeedbackTransport(), syncAdapter);
    for (const junk of [null, undefined, "fn", 42, true, {}, [adapter], Symbol("s")]) {
      setFeedbackTransport(junk);
      assert.equal(getFeedbackTransport(), null, String(typeof junk));
    }
    // A class is typeof "function" but cannot be called as a sender: registering
    // one would light up Submit for a transport that can never send.
    class NotASender {}
    setFeedbackTransport(NotASender);
    assert.equal(getFeedbackTransport(), null);
    const { proxy, revoke } = Proxy.revocable(async () => true, {});
    revoke();
    assert.doesNotThrow(() => setFeedbackTransport(proxy));
    assert.equal(getFeedbackTransport(), null);
  } finally {
    setFeedbackTransport(null);
  }
  assert.equal(getFeedbackTransport(), null);
});
