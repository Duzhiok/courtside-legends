/**
 * B183 slice 6: Reborn teammates' last-five game highlights. Teammates have no persistent card in a run
 * (rebuilt from roster rows every game), so rows live keyed by person in `reborn.teammateHighlights`,
 * recorded at playGame's settlement (the point live / bulk / playoff paths all reach) through the same
 * recordTeamHighlights slices 2–5 use. The hero is not recorded here (slice 1 derives his from seasonLog).
 * Information only: no collection/base-library card, recentGames, trust or growth is touched.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const { seasonToCard } = await import("../js/data/players.js");
const { cleanTeammateHighlights, recordTeammateHighlights, teammateHighlightsOf } = await import("../js/reborn/teammateHighlights.js");
const { buildSeason, playGame, rosterCards } = await import("../js/reborn/season.js");
const { createRebornState } = await import("../js/reborn/identity.js");
const { teammateHighlightsHtml } = await import("../js/ui/reborn/highlightView.js");

const ROWS = JSON.parse(readFileSync(new URL("../js/data/roster.json", import.meta.url), "utf8")).players;
const cardFor = (bref, season) => seasonToCard(ROWS.find((r) => r.bref === bref && r.season === season));
const CURRY = cardFor("curryst01", 2016);
const DUNCAN = cardFor("duncati01", 2003);
const line = (over = {}) => ({ min: 34, pts: 18, reb: 5, ast: 5, stl: 1, blk: 0, tov: 2, fgm: 7, fga: 15, fta: 2, ...over });
const gid = (n) => `game:seed-x:1997:${n}`;

/** Star plays, bench sits (min 0), absent is not in the box at all; the hero card rides along to prove he is skipped. */
function fixture() {
  const star = structuredClone(CURRY);
  const bench = structuredClone(DUNCAN);
  const absent = { ...structuredClone(CURRY), id: "absent-1", bref: "absent01", name: "缺席者", nameEn: "Absent Man" };
  const hero = { ...structuredClone(DUNCAN), id: "hero-1", bref: "hero01" };
  const roster = [
    { id: star.id, stats: line() },
    { id: bench.id, stats: line({ min: 0, pts: 0, reb: 0, ast: 0, stl: 0, fgm: 0, fga: 0, fta: 0 }) },
    { id: hero.id, stats: line({ pts: 30 }) },
  ];
  return { star, bench, absent, hero, cards: [star, bench, absent, hero], roster };
}
const record = (map, f, n, roster = f.roster) =>
  recordTeammateHighlights(map, { cards: f.cards, roster, gameId: gid(n), opp: "CHI", won: n % 2 === 1, heroId: f.hero.id });

test("1. recording writes teammates incl. DNP and absent-from-box; hero, roster cards and base library untouched", () => {
  const f = fixture();
  const cardsBefore = f.cards.map((c) => JSON.stringify(c));
  const baseBefore = JSON.stringify(CURRY);
  const map = record(undefined, f, 1);
  assert.deepEqual(Object.keys(map).sort(), ["absent01", "curryst01", "duncati01"], "teammates keyed by person, hero not stored");
  assert.equal(map.curryst01.rows.length, 1);
  assert.equal(map.curryst01.rows[0].gameId, gid(1));
  assert.equal(map.curryst01.rows[0].opp, "CHI");
  assert.equal(map.curryst01.rows[0].won, true);
  assert.ok(map.curryst01.rows[0].played && map.curryst01.rows[0].type !== "dnp");
  assert.deepEqual(map.duncati01.rows.map((r) => [r.type, r.played]), [["dnp", false]], "min 0 is a DNP row");
  assert.deepEqual(map.absent01.rows.map((r) => [r.type, r.played]), [["dnp", false]], "absent from the box is still a team game sat out");
  assert.deepEqual(f.cards.map((c) => JSON.stringify(c)), cardsBefore, "roster cards are never written");
  for (const c of f.cards) assert.equal("highlights" in c, false);
  assert.equal(JSON.stringify(CURRY), baseBefore, "the shared base-library card is never written");
  assert.equal("recentGames" in f.star, false, "form's input is not touched");
});

test("2. seven games keep the last five; re-settling the same game does not duplicate", () => {
  const f = fixture();
  let map;
  for (let n = 1; n <= 7; n++) {
    const roster = f.roster.map((p) => (p.id === f.star.id ? { ...p, stats: line({ pts: 10 + n }) } : p));
    map = record(map, f, n, roster);
  }
  assert.deepEqual(map.curryst01.rows.map((r) => r.gameId), [3, 4, 5, 6, 7].map(gid), "cap of five, oldest dropped");
  assert.equal(map.absent01.rows.length, 5, "DNP rows cap the same way");
  const again = record(map, f, 7);
  assert.deepEqual(again, map, "same gameId re-settled is a no-op");
  const replayedOlder = record(map, f, 3);
  assert.deepEqual(replayedOlder.curryst01.rows.map((r) => r.gameId), [3, 4, 5, 6, 7].map(gid), "an older gameId already kept is not duplicated either");
});

