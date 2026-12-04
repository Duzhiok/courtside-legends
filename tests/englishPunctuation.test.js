/**
 * An English screen carries no full-width punctuation. The tactical-status browser QA (a screenshot, then a whole-screen check) found three hard-coded Chinese
 * marks in the English path: the rivalry report's challenge buttons `（15 pts）`, the rivals list `（VAN）`, and the signature-move feedback's closing `。`.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { rivalryReportHtml, rivalsPanelHtml } from "../js/ui/reborn/rivalryView.js";

const FULLWIDTH = /[\uff00-\uffef\u3000-\u303f]/;
const report = { gameId: "g1", year: 1997, rivalry: { formed: [], met: [], missed: [] }, opponents: [{ bref: "maybele01", name: "李·梅伯里", nameEn: "Lee Mayberry", pts: 15, min: 20, gs: 5 }] };
const reborn = { rivalries: { watch: {}, rivals: [{ bref: "abdursh01", name: "阿卜杜-拉希姆", nameEn: "Shareef Abdur-Rahim", team: "VAN", origin: "auto", since: { year: 1997, game: 3 }, meetings: [] }] } };

test("1. English challenge buttons use an ASCII parenthesis, Chinese keeps its own", () => {
  const en = rivalryReportHtml({ report, reborn: null, lang: "en" });
  assert.match(en, /Challenge Lee Mayberry \(15 pts\)/);
  assert.doesNotMatch(en, FULLWIDTH);
  const zh = rivalryReportHtml({ report, reborn: null, lang: "zh" });
  assert.match(zh, /下战书（15 分）/, "the Chinese screen is unchanged");
});

test("2. the English rivals list uses an ASCII parenthesis for the team, Chinese keeps its own", () => {
  const en = rivalsPanelHtml({ reborn, lang: "en" });
  assert.match(en, /Shareef Abdur-Rahim \(VAN\)/);
  assert.doesNotMatch(en, FULLWIDTH);
  assert.match(rivalsPanelHtml({ reborn, lang: "zh" }), /阿卜杜-拉希姆（VAN）/);
});

test("3. the signature-move feedback ends its English sentence with an ASCII full stop (it hard-coded the Chinese one)", async () => {
  const { describeSignatureFeedback } = await import("../js/ui/reborn/agencyView.js");
  const sig = { used: 2, left: 0, runs: [{ id: "stepback", fired: true, made: true, points: 3, auto: true }, { id: "stepback", fired: true, made: false, auto: false }], levels: {} };
  const en = describeSignatureFeedback(sig, "en");
  assert.equal(en.length, 2);
  for (const line of en) {
    assert.doesNotMatch(line, FULLWIDTH, line);
    assert.match(line, /\.$/);
  }
  assert.match(en[0], /and it fell \(3 pts\)\.$/);
  for (const line of describeSignatureFeedback(sig, "zh")) assert.match(line, /。$/, "Chinese keeps its own");
});
