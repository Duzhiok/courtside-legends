/**
 * B183 / B3: player game highlights, first slice. The classifier is the form system's (one opinion of a night), a highlight is type + facts derived from a
 * log row, DNP and older rows are honest, and the panel renders both languages from the same data.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { seasonToCard } from "../js/data/players.js";
import { gameNote, gameType, rateGame } from "../js/engine/formRating.js";
import { GO_AHEAD_COUNT, HIGHLIGHT_GAMES, Q4_BURST_PTS, SIG_MOMENT_COUNT, TAKEOVER_STREAK, appendHighlight, cleanHighlights, goAheadCountOf, hasFullLine, highlightOf, makeStreakOf, quarterSplitOf, recentHighlights, recordTeamHighlights, signatureCountOf } from "../js/engine/highlights.js";
import { SKILL_PACKS } from "../js/data/skills.js";
import { GameSim } from "../js/engine/sim.js";
import { seededStream } from "../js/core/seededRandom.js";
import { realTeam } from "./helpers/realGame.js";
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

// ---------------------------------------------------------------- slice 9: the fourth-quarter burst (engine counter)

test("15. the counter: a real seeded game's quarter splits sum to every man's points; only the final snapshot carries them", () => {
  const sim = new GameSim({ home: realTeam("CHI", 1996), away: realTeam("SEA", 1996), youSide: "home", injuries: false, speed: 3, rng: seededStream(4242), onEvent: () => {}, onTick: () => {}, onEnd: () => {} });
  const mid = sim.snapshot();
  assert.equal("qpts" in mid.home.roster[0], false, "mid-game snapshots (every event/tick) are byte-for-byte what they were");
  const snap = sim.runFast();
  let scorers = 0;
  for (const side of ["home", "away"]) {
    for (const p of sim[side].roster) {
      assert.equal(p.qpts.length, 5);
      assert.equal(p.qpts.reduce((a, b) => a + b, 0), p.stats.pts, `${p.id}: quarters sum to points (field goals and free throws both counted)`);
      if (p.stats.pts > 0) scorers += 1;
      const entry = snap[side].roster.find((x) => x.id === p.id);
      assert.deepEqual(entry.qpts, p.qpts, "the final snapshot settlement reads carries the split");
      assert.equal("qpts" in entry.stats, false, "never inside stats: the box-line golden checksums hash every stats value");
    }
    const teamQ = [0, 1, 2, 3, 4].map((q) => sim[side].roster.reduce((a, p) => a + p.qpts[q], 0));
    assert.equal(teamQ.reduce((a, b) => a + b, 0), sim.score[side], "the splits add up to the team score");
  }
  assert.ok(scorers >= 10, "the game really had scorers to count");
});

test("16. a game resumed from a save written before the counter existed: no crash, and a short split reads unknown", () => {
  const sim = new GameSim({ home: realTeam("CHI", 1996), away: realTeam("SEA", 1996), youSide: "home", injuries: false, speed: 3, rng: seededStream(777), onEvent: () => {}, onTick: () => {}, onEnd: () => {} });
  sim.running = true;
  for (let i = 0; i < 200 && sim.score.home + sim.score.away === 0; i++) sim.step();
  assert.ok(sim.score.home + sim.score.away > 0, "someone scored before the save");
  const saved = sim.exportState();
  for (const side of [saved.home, saved.away]) for (const p of side.roster) delete p.qpts; // the old save's shape
  const resumed = GameSim.fromSave(saved, { onEvent: () => {}, onTick: () => {}, onEnd: () => {} });
  resumed.runFast();
  let short = 0;
  for (const side of [resumed.home, resumed.away]) for (const p of side.roster) {
    const sum = (p.qpts || []).reduce((a, b) => a + b, 0);
    assert.ok(sum <= p.stats.pts, "the counter only ever counts from the resume on");
    if (sum !== p.stats.pts) {
      short += 1;
      assert.equal(quarterSplitOf({ pts: p.stats.pts, qpts: p.qpts }), null, "a split short of the points is unknown, never a fabricated no-burst");
    }
  }
  assert.ok(short > 0, "the pre-save scorers really are short");
});

test("17. burst classification: 10 in the fourth takes a quiet night's headline; 9 does not; next to a real story it is the first secondary", () => {
  assert.equal(Q4_BURST_PTS, 10, "the measured threshold (scripts/measure/highlight-q4.mjs)");
  const quiet = row({ qpts: [2, 3, 3, 10, 0] }); // 18 pts, a poor/cold line without the split
  assert.notEqual(highlightOf(CURRY, row()).type, "q4_burst");
  const burst = highlightOf(CURRY, quiet);
  assert.equal(burst.type, "q4_burst", "on a quiet night the burst is the story");
  assert.deepEqual(burst.facts, [{ k: "q4pts", v: 10 }, { k: "pts", v: 18 }], "facts first: the fourth-quarter figure, then the night");
  const nine = highlightOf(CURRY, row({ pts: 17, qpts: [2, 3, 3, 9, 0] }));
  assert.notEqual(nine.type, "q4_burst", "9 in the fourth is below the threshold");
  assert.ok(!nine.secondary.includes("q4burst"));
  // overtime is its own figure, never folded into the fourth
  const ot = highlightOf(CURRY, row({ pts: 22, fgm: 8, fga: 17, qpts: [2, 3, 3, 10, 4] }));
  assert.deepEqual([ot.type, ot.facts], ["q4_burst", [{ k: "q4pts", v: 10 }, { k: "otpts", v: 4 }, { k: "pts", v: 22 }]]);
  const otOnly = highlightOf(CURRY, row({ pts: 22, fgm: 8, fga: 17, qpts: [4, 4, 4, 2, 8] }));
  assert.notEqual(otOnly.type, "q4_burst", "8 in overtime is not a fourth-quarter burst");
  // a cameo that explodes in the fourth is a burst, not "limited minutes"
  const cameo = highlightOf(CURRY, row({ min: 4, pts: 10, reb: 0, ast: 0, stl: 0, tov: 0, fgm: 4, fga: 5, qpts: [0, 0, 0, 10, 0] }));
  assert.equal(cameo.type, "q4_burst");
  // next to a real main story: first secondary, its figure appended to the facts, cap still two
  const hot = highlightOf(CURRY, row({ min: 36, pts: 46, reb: 4, ast: 4, fgm: 17, fga: 26, qpts: [10, 10, 11, 15, 0] }));
  assert.notEqual(hot.type, "q4_burst");
  assert.equal(hot.secondary[0], "q4burst");
  assert.ok(hot.secondary.length <= 2);
  assert.deepEqual(hot.facts.at(-1), { k: "q4pts", v: 15 }, "the second story carries its number");
});

test("18. unknown split, corrupt split, split that does not sum: exactly the highlight the box line alone gives", () => {
  const plain = highlightOf(CURRY, row());
  for (const qpts of [undefined, null, "10", [8, 10], [2, 3, 3, "10", 0], [2, 3, 3, 10, -1], [2, 3, 3, 10.5, -0.5], [2, 3, 3, 10, 0, 0]]) {
    assert.deepEqual(highlightOf(CURRY, row({ qpts })), plain, `qpts=${JSON.stringify(qpts)} is unknown, not zero and not a burst`);
  }
  assert.deepEqual(highlightOf(CURRY, row({ pts: 25, qpts: [2, 3, 3, 10, 0] })), highlightOf(CURRY, row({ pts: 25 })), "a split short of the points proves nothing");
  assert.equal(quarterSplitOf(row({ qpts: [2, 3, 3, 10, 0] })).join(","), "2,3,3,10,0");
  assert.equal(quarterSplitOf(null), null);
  // an old log row (no full line) stays unclassified even if a split somehow rides along
  const old = highlightOf(CURRY, { year: 2016, game: 2, opp: "BOS", won: false, min: 30, pts: 18, reb: 4, ast: 2, qpts: [2, 3, 3, 10, 0] });
  assert.equal(old.type, null);
});

test("19. stored burst rows round-trip; the shared recorder picks the split up, and a box without it records as before", () => {
  const main = appendHighlight([], highlightOf(CURRY, row({ gameId: "b1", qpts: [2, 3, 3, 10, 0] })));
  assert.deepEqual(cleanHighlights(main), main, "a q4_burst row survives cleaning verbatim");
  assert.equal(main[0].type, "q4_burst");
  const second = appendHighlight([], highlightOf(CURRY, row({ gameId: "b2", min: 36, pts: 46, reb: 4, ast: 4, fgm: 17, fga: 26, qpts: [10, 10, 11, 15, 0] })));
  assert.deepEqual(cleanHighlights(second), second, "a q4burst secondary + its fourth fact survive cleaning");
  assert.equal(second[0].facts.length, 3);
  // settlement shape: split beside the stats (final snapshot / live roster / hosted box)
  const copy = structuredClone(CURRY);
  const stats = { min: 34, pts: 18, reb: 5, ast: 5, stl: 1, blk: 0, tov: 2, fgm: 7, fga: 15 };
  recordTeamHighlights([copy], [{ id: copy.id, stats, qpts: [2, 3, 3, 10, 0] }], { gameId: "s:1", opp: "LAL", won: true });
  assert.equal(copy.highlights[0].type, "q4_burst");
  const plainCopy = structuredClone(CURRY);
  recordTeamHighlights([plainCopy], [{ id: plainCopy.id, stats }], { gameId: "s:1", opp: "LAL", won: true });
  assert.notEqual(plainCopy.highlights[0].type, "q4_burst", "a mode whose box lacks the counter is unbroken and claims nothing");
});

test("20. the burst renders facts-first in both languages from the same row", () => {
  const h = highlightOf(CURRY, row({ pts: 22, fgm: 8, fga: 17, qpts: [2, 3, 3, 10, 4] }));
  const zh = highlightLineHtml(h, "zh");
  const en = highlightLineHtml(h, "en");
  assert.match(zh, /10 末节分 · 4 加时分 · 22 分 <small>末节爆发<\/small>/);
  assert.match(en, /10 Q4 pts · 4 OT pts · 22 pts <small>Fourth-quarter burst<\/small>/);
  assert.doesNotMatch(en, /[\u3000-\u303f\u3400-\u9fff\uff00-\uffef]/, "no Chinese in English");
  const hot = highlightLineHtml(highlightOf(CURRY, row({ min: 36, pts: 46, reb: 4, ast: 4, fgm: 17, fga: 26, qpts: [10, 10, 11, 15, 0] })), "en");
  assert.match(hot, /15 Q4 pts <small>.*also: fourth-quarter burst/);
});

// ---------------------------------------------------------------- slice 10: signature moments (second engine counter)

test("21. the counter: real seeded games' counts match the signature skill events, man for man; only the final snapshot carries them", () => {
  // CHI/SEA fires offensive moves and a signature steal (glove); DEN/SEA fires signature blocks
  // (not_in_my_house) and steals — together all three real firing points. The dime_dropper /
  // pnr_master presentation pulses on a make are not signature packs and must not be counted.
  // Adaptive coaching + defence (B240 AC2/AC3) are off: this test pins the counter against a known
  // trajectory, and the counter is pure recording — it must agree with the feed whatever usage weights
  // or cross-matches produced the game. With AC2 on, these seeds no longer fire an offensive signature
  // (CI 50413804615); with AC3 on they no longer reach three firings at all.
  const kinds = new Set();
  for (const [home, away, seed] of [["CHI", "SEA", 4242], ["DEN", "SEA", 1]]) {
    const events = [];
    let ended = null;
    const sim = new GameSim({ home: realTeam(home, 1996), away: realTeam(away, 1996), youSide: "home", injuries: false, speed: 3, adaptiveCoaching: false, adaptiveDefense: false, rng: seededStream(seed),
      onEvent: (e) => { if (e.meta?.skill) events.push(e.meta.skill); }, onTick: () => {}, onEnd: (snap) => { ended = snap; } });
    const mid = sim.snapshot();
    assert.equal("sigMoments" in mid.home.roster[0], false, "mid-game snapshots (every event/tick) are byte-for-byte what they were");
    sim.autoOffense = sim.autoDefense = sim.autoRotation = true;
    sim.running = true;
    for (let i = 0; i < 6000 && !ended; i++) { if (sim.paused) sim.setPaused(false); sim.step(); }
    assert.ok(ended, "the game finished");
    const perMan = {};
    for (const e of events) {
      const pack = SKILL_PACKS[e.id];
      if (!pack?.signature) continue; // a presentation pulse, not a signature firing
      kinds.add(pack.kind === "offense" ? "offense" : pack.blockBoost ? "block" : "steal");
      perMan[e.playerId] = (perMan[e.playerId] || 0) + 1;
    }
    let total = 0;
    for (const side of ["home", "away"]) for (const p of sim[side].roster) {
      assert.ok(Number.isInteger(p.sigMoments) && p.sigMoments >= 0, `${p.id}: a real count`);
      assert.equal(p.sigMoments, perMan[p.id] || 0, `${p.id}: counter == signature firings the feed announced`);
      total += p.sigMoments;
      const entry = ended[side].roster.find((x) => x.id === p.id);
      assert.equal(entry.sigMoments, p.sigMoments, "the final snapshot settlement reads carries the count");
      assert.equal("sigMoments" in entry.stats, false, "never inside stats: the box-line golden checksums hash every stats value");
    }
    assert.ok(total >= 3, "the game really had signature firings to count");
  }
  assert.deepEqual([...kinds].sort(), ["block", "offense", "steal"], "all three firing points were exercised");
});

test("22. a player-fired active signature counts too: it shares the random proc's path", () => {
  const sim = new GameSim({ home: realTeam("CHI", 1996), away: realTeam("SEA", 1996), youSide: "home", injuries: false, speed: 3, rng: seededStream(11), onEvent: () => {}, onTick: () => {}, onEnd: () => {} });
  Object.assign(sim, { autoOffense: true, autoDefense: true, autoRotation: true, _quiet: true, running: true, clock: 700 });
  const me = sim.home.onCourt[1];
  me.skills = ["dream_shake"];
  me.activeSignatures = ["dream_shake"]; // manual moves no longer proc at random, so only the fired one can count
  for (let i = 0; i < 80 && sim.possession !== "home"; i++) sim.step();
  assert.equal(me.sigMoments, 0);
  sim.requestedBallHandlerId = me.id;
  sim.requestedSignature = { playerId: me.id, id: "dream_shake", fired: false };
  for (let i = 0; i < 20 && !sim.requestedSignature.fired; i++) sim.step();
  assert.equal(sim.requestedSignature.fired, true, "the move really fired");
  assert.equal(me.sigMoments, 1, "and the counter counted the real firing");
});

test("23. a game resumed from a save written before the counter existed: unknown for the rest of the game, never a partial count", () => {
  const sim = new GameSim({ home: realTeam("CHI", 1996), away: realTeam("SEA", 1996), youSide: "home", injuries: false, speed: 3, rng: seededStream(4242), onEvent: () => {}, onTick: () => {}, onEnd: () => {} });
  sim.running = true;
  for (let i = 0; i < 200 && sim.score.home + sim.score.away === 0; i++) sim.step();
  const saved = sim.exportState();
  for (const side of [saved.home, saved.away]) for (const p of side.roster) delete p.sigMoments; // the old save's shape
  let ended = null;
  const resumed = GameSim.fromSave(saved, { onEvent: () => {}, onTick: () => {}, onEnd: (snap) => { ended = snap; } });
  resumed.runFast();
  assert.ok(ended, "the resumed game finished without crashing");
  for (const side of ["home", "away"]) for (const p of resumed[side].roster) {
    assert.equal(p.sigMoments, null, `${p.id}: no sum-check exists, so a pre-counter save stays unknown — firings after the resume are not tallied into a partial count`);
    assert.equal(ended[side].roster.find((x) => x.id === p.id).sigMoments, null, "the final snapshot carries the unknown as null");
    assert.equal(signatureCountOf({ sigMoments: p.sigMoments }), null);
  }
  // a save written WITH the counter resumes counting from where it left off
  const sim2 = new GameSim({ home: realTeam("CHI", 1996), away: realTeam("SEA", 1996), youSide: "home", injuries: false, speed: 3, rng: seededStream(4242), onEvent: () => {}, onTick: () => {}, onEnd: () => {} });
  sim2.home.roster[0].sigMoments = 2;
  const resumed2 = GameSim.fromSave(sim2.exportState(), { onEvent: () => {}, onTick: () => {}, onEnd: () => {} });
  assert.equal(resumed2.home.roster[0].sigMoments, 2, "a real count survives the save");
  assert.equal(resumed2.home.roster[1].sigMoments, 0, "and a real zero stays zero");
});

test("24. signature classification: 3 firings take a quiet night's headline; 2 do not; next to a real story it is a secondary; the burst outranks it", () => {
  assert.equal(SIG_MOMENT_COUNT, 3, "the measured threshold (scripts/measure/highlight-signature.mjs)");
  const quiet = row({ sigMoments: 3 }); // the default row is a quiet line without the counter
  assert.notEqual(highlightOf(CURRY, row()).type, "sig_moment");
  const sig = highlightOf(CURRY, quiet);
  assert.equal(sig.type, "sig_moment", "on a quiet night the signature night is the story");
  assert.deepEqual(sig.facts, [{ k: "sig", v: 3 }, { k: "pts", v: 18 }], "facts first: the firings, then the night");
  const two = highlightOf(CURRY, row({ sigMoments: 2 }));
  assert.notEqual(two.type, "sig_moment", "2 firings — one active-signature budget — is below the threshold");
  assert.ok(!two.secondary.includes("sigmoment"));
  // a cameo that keeps firing is a signature night, not \"limited minutes\"
  const cameo = highlightOf(CURRY, row({ min: 4, pts: 6, reb: 0, ast: 0, stl: 0, tov: 0, fgm: 3, fga: 4, sigMoments: 4 }));
  assert.equal(cameo.type, "sig_moment");
  // next to a real main story: first secondary, its figure appended to the facts, cap still two
  const hot = highlightOf(CURRY, row({ min: 36, pts: 46, reb: 4, ast: 4, fgm: 17, fga: 26, sigMoments: 5 }));
  assert.notEqual(hot.type, "sig_moment");
  assert.equal(hot.secondary[0], "sigmoment");
  assert.ok(hot.secondary.length <= 2);
  assert.deepEqual(hot.facts.at(-1), { k: "sig", v: 5 }, "the second story carries its number");
  // both stories on a quiet night: the rarer fourth-quarter burst headlines, signature is first secondary
  const bothQuiet = highlightOf(CURRY, row({ qpts: [2, 3, 3, 10, 0], sigMoments: 4 }));
  assert.equal(bothQuiet.type, "q4_burst", "the burst outranks the signature night");
  assert.equal(bothQuiet.secondary[0], "sigmoment");
  assert.deepEqual(bothQuiet.facts, [{ k: "q4pts", v: 10 }, { k: "pts", v: 18 }, { k: "sig", v: 4 }]);
  // both beside a main story: burst first secondary, signature second, both figures in the facts
  const bothHot = highlightOf(CURRY, row({ min: 36, pts: 46, reb: 4, ast: 4, fgm: 17, fga: 26, qpts: [10, 10, 11, 15, 0], sigMoments: 5 }));
  assert.deepEqual(bothHot.secondary, ["q4burst", "sigmoment"], "cap still two, burst first");
  assert.deepEqual(bothHot.facts.slice(-2), [{ k: "q4pts", v: 15 }, { k: "sig", v: 5 }]);
});

test("25. unknown or corrupt count: exactly the highlight the box line alone gives", () => {
  const plain = highlightOf(CURRY, row());
  for (const sigMoments of [undefined, null, "3", 3.5, -1, NaN, Infinity, 101, {}, [3]]) {
    assert.deepEqual(highlightOf(CURRY, row({ sigMoments })), plain, `sigMoments=${JSON.stringify(sigMoments)} is unknown, not zero and not a signature night`);
  }
  assert.equal(signatureCountOf(row({ sigMoments: 0 })), 0, "a real zero is known");
  assert.equal(signatureCountOf(row({ sigMoments: 3 })), 3);
  assert.equal(signatureCountOf(null), null);
  // an old log row (no full line) stays unclassified even if a count somehow rides along
  const old = highlightOf(CURRY, { year: 2016, game: 2, opp: "BOS", won: false, min: 30, pts: 18, reb: 4, ast: 2, sigMoments: 5 });
  assert.equal(old.type, null);
});

test("26. stored signature rows round-trip; the shared recorder picks the count up, and a box without it records as before; bilingual render", () => {
  const main = appendHighlight([], highlightOf(CURRY, row({ gameId: "s1", sigMoments: 3 })));
  assert.deepEqual(cleanHighlights(main), main, "a sig_moment row survives cleaning verbatim");
  assert.equal(main[0].type, "sig_moment");
  const second = appendHighlight([], highlightOf(CURRY, row({ gameId: "s2", min: 36, pts: 46, reb: 4, ast: 4, fgm: 17, fga: 26, qpts: [10, 10, 11, 15, 0], sigMoments: 5 })));
  assert.deepEqual(cleanHighlights(second), second, "both second stories and their figures survive cleaning");
  assert.equal(second[0].facts.length, 4);
  // settlement shape: count beside the stats (final snapshot / live roster / hosted box)
  const copy = structuredClone(CURRY);
  const stats = { min: 34, pts: 18, reb: 5, ast: 5, stl: 1, blk: 0, tov: 2, fgm: 7, fga: 15 };
  recordTeamHighlights([copy], [{ id: copy.id, stats, sigMoments: 3 }], { gameId: "s:1", opp: "LAL", won: true });
  assert.equal(copy.highlights[0].type, "sig_moment");
  const plainCopy = structuredClone(CURRY);
  recordTeamHighlights([plainCopy], [{ id: plainCopy.id, stats }], { gameId: "s:1", opp: "LAL", won: true });
  assert.notEqual(plainCopy.highlights[0].type, "sig_moment", "a mode whose box lacks the counter is unbroken and claims nothing");
  const boxOnly = highlightOf(CURRY, { ...stats, gameId: "s:1", opp: "LAL", won: true });
  assert.deepEqual([plainCopy.highlights[0].type, plainCopy.highlights[0].facts, plainCopy.highlights[0].secondary],
    [boxOnly.type, boxOnly.facts, boxOnly.secondary], "and records exactly as before");
  // facts first in both languages from the same row
  const h = highlightOf(CURRY, row({ sigMoments: 3 }));
  assert.match(highlightLineHtml(h, "zh"), /3 招牌发动 · 18 分 <small>招牌时刻<\/small>/);
  const en = highlightLineHtml(h, "en");
  assert.match(en, /3 signature moves · 18 pts <small>Signature moments<\/small>/);
  assert.doesNotMatch(en, /[　-〿一-鿿＀-￯]/, "no Chinese in English");
  const hot = highlightLineHtml(highlightOf(CURRY, row({ min: 36, pts: 46, reb: 4, ast: 4, fgm: 17, fga: 26, sigMoments: 5 })), "en");
  assert.match(hot, /5 signature moves <small>.*also: signature moments/);
});

// ---------------------------------------------------------------- slice 11: go-ahead baskets (third engine counter)

test("27. the counter: real seeded games' counts match a possession-by-possession reconstruction, man for man; only the final snapshot carries them", () => {
  // Re-seeded 2026-12-28 (B401 minutes honoured: the auto-rotation now sits the man who is most over HIS OWN target, which moved every seeded trajectory; 11 and 12 had
  // 0 and 1 late go-ahead baskets left). A scan of seeds 1-40 on the new engine: about one in four has some, and seeds 4 (4 baskets) and 6 (3) cover both kinds.
  // The old note, for the record: seed 11 crossed on field goals; seed 12 crossed on free throws alone (down 1, first FT ties,
  // second leads) and on an and-one free throw (down 2, the field goal only ties) — both scoring
  // points, and only the crossing basket of a sequence counts. Adaptive coaching + defence (B240
  // AC2/AC3) are off for the same reason as test 21: the counter is pure recording, pinned to a known
  // trajectory; with AC2 on these seeds have no late go-ahead baskets left to count (CI 50413804615),
  // and AC3 cross-matches move them again. AC8 targeted rotation is off too: with it on, seed 12's
  // late go-ahead baskets are gone again (0 counted; 10 with it off, CI 50483811230).
  const kinds = new Set();
  for (const seed of [4, 6]) {
    const sim = new GameSim({ home: realTeam("CHI", 1996), away: realTeam("SEA", 1996), youSide: "home", injuries: false, speed: 3, adaptiveCoaching: false, adaptiveDefense: false, adaptiveRotation: false, rng: seededStream(seed), onEvent: () => {}, onTick: () => {}, onEnd: () => {} });
    const mid = sim.snapshot();
    assert.equal("goAhead" in mid.home.roster[0], false, "mid-game snapshots (every event/tick) are byte-for-byte what they were");
    sim.autoOffense = sim.autoDefense = sim.autoRotation = true;
    sim._quiet = true; sim.running = true; sim.paused = false;
    const perMan = {};
    let guard = 0;
    while (sim.running && guard++ < 8000) {
      const before = {
        q: sim.quarter, home: sim.score.home, away: sim.score.away,
        line: new Map([["h", sim.home], ["a", sim.away]].flatMap(([k, side]) => side.roster.map((p) => [`${p.id}|${k}`, { pts: p.stats.pts, fgm: p.stats.fgm, ftm: p.stats.ftm }]))),
      };
      sim.step();
      for (const [k, side, dScore, diffBefore] of [
        ["h", sim.home, sim.score.home - before.home, before.home - before.away],
        ["a", sim.away, sim.score.away - before.away, before.away - before.home],
      ]) {
        if (!(before.q >= 4 && dScore > 0 && diffBefore <= 0 && diffBefore + dScore > 0)) continue;
        const scorers = side.roster
          .map((p) => { const b = before.line.get(`${p.id}|${k}`); return { id: p.id, dpts: p.stats.pts - b.pts, dfg: p.stats.fgm - b.fgm, dft: p.stats.ftm - b.ftm }; })
          .filter((x) => x.dpts > 0).sort((x, y) => y.dpts - x.dpts);
        assert.equal(scorers.length, 1, "one scorer crosses per possession in these games");
        kinds.add(scorers[0].dfg > 0 && scorers[0].dft === 0 ? "fg" : "ft");
        perMan[scorers[0].id] = (perMan[scorers[0].id] || 0) + 1;
      }
    }
    const snap = sim.snapshot(true);
    let total = 0;
    for (const side of ["home", "away"]) for (const p of sim[side].roster) {
      assert.ok(Number.isInteger(p.goAhead) && p.goAhead >= 0, `${p.id}: a real count`);
      assert.equal(p.goAhead, perMan[p.id] || 0, `${p.id}: counter == Q4/OT go-ahead baskets the score sequence shows`);
      total += p.goAhead;
      const entry = snap[side].roster.find((x) => x.id === p.id);
      assert.equal(entry.goAhead, p.goAhead, "the final snapshot settlement reads carries the count");
      assert.equal("goAhead" in entry.stats, false, "never inside stats: the box-line golden checksums hash every stats value");
    }
    assert.ok(total >= 2, "the game really had late go-ahead baskets to count");
  }
  assert.deepEqual([...kinds].sort(), ["fg", "ft"], "both scoring points were exercised");
});

test("28. a game resumed from a save written before the counter existed: unknown for the rest of the game, never a partial count", () => {
  const sim = new GameSim({ home: realTeam("CHI", 1996), away: realTeam("SEA", 1996), youSide: "home", injuries: false, speed: 3, rng: seededStream(11), onEvent: () => {}, onTick: () => {}, onEnd: () => {} });
  sim.running = true;
  for (let i = 0; i < 200 && sim.score.home + sim.score.away === 0; i++) sim.step();
  const saved = sim.exportState();
  for (const side of [saved.home, saved.away]) for (const p of side.roster) delete p.goAhead; // the old save's shape
  let ended = null;
  const resumed = GameSim.fromSave(saved, { onEvent: () => {}, onTick: () => {}, onEnd: (snap) => { ended = snap; } });
  resumed.runFast();
  assert.ok(ended, "the resumed game finished without crashing");
  for (const side of ["home", "away"]) for (const p of resumed[side].roster) {
    assert.equal(p.goAhead, null, `${p.id}: no sum-check exists, so a pre-counter save stays unknown — go-aheads after the resume are not tallied into a partial count`);
    assert.equal(ended[side].roster.find((x) => x.id === p.id).goAhead, null, "the final snapshot carries the unknown as null");
    assert.equal(goAheadCountOf({ goAhead: p.goAhead }), null);
  }
  // a save written WITH the counter resumes counting from where it left off
  const sim2 = new GameSim({ home: realTeam("CHI", 1996), away: realTeam("SEA", 1996), youSide: "home", injuries: false, speed: 3, rng: seededStream(11), onEvent: () => {}, onTick: () => {}, onEnd: () => {} });
  sim2.home.roster[0].goAhead = 1;
  const resumed2 = GameSim.fromSave(sim2.exportState(), { onEvent: () => {}, onTick: () => {}, onEnd: () => {} });
  assert.equal(resumed2.home.roster[0].goAhead, 1, "a real count survives the save");
  assert.equal(resumed2.home.roster[1].goAhead, 0, "and a real zero stays zero");
});

test("29. go-ahead classification: one late go-ahead takes a quiet night's headline; zero does not; next to a real story it is a secondary; it outranks burst and signature", () => {
  assert.equal(GO_AHEAD_COUNT, 1, "the measured threshold (scripts/measure/highlight-goahead.mjs): one Q4/OT go-ahead is already 1.46% of played player-games");
  const go = highlightOf(CURRY, row({ goAhead: 1 })); // the default row is a quiet line without the counter
  assert.notEqual(highlightOf(CURRY, row()).type, "go_ahead");
  assert.equal(go.type, "go_ahead", "on a quiet night the go-ahead basket is the story");
  assert.deepEqual(go.facts, [{ k: "goahead", v: 1 }, { k: "pts", v: 18 }], "facts first: the go-ahead count, then the night");
  const zero = highlightOf(CURRY, row({ goAhead: 0 }));
  assert.notEqual(zero.type, "go_ahead", "a known zero is no go-ahead basket");
  assert.ok(!zero.secondary.includes("goahead"));
  assert.deepEqual(zero, highlightOf(CURRY, row()), "and reads exactly as the box line alone");
  // a cameo that hits the late go-ahead is that story, not "limited minutes"
  const cameo = highlightOf(CURRY, row({ min: 4, pts: 5, reb: 0, ast: 0, stl: 0, tov: 0, fgm: 2, fga: 3, goAhead: 1 }));
  assert.equal(cameo.type, "go_ahead");
  // next to a real main story: first secondary, its figure appended to the facts, cap still two
  const hot = highlightOf(CURRY, row({ min: 36, pts: 46, reb: 4, ast: 4, fgm: 17, fga: 26, goAhead: 2 }));
  assert.notEqual(hot.type, "go_ahead");
  assert.equal(hot.secondary[0], "goahead");
  assert.ok(hot.secondary.length <= 2);
  assert.deepEqual(hot.facts.at(-1), { k: "goahead", v: 2 }, "the second story carries its number");
  // all three richer stories on a quiet night: the rarest (go-ahead) headlines, burst then signature
  // take the secondary slots, every figure in the facts
  const allQuiet = highlightOf(CURRY, row({ goAhead: 1, qpts: [2, 3, 3, 10, 0], sigMoments: 4 }));
  assert.equal(allQuiet.type, "go_ahead", "the go-ahead outranks the burst and the signature night");
  assert.deepEqual(allQuiet.secondary, ["q4burst", "sigmoment"]);
  assert.deepEqual(allQuiet.facts, [{ k: "goahead", v: 1 }, { k: "pts", v: 18 }, { k: "q4pts", v: 10 }, { k: "sig", v: 4 }]);
  // all three beside a main story: go-ahead and burst take the two slots; the signature story is
  // capped out and its figure does not ride along unexplained
  const allHot = highlightOf(CURRY, row({ min: 36, pts: 46, reb: 4, ast: 4, fgm: 17, fga: 26, goAhead: 1, qpts: [10, 10, 11, 15, 0], sigMoments: 5 }));
  assert.deepEqual(allHot.secondary, ["goahead", "q4burst"], "cap still two, rarest first");
  assert.deepEqual(allHot.facts.slice(-2), [{ k: "goahead", v: 1 }, { k: "q4pts", v: 15 }]);
  assert.ok(!allHot.facts.some((f) => f.k === "sig"), "the capped-out story's figure is not shown");
});

test("30. unknown or corrupt count: exactly the highlight the box line alone gives", () => {
  const plain = highlightOf(CURRY, row());
  for (const goAhead of [undefined, null, "1", 1.5, -1, NaN, Infinity, 101, {}, [1]]) {
    assert.deepEqual(highlightOf(CURRY, row({ goAhead })), plain, `goAhead=${JSON.stringify(goAhead)} is unknown, not zero and not a go-ahead basket`);
  }
  assert.equal(goAheadCountOf(row({ goAhead: 0 })), 0, "a real zero is known");
  assert.equal(goAheadCountOf(row({ goAhead: 2 })), 2);
  assert.equal(goAheadCountOf(null), null);
  // an old log row (no full line) stays unclassified even if a count somehow rides along
  const old = highlightOf(CURRY, { year: 2016, game: 2, opp: "BOS", won: false, min: 30, pts: 18, reb: 4, ast: 2, goAhead: 1 });
  assert.equal(old.type, null);
});

test("31. stored go-ahead rows round-trip; the shared recorder picks the count up, and a box without it records as before", () => {
  const main = appendHighlight([], highlightOf(CURRY, row({ gameId: "ga1", goAhead: 1 })));
  assert.deepEqual(cleanHighlights(main), main, "a go_ahead row survives cleaning verbatim");
  assert.equal(main[0].type, "go_ahead");
  const second = appendHighlight([], highlightOf(CURRY, row({ gameId: "ga2", min: 36, pts: 46, reb: 4, ast: 4, fgm: 17, fga: 26, goAhead: 1, qpts: [10, 10, 11, 15, 0], sigMoments: 5 })));
  assert.deepEqual(cleanHighlights(second), second, "both second stories and their figures survive cleaning");
  assert.equal(second[0].facts.length, 4);
  // settlement shape: count beside the stats (final snapshot / live roster / hosted box)
  const copy = structuredClone(CURRY);
  const stats = { min: 34, pts: 18, reb: 5, ast: 5, stl: 1, blk: 0, tov: 2, fgm: 7, fga: 15 };
  recordTeamHighlights([copy], [{ id: copy.id, stats, goAhead: 1 }], { gameId: "s:1", opp: "LAL", won: true });
  assert.equal(copy.highlights[0].type, "go_ahead");
  const plainCopy = structuredClone(CURRY);
  recordTeamHighlights([plainCopy], [{ id: plainCopy.id, stats }], { gameId: "s:1", opp: "LAL", won: true });
  assert.notEqual(plainCopy.highlights[0].type, "go_ahead", "a mode whose box lacks the counter is unbroken and claims nothing");
  const boxOnly = highlightOf(CURRY, { ...stats, gameId: "s:1", opp: "LAL", won: true });
  assert.deepEqual([plainCopy.highlights[0].type, plainCopy.highlights[0].facts, plainCopy.highlights[0].secondary],
    [boxOnly.type, boxOnly.facts, boxOnly.secondary], "and records exactly as before");
});

test("32. the go-ahead renders facts-first in both languages from the same row", () => {
  const h = highlightOf(CURRY, row({ goAhead: 1 }));
  assert.match(highlightLineHtml(h, "zh"), /1 次末节\/加时反超 · 18 分 <small>反超球<\/small>/);
  const en = highlightLineHtml(h, "en");
  assert.match(en, /1 Q4\/OT go-ahead baskets · 18 pts <small>Go-ahead basket<\/small>/);
  assert.doesNotMatch(en, /[　-〿一-鿿＀-￯]/, "no Chinese in English");
  const hot = highlightLineHtml(highlightOf(CURRY, row({ min: 36, pts: 46, reb: 4, ast: 4, fgm: 17, fga: 26, goAhead: 1 })), "en");
  assert.match(hot, /1 Q4\/OT go-ahead baskets <small>.*also: go-ahead basket/);
});

test("33. the counter: real seeded games' longest streaks match a possession-by-possession reconstruction, man for man; only the final snapshot carries them", () => {
  // Reconstruction from fgm/fga deltas alone: a made attempt extends the run, a missed attempt
  // (blocked included — it is an attempt in the box line) ends it, a fouled miss is no attempt and
  // free throws move neither counter, so neither shows up here.
  let best = 0;
  for (const seed of [11, 12]) {
    const sim = new GameSim({ home: realTeam("CHI", 1996), away: realTeam("SEA", 1996), youSide: "home", injuries: false, speed: 3, rng: seededStream(seed), onEvent: () => {}, onTick: () => {}, onEnd: () => {} });
    const mid = sim.snapshot();
    assert.equal("makeStreak" in mid.home.roster[0], false, "mid-game snapshots (every event/tick) are byte-for-byte what they were");
    sim.autoOffense = sim.autoDefense = sim.autoRotation = true;
    sim._quiet = true; sim.running = true; sim.paused = false;
    const perMan = {};
    let guard = 0;
    while (sim.running && guard++ < 8000) {
      const before = new Map([["h", sim.home], ["a", sim.away]].flatMap(([k, side]) => side.roster.map((p) => [`${p.id}|${k}`, { fgm: p.stats.fgm, fga: p.stats.fga }])));
      sim.step();
      for (const [k, side] of [["h", sim.home], ["a", sim.away]]) for (const p of side.roster) {
        const key = `${p.id}|${k}`;
        const t = perMan[key] || (perMan[key] = { now: 0, longest: 0 });
        const b = before.get(key);
        const dFgm = p.stats.fgm - b.fgm, dFga = p.stats.fga - b.fga;
        if (dFga > 0) {
          t.now = dFgm >= dFga ? t.now + dFgm : dFgm;
          t.longest = Math.max(t.longest, t.now);
        }
      }
    }
    const snap = sim.snapshot(true);
    for (const side of ["home", "away"]) for (const p of sim[side].roster) {
      assert.ok(Number.isInteger(p.makeStreak) && p.makeStreak >= 0, `${p.id}: a real count`);
      assert.equal(p.makeStreak, perMan[`${p.id}|${side === "home" ? "h" : "a"}`].longest, `${p.id}: counter == longest made-shot run the box deltas show`);
      assert.ok(p.makeStreak <= p.stats.fgm, `${p.id}: a streak cannot outrun his made field goals`);
      best = Math.max(best, p.makeStreak);
      const entry = snap[side].roster.find((x) => x.id === p.id);
      assert.equal(entry.makeStreak, p.makeStreak, "the final snapshot settlement reads carries the count");
      assert.equal("makeStreak" in entry.stats, false, "never inside stats: the box-line golden checksums hash every stats value");
    }
  }
  assert.ok(best >= 4, "the games really had made-shot runs to count");
});

test("34. a game resumed from a save written before the counter existed: unknown for the rest of the game, never a partial streak", () => {
  const sim = new GameSim({ home: realTeam("CHI", 1996), away: realTeam("SEA", 1996), youSide: "home", injuries: false, speed: 3, rng: seededStream(11), onEvent: () => {}, onTick: () => {}, onEnd: () => {} });
  sim.running = true;
  for (let i = 0; i < 200 && sim.score.home + sim.score.away === 0; i++) sim.step();
  const saved = sim.exportState();
  for (const side of [saved.home, saved.away]) for (const p of side.roster) { delete p.makeStreak; delete p._makeStreakNow; } // the old save's shape
  let ended = null;
  const resumed = GameSim.fromSave(saved, { onEvent: () => {}, onTick: () => {}, onEnd: (snap) => { ended = snap; } });
  resumed.runFast();
  assert.ok(ended, "the resumed game finished without crashing");
  for (const side of ["home", "away"]) for (const p of resumed[side].roster) {
    assert.equal(p.makeStreak, null, `${p.id}: no sum-check exists, so a pre-counter save stays unknown — makes after the resume are not tallied into a partial streak`);
    assert.equal(ended[side].roster.find((x) => x.id === p.id).makeStreak, null, "the final snapshot carries the unknown as null");
    assert.equal(makeStreakOf({ makeStreak: p.makeStreak, fgm: p.stats.fgm }), null);
  }
  // a save written WITH the counter resumes the streak from where it left off, running length included
  const sim2 = new GameSim({ home: realTeam("CHI", 1996), away: realTeam("SEA", 1996), youSide: "home", injuries: false, speed: 3, rng: seededStream(11), onEvent: () => {}, onTick: () => {}, onEnd: () => {} });
  sim2.home.roster[0].makeStreak = 5;
  sim2.home.roster[0]._makeStreakNow = 5;
  const resumed2 = GameSim.fromSave(sim2.exportState(), { onEvent: () => {}, onTick: () => {}, onEnd: () => {} });
  assert.equal(resumed2.home.roster[0].makeStreak, 5, "a real streak survives the save");
  assert.equal(resumed2.home.roster[0]._makeStreakNow, 5, "and its running length with it, so the run can continue");
  assert.equal(resumed2.home.roster[1].makeStreak, 0, "and a real zero stays zero");
  // longest without its running length is corrupt, not a streak to resume from zero
  const sim3 = new GameSim({ home: realTeam("CHI", 1996), away: realTeam("SEA", 1996), youSide: "home", injuries: false, speed: 3, rng: seededStream(11), onEvent: () => {}, onTick: () => {}, onEnd: () => {} });
  const saved3 = sim3.exportState();
  delete saved3.home.roster[0]._makeStreakNow;
  const resumed3 = GameSim.fromSave(saved3, { onEvent: () => {}, onTick: () => {}, onEnd: () => {} });
  assert.equal(resumed3.home.roster[0].makeStreak, null, "a longest whose running length is gone reads unknown, never understated");
});

test("35. takeover classification: six straight makes take a quiet night's headline; five do not; next to a real story it is a secondary; it outranks the other three", () => {
  assert.equal(TAKEOVER_STREAK, 6, "the measured threshold (scripts/measure/highlight-takeover.mjs): 6+ straight makes is 1.30% of played player-games, 5+ is 3.49%");
  const tk = highlightOf(CURRY, row({ makeStreak: 6 })); // the default row is a quiet line without the counter
  assert.notEqual(highlightOf(CURRY, row()).type, "takeover");
  assert.equal(tk.type, "takeover", "on a quiet night the takeover stretch is the story");
  assert.deepEqual(tk.facts, [{ k: "streak", v: 6 }, { k: "pts", v: 18 }], "facts first: the straight makes, then the night");
  const five = highlightOf(CURRY, row({ makeStreak: 5 }));
  assert.notEqual(five.type, "takeover", "five straight is a good stretch, not this story");
  assert.ok(!five.secondary.includes("streak"));
  assert.deepEqual(five, highlightOf(CURRY, row()), "and reads exactly as the box line alone");
  const zero = highlightOf(CURRY, row({ makeStreak: 0 }));
  assert.deepEqual(zero, highlightOf(CURRY, row()), "a known zero is no takeover, byte-identical to box-only");
  // a cameo who makes six straight is that story, not "limited minutes"
  const cameo = highlightOf(CURRY, row({ min: 5, pts: 13, reb: 0, ast: 0, stl: 0, tov: 0, fgm: 6, fga: 6, makeStreak: 6 }));
  assert.equal(cameo.type, "takeover");
  // next to a real main story: first secondary, its figure appended to the facts, cap still two
  const hot = highlightOf(CURRY, row({ min: 36, pts: 46, reb: 4, ast: 4, fgm: 17, fga: 26, makeStreak: 7 }));
  assert.notEqual(hot.type, "takeover");
  assert.equal(hot.secondary[0], "streak");
  assert.ok(hot.secondary.length <= 2);
  assert.deepEqual(hot.facts.at(-1), { k: "streak", v: 7 }, "the second story carries its number");
  // all four richer stories on a quiet night: the rarest (takeover) headlines, go-ahead then burst
  // take the secondary slots, the signature story is capped out and its figure does not ride along
  const allQuiet = highlightOf(CURRY, row({ makeStreak: 6, goAhead: 1, qpts: [2, 3, 3, 10, 0], sigMoments: 4 }));
  assert.equal(allQuiet.type, "takeover", "the takeover outranks go-ahead, burst and signature");
  assert.deepEqual(allQuiet.secondary, ["goahead", "q4burst"]);
  assert.deepEqual(allQuiet.facts, [{ k: "streak", v: 6 }, { k: "pts", v: 18 }, { k: "goahead", v: 1 }, { k: "q4pts", v: 10 }]);
  assert.ok(!allQuiet.facts.some((f) => f.k === "sig"), "the capped-out story's figure is not shown");
  // all four beside a main story: takeover and go-ahead take the two slots; burst and signature
  // are capped out, figures included
  const allHot = highlightOf(CURRY, row({ min: 36, pts: 46, reb: 4, ast: 4, fgm: 17, fga: 26, makeStreak: 6, goAhead: 1, qpts: [10, 10, 11, 15, 0], sigMoments: 5 }));
  assert.deepEqual(allHot.secondary, ["streak", "goahead"], "cap still two, rarest first");
  assert.deepEqual(allHot.facts.slice(-2), [{ k: "streak", v: 6 }, { k: "goahead", v: 1 }]);
  assert.ok(!allHot.facts.some((f) => f.k === "q4pts" || f.k === "sig"), "the capped-out stories' figures are not shown");
});

test("36. unknown or corrupt streak: exactly the highlight the box line alone gives", () => {
  const plain = highlightOf(CURRY, row());
  for (const makeStreak of [undefined, null, "6", 6.5, -1, NaN, Infinity, 101, {}, [6]]) {
    assert.deepEqual(highlightOf(CURRY, row({ makeStreak })), plain, `makeStreak=${JSON.stringify(makeStreak)} is unknown, not zero and not a takeover`);
  }
  // a streak longer than his made field goals cannot be real: corrupt, unknown
  assert.deepEqual(highlightOf(CURRY, row({ makeStreak: 8 })), plain, "8 straight on 7 made field goals is not a fact");
  assert.equal(makeStreakOf(row({ makeStreak: 0 })), 0, "a real zero is known");
  assert.equal(makeStreakOf(row({ makeStreak: 6 })), 6);
  assert.equal(makeStreakOf(null), null);
  // an old log row (no full line) stays unclassified even if a streak somehow rides along
  const old = highlightOf(CURRY, { year: 2016, game: 2, opp: "BOS", won: false, min: 30, pts: 18, reb: 4, ast: 2, makeStreak: 6 });
  assert.equal(old.type, null);
});

test("37. stored takeover rows round-trip; the shared recorder picks the streak up, and a box without it records as before", () => {
  const main = appendHighlight([], highlightOf(CURRY, row({ gameId: "tk1", makeStreak: 6 })));
  assert.deepEqual(cleanHighlights(main), main, "a takeover row survives cleaning verbatim");
  assert.equal(main[0].type, "takeover");
  const second = appendHighlight([], highlightOf(CURRY, row({ gameId: "tk2", min: 36, pts: 46, reb: 4, ast: 4, fgm: 17, fga: 26, makeStreak: 6, goAhead: 1, qpts: [10, 10, 11, 15, 0], sigMoments: 5 })));
  assert.deepEqual(cleanHighlights(second), second, "both second stories and their figures survive cleaning");
  assert.equal(second[0].facts.length, 4);
  // settlement shape: streak beside the stats (final snapshot / live roster / hosted box)
  const copy = structuredClone(CURRY);
  const stats = { min: 34, pts: 18, reb: 5, ast: 5, stl: 1, blk: 0, tov: 2, fgm: 7, fga: 15 };
  recordTeamHighlights([copy], [{ id: copy.id, stats, makeStreak: 6 }], { gameId: "s:1", opp: "LAL", won: true });
  assert.equal(copy.highlights[0].type, "takeover");
  const plainCopy = structuredClone(CURRY);
  recordTeamHighlights([plainCopy], [{ id: plainCopy.id, stats }], { gameId: "s:1", opp: "LAL", won: true });
  assert.notEqual(plainCopy.highlights[0].type, "takeover", "a mode whose box lacks the counter is unbroken and claims nothing");
  const boxOnly = highlightOf(CURRY, { ...stats, gameId: "s:1", opp: "LAL", won: true });
  assert.deepEqual([plainCopy.highlights[0].type, plainCopy.highlights[0].facts, plainCopy.highlights[0].secondary],
    [boxOnly.type, boxOnly.facts, boxOnly.secondary], "and records exactly as before");
});

test("38. the takeover renders facts-first in both languages from the same row", () => {
  const h = highlightOf(CURRY, row({ makeStreak: 6 }));
  assert.match(highlightLineHtml(h, "zh"), /6 连中 · 18 分 <small>接管时刻<\/small>/);
  const en = highlightLineHtml(h, "en");
  assert.match(en, /6 straight makes · 18 pts <small>Takeover<\/small>/);
  assert.doesNotMatch(en, /[　-〿一-鿿＀-￯]/, "no Chinese in English");
  const hot = highlightLineHtml(highlightOf(CURRY, row({ min: 36, pts: 46, reb: 4, ast: 4, fgm: 17, fga: 26, makeStreak: 6 })), "en");
  assert.match(hot, /6 straight makes <small>.*also: takeover/);
});