test("3. old saves read empty; corrupt entries/rows are dropped, never thrown on; departed teammates are kept", () => {
  assert.deepEqual(teammateHighlightsOf({}), {}, "no field yet reads as empty");
  assert.deepEqual(teammateHighlightsOf(null), {});
  assert.deepEqual(cleanTeammateHighlights("junk"), {});
  const valid = { gameId: gid(1), opp: "CHI", won: true, played: true, min: 30, type: "steady", facts: [{ k: "pts", v: 12 }], secondary: [] };
  const dirty = {
    curryst01: { name: "库里", nameEn: "Curry", pos: "PG", rows: [valid, { gameId: gid(2), type: "nope", min: 5, facts: [] }, { gameId: gid(1), ...valid }, "junk"] },
    gone01: { name: "旧队友", nameEn: "Old Mate", pos: "C", rows: [{ ...valid, gameId: gid(1) }] },
    broken: 42,
    empty: { name: "空", rows: [] },
  };
  const cleaned = cleanTeammateHighlights(dirty);
  assert.deepEqual(Object.keys(cleaned).sort(), ["curryst01", "gone01"], "corrupt/empty entries dropped");
  assert.equal(cleaned.curryst01.rows.length, 1, "unknown type and duplicate gameId dropped");
  const f = fixture();
  const map = record(dirty, f, 2);
  assert.equal(map.curryst01.rows.length, 2, "recording continues from the cleaned rows");
  assert.ok(map.gone01, "a departed teammate's rows are kept, not silently deleted");
  assert.doesNotThrow(() => record({ curryst01: { rows: "x" } }, f, 3));
});

test("4. a real playGame settles teammates at the seasonLog point; a second game appends", async () => {
  const reborn = createRebornState("reborn-mate-hl-1", ROWS);
  const season = buildSeason(reborn, ROWS);
  const out1 = await playGame(reborn, season, ROWS);
  const map1 = out1.reborn.teammateHighlights;
  const roster = rosterCards(ROWS, reborn.player.teamId, season.year).filter((c) => c.bref !== reborn.identity.bref);
  assert.deepEqual(Object.keys(map1).sort(), roster.map((c) => c.bref || c.id).sort(), "the full roster minus the hero");
  assert.equal(reborn.teammateHighlights, undefined, "the input state is not mutated");
  for (const entry of Object.values(map1)) {
    assert.equal(entry.rows.length, 1);
    assert.equal(entry.rows[0].gameId, out1.report.gameId, "same game identity as the hero's seasonLog row");
    assert.equal(entry.rows[0].opp, out1.report.opp);
    assert.equal(entry.rows[0].won, out1.report.won);
  }
  assert.equal(out1.reborn.player.seasonLog.at(-1).gameId, out1.report.gameId);
  // B183 slice 9: the hero's log row carries the quarter split, summing to his points.
  const heroRow = out1.reborn.player.seasonLog.at(-1);
  assert.equal(heroRow.qpts.length, 5);
  assert.equal(heroRow.qpts.reduce((a, b) => a + b, 0), heroRow.pts);
  // B183 slice 10: the hero's log row carries the signature-firing count (a real count, zero included).
  assert.ok(Number.isInteger(heroRow.sigMoments) && heroRow.sigMoments >= 0);
  // B183 slice 11: the hero's log row carries the late go-ahead count (a real count, zero included).
  assert.ok(Number.isInteger(heroRow.goAhead) && heroRow.goAhead >= 0);
  // B183 slice 12: the hero's log row carries the takeover streak (a real count, zero included).
  assert.ok(Number.isInteger(heroRow.makeStreak) && heroRow.makeStreak >= 0 && heroRow.makeStreak <= heroRow.fgm);
  const out2 = await playGame(out1.reborn, season, ROWS);
  for (const entry of Object.values(out2.reborn.teammateHighlights)) {
    assert.deepEqual(entry.rows.map((r) => r.gameId), [out1.report.gameId, out2.report.gameId]);
  }
  // Replaying the first game from the same input settles the identical map (deterministic gameId, no double count).
  const seasonAgain = buildSeason(reborn, ROWS);
  const replay = await playGame(reborn, seasonAgain, ROWS);
  assert.deepEqual(replay.reborn.teammateHighlights, map1);
});

test("5. reader: current teammates in zh/en, facts first; departed men unshown; honest empty states", () => {
  const f = fixture();
  let map = record(undefined, f, 1);
  map = record(map, f, 2);
  map.gone01 = { name: "旧队友", nameEn: "Old Mate", pos: "C", rows: [{ gameId: gid(1), opp: "CHI", won: true, played: true, min: 30, type: "steady", facts: [{ k: "pts", v: 12 }], secondary: [] }] };
  const reborn = { player: { seasonLog: [{ gameId: gid(2) }] }, teammateHighlights: map };
  const zh = teammateHighlightsHtml({ reborn, lang: "zh" });
  assert.match(zh, /队友最近五场/);
  assert.match(zh, /data-testid="teammate-highlights"/);
  assert.ok(!zh.includes("旧队友"), "only the latest game's roster is shown");
  assert.match(zh, /没上场/, "DNP rows are shown as they are");
  const en = teammateHighlightsHtml({ reborn, lang: "en" });
  assert.match(en, /Teammates' last five games/);
  assert.match(en, /Did not play/);
  assert.ok(!/[一-鿿]/.test(en.replace(/<[^>]*>/g, "").replace(/Absent Man|Curry|Duncan/g, "")), "no Chinese prose in English (names aside)");
  // Facts before the type name, never a grade: digits precede the <small> name in a played row.
  const playedRow = zh.split('data-played="1"')[1] || "";
  assert.ok(playedRow.search(/\d/) < playedRow.search(/<small>/), "facts first");
  // Old save: games played, no teammate rows yet -> honest empty state; fresh run -> nothing.
  const oldSave = teammateHighlightsHtml({ reborn: { player: { seasonLog: [{}] } }, lang: "zh" });
  assert.match(oldSave, /还没有队友记录/);
  assert.equal(teammateHighlightsHtml({ reborn: { player: { seasonLog: [] } }, lang: "zh" }), "");
  assert.equal(teammateHighlightsHtml({ reborn: null, lang: "en" }), "");
});
