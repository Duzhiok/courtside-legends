// B183 slice 8: gold roster-card highlights reader (market roster, after the position rows).
// Rows live on the run/save-copy cards (slice 3); the market roster is the one gold surface that
// already receives them, and the panel sits outside the draggable owned cards.
import test from "node:test";
import assert from "node:assert/strict";
import { goldRosterHighlightsOf, goldRosterHighlightsHtml } from "../js/ui/goldRosterHighlightsView.js";
import { highlightLineHtml } from "../js/ui/reborn/highlightView.js";

const row = (n, over = {}) => ({
  gameId: `run-1:${n}`, opp: "星火联队", won: n % 2 === 0, played: true, min: 32,
  type: "scoring_hot", facts: [{ k: "pts", v: 30 + n }, { k: "fg", v: "11/18" }], secondary: [], ...over,
});
const dnp = (n) => row(n, { played: false, min: 0, type: "dnp", facts: [] });
const roster = () => [
  { id: "c1", name: "库里", nameEn: "Curry", pos: "PG", highlights: [row(1), dnp(2), row(3)] },
  { id: "c2", name: "詹姆斯", nameEn: "James", pos: "SF" }, // old save: no field yet
];
const goldRun = (players, over = {}) => ({ kind: "career", team: { bracketId: "you", players }, ...over });

test("roster reader: each gold player expandable, rows incl DNP via the shared renderer, zh/en", () => {
  const c = goldRun(roster());
  const zh = goldRosterHighlightsHtml(c, { visible: true, lang: "zh" });
  assert.match(zh, /data-testid="gold-roster-highlights"/);
  assert.match(zh, /阵容最近五场（金币晋级赛）/);
  assert.equal((zh.match(/data-testid="gold-roster-highlight"/g) || []).length, 2, "one expandable entry per roster player");
  assert.equal((zh.match(/data-testid="highlight"/g) || []).length, 3, "three stored rows rendered");
  assert.match(zh, /data-type="dnp" data-played="0"/, "DNP row shown, not skipped");
  assert.match(zh, /没上场/);
  // the exact shared row renderer, not a fork: its output appears verbatim
  const rows = goldRosterHighlightsOf(c, { visible: true })[0].rows;
  assert.ok(zh.includes(highlightLineHtml(rows[0], "zh")), "row HTML is highlightLineHtml's own output");
  // facts before the type name
  const line = zh.slice(zh.indexOf('data-testid="highlight"'));
  assert.ok(line.indexOf("31 分") < line.indexOf("得分大火"), "facts first, type name second");

  const en = goldRosterHighlightsHtml(c, { visible: true, lang: "en" });
  assert.match(en, /Roster's last five games \(Gold Ladder\)/);
  assert.match(en, /Curry · PG/);
  assert.match(en, /Did not play/);
  assert.doesNotMatch(en, /阵容最近五场|没上场|得分大火/, "no Chinese chrome in English");
});

test("honest empty state per player with no rows; no roster means no panel", () => {
  const c = goldRun(roster());
  assert.match(goldRosterHighlightsHtml(c, { visible: true, lang: "zh" }), /还没有记录——打完第一场后开始记/);
  assert.match(goldRosterHighlightsHtml(c, { visible: true, lang: "en" }), /No games recorded yet/);
  assert.equal(goldRosterHighlightsHtml(goldRun([]), { visible: true }), "");
  assert.equal(goldRosterHighlightsHtml(null, { visible: true }), "");
  assert.equal(goldRosterHighlightsHtml({ kind: "career" }, { visible: true }), "");
});

test("foreign/guest (not visible) and duel/ranked kinds show nothing; corrupt rows read empty; cap and order as stored", () => {
  const c = goldRun(roster());
  assert.equal(goldRosterHighlightsOf(c, { visible: false }), null, "another account's / the guest's run is never read");
  assert.equal(goldRosterHighlightsHtml(c, { visible: false }), "");
  assert.equal(goldRosterHighlightsHtml(c), "", "visibility defaults closed");
  for (const kind of ["duel", "ranked", undefined]) {
    const other = goldRun(roster(), { kind });
    assert.equal(goldRosterHighlightsOf(other, { visible: true }), null, `kind=${kind} never shows gold rows`);
    assert.equal(goldRosterHighlightsHtml(other, { visible: true }), "");
  }

  const messy = [
    { id: "c1", name: "甲", nameEn: "A", pos: "PG", highlights: [row(1), { bogus: true }, row(2, { type: "nope" }), "junk", null, row(3), row(4), row(5), row(6), row(7)] },
    { id: "c2", name: "乙", nameEn: "B", pos: "C", highlights: "not-an-array" },
    null, "junk",
  ];
  const got = goldRosterHighlightsOf(goldRun(messy), { visible: true });
  assert.deepEqual(got.map((p) => p.id), ["c1", "c2"], "corrupt roster entries dropped");
  assert.deepEqual(got[0].rows.map((r) => r.gameId), ["run-1:3", "run-1:4", "run-1:5", "run-1:6", "run-1:7"], "last five, stored order, corrupt rows dropped");
  assert.deepEqual(got[1].rows, []);
  assert.doesNotThrow(() => goldRosterHighlightsHtml(goldRun(messy), { visible: true }));
});

test("read-only: rendering never mutates the save-copy cards or their rows", () => {
  const players = roster();
  const before = JSON.stringify(players);
  const c = goldRun(players);
  goldRosterHighlightsHtml(c, { visible: true, lang: "zh" });
  goldRosterHighlightsHtml(c, { visible: true, lang: "en" });
  assert.equal(JSON.stringify(players), before);
});
