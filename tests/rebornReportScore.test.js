/** The report shows the score from his side: his team first, so "W" always sits next to the bigger first number, at home and away. */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRebornState } from "../js/reborn/identity.js";
import { buildSeason, playGame } from "../js/reborn/season.js";
import { rebornReportHtml } from "../js/ui/reborn/rebornView.js";

const ROWS = JSON.parse(readFileSync(new URL("../js/data/roster.json", import.meta.url), "utf8")).players;
const CJK = /[\u3400-\u9fff\u3000-\u303f\uff00-\uffef]/;

test("the score reads his team first, at home and away, and the English report has no full-width punctuation", async () => {
  let reborn = createRebornState("report-score-1", ROWS);
  const season = { ...buildSeason(reborn, ROWS), league: false };
  const seen = { home: 0, away: 0 };
  for (let i = 0; i < 8; i++) {
    const out = await playGame(reborn, season, ROWS, {});
    reborn = out.reborn;
    const r = out.report;
    seen[r.home ? "home" : "away"] += 1;
    const html = rebornReportHtml({ report: r, lang: "en" });
    const m = html.match(/(\d+)–(\d+) ([WL])/);
    assert.ok(m, `a score and a result in the report: ${html.slice(0, 160)}`);
    const mine = r.home ? r.score.home : r.score.away;
    const theirs = r.home ? r.score.away : r.score.home;
    assert.deepEqual([Number(m[1]), Number(m[2])], [mine, theirs], `${r.home ? "home" : "away"} game: his score first`);
    assert.equal(m[3] === "W", mine > theirs, "W exactly when his first number is the bigger one");
    assert.equal(r.won, mine > theirs, "and that is what the engine says he did");
    assert.ok(!CJK.test(html.replace(/<[^>]*>/g, "")), `English is English: ${(html.match(CJK) || [""])[0]}`);
  }
  assert.ok(seen.home > 0 && seen.away > 0, `both venues were covered (${JSON.stringify(seen)})`);
});
