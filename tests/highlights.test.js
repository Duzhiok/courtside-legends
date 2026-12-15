/**
 * B183 / B3: player game highlights, first slice. The classifier is the form system's (one opinion of a night), a highlight is type + facts derived from a
 * log row, DNP and older rows are honest, and the panel renders both languages from the same data.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { seasonToCard } from "../js/data/players.js";
import { gameNote, gameType, rateGame } from "../js/engine/formRating.js";
import { HIGHLIGHT_GAMES, appendHighlight, cleanHighlights, hasFullLine, highlightOf, recentHighlights, recordTeamHighlights } from "../js/engine/highlights.js";
import { highlightLineHtml, highlightsHtml } from "../js/ui/reborn/highlightView.js";
import { buildPlayerDetailModel, cardTabHtml } from "../js/ui/playerDetail.js";

const ROWS = JSON.parse(readFileSync(new URL("../js/data/roster.json", import.meta.url), "utf8")).players;
const cardFor = (bref, season) => seasonToCard(ROWS.find((r) => r.bref === bref && r.season === season));
const CURRY = cardFor("curryst01", 2016);
const DUNCAN = cardFor("duncati01", 2003);
const row = (over = {}) => ({ year: 2016, game: 1, gameId: "g1", opp: "LAL", home: true, won: true, min: 34, pts: 18, reb: 5, ast: 5, stl: 1, blk: 0, tov: 2, fgm: 7, fga: 15, ...over });

test("1. one classifier: gameType is the old gameNote's decision, id for id (a hand-built rating per type)", () => {
  const base = { rated: true, min: 30, pts: 12, scoring: 0, playmaking: 0, rebounding: 0, rimProtection: 0, perimeter: 0, offense: 0, defense: 0, total: 0, efficiency: 0 };
  const cases = [
    [{ rated: false, min: 0 }, "dnp", "未出场"], [{ rated: false, min: 3 }, "limited", "出场有限"],
    [{ total: 12, scoring: 5, playmaking: 3, offense: 8, defense: 4 }, "all_round", "全能爆发"], [{ scoring: 6, offense: 6, defense: -4 }, "offense_only", "攻强守弱"],
    [{ scoring: 9, offense: 9 }, "scoring_hot", "得分大火"], [{ playmaking: 9, offense: 9 }, "orchestrator", "组织统治"], [{ rimProtection: 4, rebounding: 2, defense: 6 }, "rim", "护框统治"],
    [{ rebounding: 5, defense: 5 }, "glass", "篮板统治"], [{ perimeter: 5, defense: 5 }, "lockdown", "防守锁死"], [{ offense: -5, defense: 3 }, "defense_only", "攻弱守强"],
    [{ pts: 22, efficiency: -5 }, "volume_inefficient", "高产低效"], [{ scoring: 5, offense: 5 }, "efficient", "进攻高效"], [{ playmaking: 5, offense: 5 }, "connector", "串联出色"],
    [{ defense: 4 }, "defensive_duty", "防守尽责"], [{ offense: -7 }, "cold", "进攻哑火"], [{ scoring: 2, playmaking: -6, offense: -4 }, "sloppy", "传导不顺"], [{ total: -7 }, "poor", "表现低迷"], [{}, "steady", "平稳"],
  ];
  for (const [over, type, note] of cases) {
    const r = { ...base, ...over };
    assert.equal(gameType(r), type, type);
    assert.equal(gameNote(r), note, `${type} keeps its saved label ${note}`);
  }
  assert.equal(new Set(cases.map((c) => c[1])).size, 18, "all eighteen types are pinned");
});

test("2. DNP and a few minutes are told as what they are, with no invented numbers", () => {
  const dnp = highlightOf(CURRY, row({ min: 0, pts: 0, reb: 0, ast: 0, stl: 0, blk: 0, tov: 0, fgm: 0, fga: 0 }));
  assert.deepEqual([dnp.type, dnp.played, dnp.facts, dnp.secondary], ["dnp", false, [], []]);
  // an OLD row (no steals / blocks / field goals kept) of a game he sat out is still "did not play", not "older game"
  const oldDnp = highlightOf(CURRY, { year: 2016, game: 9, opp: "BOS", won: false, min: 0, pts: 0, reb: 0, ast: 0 });
  assert.deepEqual([oldDnp.type, oldDnp.played], ["dnp", false]);
  const cameo = highlightOf(CURRY, row({ min: 3, pts: 2, fgm: 1, fga: 2 }));
  assert.equal(cameo.type, "limited");
  assert.deepEqual(cameo.facts, [{ k: "min", v: 3 }]);
});

test("3. a log row from before the line was complete is the line it has: unknown is not zero, and it is not classified", () => {
  const old = { year: 2016, game: 2, opp: "BOS", won: false, min: 30, pts: 11, reb: 4, ast: 2 };
  assert.equal(hasFullLine(old), false);
  const h = highlightOf(CURRY, old);
  assert.equal(h.type, null);
  assert.deepEqual(h.facts.map((f) => f.k), ["pts", "reb", "ast"]);
  const sparse = highlightOf(CURRY, { ...old, ast: undefined });
  assert.deepEqual(sparse.facts.map((f) => f.k), ["pts", "reb"], "a field the log never kept is not shown as 0");
  assert.equal(hasFullLine(row()), true);
});

test("4. real classification on real cards: a scorer's big night, a big man's glass night; facts are the box line", () => {
  const hot = highlightOf(CURRY, row({ min: 36, pts: 46, reb: 4, ast: 4, stl: 1, tov: 2, fgm: 17, fga: 26 }));
  assert.ok(["scoring_hot", "all_round", "offense_only"].includes(hot.type), `46 points is a scoring story (offense_only when the defence line is poor, as it is here): ${hot.type}`);
  assert.deepEqual(hot.facts.find((f) => f.k === "pts"), { k: "pts", v: 46 });
  const glass = highlightOf(DUNCAN, row({ min: 38, pts: 8, reb: 24, ast: 2, blk: 3, stl: 0, tov: 1, fgm: 3, fga: 9 }));
  assert.ok(["glass", "rim"].includes(glass.type), glass.type);
  const quiet = highlightOf(CURRY, row({ min: 30, pts: 4, reb: 1, ast: 1, stl: 0, tov: 4, fgm: 1, fga: 11 }));
  assert.ok(["cold", "poor", "sloppy", "steady"].includes(quiet.type), quiet.type);
  assert.deepEqual(quiet.secondary, [], "a quiet or bad night has no second story");
});

test("5. at most two secondary stories, never repeating the main one, never on a quiet type", () => {
  const big = highlightOf(DUNCAN, row({ min: 40, pts: 30, reb: 20, ast: 8, stl: 3, blk: 6, tov: 1, fgm: 12, fga: 18 }));
  assert.ok(big.secondary.length <= 2);
  assert.equal(new Set(big.secondary).size, big.secondary.length);
  const covers = { scoring_hot: "scoring", efficient: "scoring", all_round: "scoring", offense_only: "scoring", orchestrator: "playmaking", connector: "playmaking", glass: "glass", rim: "rim", lockdown: "lockdown" };
  if (covers[big.type]) assert.ok(!big.secondary.includes(covers[big.type]), "the main story is not told twice");
});

test("5b. over a whole grid of nights, a quiet type never carries a second story - and the grid really contains nights that would have had one", () => {
  const QUIET = new Set(["steady", "limited", "dnp", "poor", "cold", "sloppy"]);
  let wouldHave = 0;
  for (const card of [CURRY, DUNCAN]) {
    for (let reb = 0; reb <= 20; reb += 2) for (let pts = 0; pts <= 30; pts += 5) for (let blk = 0; blk <= 4; blk += 2) for (let ast = 0; ast <= 12; ast += 3) {
      const r = row({ min: 30, pts, reb, ast, blk, stl: 1, tov: 2, fgm: Math.round(pts / 2.3), fga: Math.max(1, Math.round(pts / 1.1)) });
      const h = highlightOf(card, r);
      if (!QUIET.has(h.type)) continue;
      assert.deepEqual(h.secondary, [], `${h.type} at ${pts}/${reb}/${ast}/${blk}`);
      const g = rateGame(card, r);
      if (g.scoring >= 4 || g.playmaking >= 4 || g.rebounding >= 3 || g.rimProtection >= 2 || g.perimeter >= 3) wouldHave += 1;
    }
  }
  assert.ok(wouldHave > 0, "the grid has quiet-typed nights whose categories alone would have made a second story");
});

test("6. the last five team games, oldest first, DNP rows included; empty log is empty", () => {
  const log = Array.from({ length: 8 }, (_, i) => row({ game: i + 1, gameId: `g${i + 1}`, min: i === 6 ? 0 : 30, won: i % 2 === 0 }));
  const list = recentHighlights(CURRY, log);
  assert.equal(list.length, HIGHLIGHT_GAMES);
  assert.deepEqual(list.map((h) => h.game), [4, 5, 6, 7, 8]);
  assert.equal(list[3].type, "dnp", "game 7 was a DNP and is in the strip");
  assert.deepEqual(recentHighlights(CURRY, []), []);
  assert.deepEqual(recentHighlights(CURRY, null), []);
});

test("7. information only: the card and the log rows are not touched", () => {
  const log = [row(), row({ game: 2, gameId: "g2" })];
  const before = JSON.stringify([CURRY, log]);
  recentHighlights(CURRY, log);
  assert.equal(JSON.stringify([CURRY, log]), before);
});

test("8. the panel: facts first, the type's name second, both languages from the same data; a language switch re-renders", () => {
  const log = [row({ gameId: "a", game: 1, won: true, min: 36, pts: 46, fgm: 17, fga: 26 }), row({ gameId: "b", game: 2, won: false, min: 0, pts: 0, reb: 0, ast: 0, stl: 0, blk: 0, tov: 0, fgm: 0, fga: 0 }), { year: 2016, game: 3, opp: "BOS", won: true, min: 20, pts: 9, reb: 3, ast: 1 }];
  const reborn = { player: { seasonLog: log } };
  const en = highlightsHtml({ reborn, card: CURRY, lang: "en" });
  const zh = highlightsHtml({ reborn, card: CURRY, lang: "zh" });
  assert.match(en, /Last five games · 2W 1L/);
  assert.match(zh, /最近五场 · 2胜 1负/);
  assert.match(en, /46 pts · 17\/26 FG <small>(Scoring burst|All-around night|Offence only)/, "numbers before the name");
  assert.match(en, /Did not play/);
  assert.match(en, /older game: basic line only/);
  assert.match(zh, /没上场/);
  assert.doesNotMatch(en, /[\u3000-\u303f\u3400-\u9fff\uff00-\uffef]/, "no Chinese or full-width punctuation in English");
  assert.match(zh, /[\u4e00-\u9fff]/);
  assert.equal((en.match(/data-testid="highlight"/g) || []).length, 3);
  assert.equal(highlightsHtml({ reborn: { player: { seasonLog: [] } }, card: CURRY, lang: "en" }), "", "no games, no panel");
  assert.equal(highlightsHtml({ reborn, card: null, lang: "en" }), "");
});

test("9. a hostile opponent id is escaped", () => {
  const html = highlightLineHtml(highlightOf(CURRY, row({ opp: "<img src=x onerror=alert(1)>" })), "en");
  assert.doesNotMatch(html, /<img/);
  assert.match(html, /&lt;img/);
});

// ---------------------------------------------------------------- slice 2: stored rows (My Team first)

const storedRow = (gameId, over = {}) => highlightOf(CURRY, row({ gameId, ...over }));

test("10. stored rows: append keeps the last five, oldest dropped, and never mutates the input array", () => {
  let rows = [];
  for (let i = 1; i <= 7; i++) rows = appendHighlight(rows, storedRow(`g${i}`));
  assert.deepEqual(rows.map((r) => r.gameId), ["g3", "g4", "g5", "g6", "g7"]);
  const before = JSON.stringify(rows);
  const next = appendHighlight(rows, storedRow("g8"));
  assert.equal(JSON.stringify(rows), before, "append is pure");
  assert.deepEqual(next.map((r) => r.gameId), ["g4", "g5", "g6", "g7", "g8"]);
  // stored as type + facts only: no prose sentence rides along
  assert.deepEqual(Object.keys(rows[0]).sort(), ["facts", "gameId", "min", "opp", "played", "secondary", "type", "won"]);
});

test("11. stored rows: re-settling the same gameId neither duplicates nor replaces the row", () => {
  const rows = appendHighlight([], storedRow("g1", { pts: 18 }));
  const again = appendHighlight(rows, storedRow("g1", { pts: 50, fgm: 20, fga: 25 }));
  assert.equal(again.length, 1);
  assert.deepEqual(again, rows, "the first settlement stands");
});

test("12. stored rows: DNP is a row; an old save without the field reads empty; corrupt/foreign rows are dropped, not thrown on", () => {
  const dnp = appendHighlight([], storedRow("g1", { min: 0, pts: 0, reb: 0, ast: 0, stl: 0, blk: 0, tov: 0, fgm: 0, fga: 0 }));
  assert.deepEqual(dnp.map((r) => [r.type, r.played, r.facts]), [["dnp", false, []]]);
  assert.deepEqual(cleanHighlights(undefined), [], "no field (old save)");
  assert.deepEqual(cleanHighlights({}), [], "card without the field");
  assert.deepEqual(cleanHighlights("garbage"), []);
  const mixed = cleanHighlights([
    storedRow("ok"),
    null, 42, "x", [], { gameId: "no-type" },
    { gameId: "bad-type", type: "mvp_forever", min: 30, facts: [] },
    { gameId: "prose", type: "steady", min: 30, facts: [{ k: "note", v: "he was great" }] },
    { gameId: "neg", type: "steady", min: -5, facts: [] },
    { gameId: "dnp-with-min", type: "dnp", min: 12, facts: [] },
    { ...storedRow("ok"), facts: [{ k: "pts", v: 99 }] }, // duplicate gameId: first wins
    { ...storedRow("extra"), sentence: "a whole story", rating: 99 }, // foreign fields are stripped, row kept
  ]);
  assert.deepEqual(mixed.map((r) => r.gameId), ["ok", "extra"]);
  assert.equal(mixed[0].facts.find((f) => f.k === "pts").v, 18);
  assert.equal("sentence" in mixed[1], false);
  assert.equal("rating" in mixed[1], false);
});

test("13. recordTeamHighlights: writes only each season copy's highlights (DNP + missing-from-box included); base card and form state untouched", () => {
  const seasonCopy = structuredClone(CURRY);
  const bench = structuredClone(DUNCAN);
  const absent = { ...structuredClone(CURRY), id: "absent-1" };
  const baseBefore = JSON.stringify(CURRY);
  const stats = { min: 36, pts: 46, reb: 4, ast: 4, stl: 1, blk: 0, tov: 2, fgm: 17, fga: 26 };
  const roster = [{ id: seasonCopy.id, stats }, { id: bench.id, stats: { ...stats, min: 0, pts: 0, reb: 0, ast: 0, fgm: 0, fga: 0 } }];
  assert.equal(recordTeamHighlights([seasonCopy, bench, absent], roster, { gameId: "s:1", opp: "LAL", won: true }), 3);
  assert.equal(seasonCopy.highlights.length, 1);
  assert.equal(seasonCopy.highlights[0].opp, "LAL");
  assert.equal(bench.highlights[0].type, "dnp", "min 0 is a DNP row");
  assert.equal(absent.highlights[0].type, "dnp", "not in the box at all is still a team game sat out");
  assert.equal(recordTeamHighlights([seasonCopy, bench, absent], roster, { gameId: "s:1", opp: "LAL", won: true }), 0, "same game again: nobody gets a second row");
  assert.equal(seasonCopy.highlights.length, 1);
  assert.equal(JSON.stringify(CURRY), baseBefore, "the shared base-library card is never written");
  assert.equal("highlights" in CURRY, false);
  for (const p of [seasonCopy, bench, absent]) {
    assert.equal("recentGames" in p, false, "form's input is not touched");
    assert.equal("confidence" in p && p.confidence !== CURRY.confidence && p.id === seasonCopy.id, false);
  }
});

test("14. reader: the detail page's My Card tab shows the stored last five facts-first in both languages, and an honest empty state", () => {
  const account = { playerIds: [CURRY.id], cardMods: {}, gacha: { souls: {} } };
  const rows = [storedRow("s:1", { pts: 46, fgm: 17, fga: 26 }), storedRow("s:2", { min: 0, pts: 0, reb: 0, ast: 0, stl: 0, blk: 0, tov: 0, fgm: 0, fga: 0, won: false })];
  const model = buildPlayerDetailModel({ card: CURRY, ovr: 95, account, highlights: rows });
  const zh = cardTabHtml(model, "zh");
  const en = cardTabHtml(model, "en");
  assert.match(zh, /最近五场（我的赛季）/);
  assert.match(en, /Last five games \(My Team season\)/);
  assert.match(en, /46 pts · 17\/26 FG <small>(Scoring burst|All-around night|Offence only)/, "facts before the type name");
  assert.match(zh, /没上场/, "the DNP row is shown as it is");
  assert.match(en, /Did not play/);
  assert.doesNotMatch(en.split('data-testid="pd-highlights"')[1], /[\u3000-\u303f\u3400-\u9fff\uff00-\uffef]/, "no Chinese in the English highlights section (the card identity line above it is pre-existing)");
  const empty = cardTabHtml(buildPlayerDetailModel({ card: CURRY, ovr: 95, account }), "en");
  assert.match(empty, /No last-five record yet/);
  assert.equal((empty.match(/data-testid="highlight"/g) || []).length, 0);
  // a season copy opened directly carries its own rows
  const direct = buildPlayerDetailModel({ card: { ...CURRY, highlights: rows }, ovr: 95, account });
  assert.equal(direct.highlights.length, 2);
});
