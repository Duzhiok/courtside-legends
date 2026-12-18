/**
 * B183 slice 3: gold-challenge game highlights. The user's own bracket games settle through
 * noteCareerHighlights (app.js handleCareerResult — live, quick-sim, resumed and finals-series
 * games all reach it), writing each own-roster player's last five type+facts rows (DNP included)
 * onto the run/save copy of the card. CPU-vs-CPU, the opponent and non-bracket kinds write nothing;
 * re-settling the same game does not duplicate; the shared base library is never written.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { seasonToCard } from "../js/data/players.js";
import { noteCareerHighlights } from "../js/engine/careerBracket.js";
import { cleanHighlights } from "../js/engine/highlights.js";
import { reviveCareer, serializeCareer } from "../js/data/savegame.js";
import { buildPlayerDetailModel, cardTabHtml } from "../js/ui/playerDetail.js";

const ROWS = JSON.parse(readFileSync(new URL("../js/data/roster.json", import.meta.url), "utf8")).players;
const cardFor = (bref, season) => seasonToCard(ROWS.find((r) => r.bref === bref && r.season === season));
const CURRY = cardFor("curryst01", 2016);
const DUNCAN = cardFor("duncati01", 2003);

const line = (over = {}) => ({ min: 34, pts: 18, reb: 5, ast: 5, stl: 1, blk: 0, tov: 2, fgm: 7, fga: 15, ...over });

/** A gold run whose roster is clones of real cards (as makeRandomCareerTeam/autoFillTeam build it). */
function goldRun() {
  const star = structuredClone(CURRY);
  const bench = structuredClone(DUNCAN);
  const absent = { ...structuredClone(CURRY), id: "absent-1" };
  const oppStar = { ...structuredClone(DUNCAN), id: "opp-1" };
  const team = { bracketId: "you", name: "你的联队", isCpu: false, players: [star, bench, absent] };
  const opp = { bracketId: "cpu-r1", name: "星火联队", isCpu: true, players: [oppStar] };
  const c = {
    kind: "career", runId: "run-1", challengeTier: "gold", stageSize: 32, round: 1,
    team, field: [team, opp], alive: [team, opp], pods: [], roundMatches: [], bracketLog: [],
    losses: { you: 0, "cpu-r1": 0 }, used: new Set(), skillInventory: [],
  };
  return { c, team, opp, star, bench, absent, oppStar };
}

/** A settled snapshot: star plays, bench sits (min 0), absent is not in the box at all. */
const snapOf = (c, { home = 110, away = 100, pts = 46 } = {}) => ({
  score: { home, away },
  home: { roster: [{ id: c.team.players[0].id, stats: line({ pts, fgm: 17, fga: 26 }) }, { id: c.team.players[1].id, stats: line({ min: 0, pts: 0, reb: 0, ast: 0, stl: 0, fgm: 0, fga: 0 }) }] },
  away: { roster: [{ id: "opp-1", stats: line() }] },
});

test("1. settle writes the own roster's rows incl. DNP and absent-from-box; opponent and base library untouched", () => {
  const { c, team, opp, star, bench, absent, oppStar } = goldRun();
  const baseBefore = JSON.stringify(CURRY);
  assert.equal(noteCareerHighlights(c, snapOf(c), team, opp), 3);
  assert.equal(star.highlights.length, 1);
  assert.equal(star.highlights[0].gameId, "run-1:1");
  assert.equal(star.highlights[0].opp, "星火联队");
  assert.equal(star.highlights[0].won, true);
  assert.deepEqual(star.highlights[0].facts.find((f) => f.k === "pts"), { k: "pts", v: 46 });
  assert.equal(bench.highlights[0].type, "dnp", "min 0 is a DNP row");
  assert.equal(absent.highlights[0].type, "dnp", "not in the box at all is still a team game sat out");
  assert.equal("highlights" in oppStar, false, "the opponent's roster gets nothing");
  assert.equal(c.challengeStandoutEvidence.length, 1, "the star's headline night is kept as whole-run soul evidence");
  assert.equal(c.challengeStandoutEvidence[0].playerId, star.id);
  assert.equal(c.challengeStandoutEvidence[0].gameId, "run-1:1");
  assert.ok(c.challengeStandoutEvidence[0].types.length >= 1);
  assert.equal(JSON.stringify(CURRY), baseBefore, "the shared base-library card is never written");
  assert.equal("highlights" in CURRY, false);
  for (const p of team.players) assert.equal("recentGames" in p, false, "form's input is not touched");
});

test("2. six settled games keep the last five, oldest dropped, one seq per user game", () => {
  const { c, team, opp, star } = goldRun();
  for (let i = 1; i <= 6; i++) {
    assert.equal(noteCareerHighlights(c, snapOf(c, { home: 100 + i, pts: 20 + i }), team, opp), 3, `game ${i}`);
  }
  assert.equal(c.highlightsSeq, 6);
  assert.deepEqual(star.highlights.map((h) => h.gameId), [2, 3, 4, 5, 6].map((n) => `run-1:${n}`));
});

test("3. re-settling the same game does not duplicate (and does not burn a seq)", () => {
  const { c, team, opp, star } = goldRun();
  const snap = snapOf(c);
  assert.equal(noteCareerHighlights(c, snap, team, opp), 3);
  assert.equal(noteCareerHighlights(c, snap, team, opp), 0, "same snapshot again: nobody gets a second row");
  assert.equal(star.highlights.length, 1);
  assert.equal(c.challengeStandoutEvidence.length, 1, "re-settling does not duplicate the standout ticket");
  assert.equal(c.highlightsSeq, 1);
  // a genuinely different game against the same opponent (a finals rematch) still records
  assert.equal(noteCareerHighlights(c, snapOf(c, { home: 98, away: 104, pts: 31 }), team, opp), 3);
  assert.equal(star.highlights.length, 2);
  assert.equal(star.highlights[1].won, false);
});

test("4. CPU-vs-CPU, a duel, and a missing snapshot write nothing", () => {
  const { c, team, opp } = goldRun();
  const cpuB = { bracketId: "cpu-r2", name: "黑翼军", isCpu: true, players: [{ ...structuredClone(CURRY), id: "cpu-9" }] };
  assert.equal(noteCareerHighlights(c, snapOf(c), opp, cpuB), 0, "CPU-vs-CPU");
  assert.equal(noteCareerHighlights({ ...c, kind: "duel" }, snapOf(c), team, opp), 0, "duel is not the gold bracket");
  assert.equal(noteCareerHighlights(c, null, team, opp), 0);
  assert.equal(noteCareerHighlights(null, snapOf(c), team, opp), 0);
  for (const p of [...team.players, ...opp.players, ...cpuB.players]) assert.equal("highlights" in p, false);
  assert.equal(c.highlightsSeq, undefined, "gated-out games do not count");
});

test("5. the user on the away side reads the away box and the away score", () => {
  const { c, team, opp, star } = goldRun();
  const snap = {
    score: { home: 90, away: 101 },
    home: { roster: [{ id: "opp-1", stats: line() }] },
    away: { roster: [{ id: star.id, stats: line({ pts: 33 }) }] },
  };
  assert.equal(noteCareerHighlights(c, snap, opp, team), 3);
  assert.equal(star.highlights[0].won, true);
  assert.equal(star.highlights[0].opp, "星火联队");
  assert.deepEqual(star.highlights[0].facts.find((f) => f.k === "pts"), { k: "pts", v: 33 });
});

test("6. save round-trip: rows and seq survive serialize/revive, re-saving does not inflate; an old save reads empty", () => {
  const { c, team, opp, star } = goldRun();
  noteCareerHighlights(c, snapOf(c), team, opp);
  noteCareerHighlights(c, snapOf(c, { home: 99, away: 95, pts: 28 }), team, opp);
  const saved = JSON.stringify(serializeCareer(c));
  const back = reviveCareer(JSON.parse(saved));
  assert.deepEqual(back.team.players[0].highlights, star.highlights);
  assert.equal(back.highlightsSeq, 2);
  assert.equal(back.highlightsLastKey, c.highlightsLastKey, "the re-settle guard rides in the same save");
  assert.deepEqual(back.challengeStandoutEvidence, c.challengeStandoutEvidence, "whole-run standout evidence survives the save");
  assert.equal(JSON.stringify(serializeCareer(back)).length, saved.length, "re-save does not inflate");
  // settling continues after a reload without colliding with the restored rows
  assert.equal(noteCareerHighlights(back, snapOf(back, { home: 120, pts: 40 }), back.team, back.field[1]), 3);
  assert.deepEqual(back.team.players[0].highlights.map((h) => h.gameId), ["run-1:1", "run-1:2", "run-1:3"]);
  // an old gold save (no highlights field anywhere) loads and reads empty
  const old = goldRun().c;
  const oldBack = reviveCareer(JSON.parse(JSON.stringify(serializeCareer(old))));
  assert.deepEqual(cleanHighlights(oldBack.team.players[0]), []);
  assert.equal(noteCareerHighlights(oldBack, snapOf(oldBack), oldBack.team, oldBack.field[1]), 3, "and starts recording from the next game");
});

test("7. corrupt/foreign rows on the run copy are dropped on read and on the next settle, never thrown on", () => {
  const { c, team, opp, star } = goldRun();
  star.highlights = [
    { gameId: "run-1:0", opp: "星火联队", won: true, played: true, min: 30, type: "steady", facts: [{ k: "pts", v: 12 }], secondary: [] },
    null, 42, { gameId: "bad", type: "mvp_forever", min: 30, facts: [] },
    { gameId: "prose", type: "steady", min: 30, facts: [{ k: "note", v: "great" }] },
    { gameId: "dnp-with-min", type: "dnp", min: 12, facts: [] },
  ];
  assert.deepEqual(cleanHighlights(star).map((h) => h.gameId), ["run-1:0"]);
  assert.equal(noteCareerHighlights(c, snapOf(c), team, opp), 3);
  assert.deepEqual(star.highlights.map((h) => h.gameId), ["run-1:0", "run-1:1"], "the settle cleans as it appends");
});

test("8. reader: gold section beside My Team, facts first, both languages; honest empty state", () => {
  const { c, team, opp, star } = goldRun();
  noteCareerHighlights(c, snapOf(c), team, opp);
  const account = { playerIds: [CURRY.id], cardMods: {}, gacha: { souls: {} } };
  const goldOnly = buildPlayerDetailModel({ card: CURRY, ovr: 95, account, highlights: [{ source: "gold", rows: star.highlights }] });
  const zh = cardTabHtml(goldOnly, "zh");
  const en = cardTabHtml(goldOnly, "en");
  assert.match(zh, /最近五场（金币晋级赛）/);
  assert.match(en, /Last five games \(Gold Ladder\)/);
  assert.match(en, /46 pts · 17\/26 FG <small>(Scoring burst|All-around night|Offence only)/, "facts before the type name");
  assert.doesNotMatch(en.split('data-testid="pd-highlights"')[1].replaceAll("星火联队", ""), /[\u3000-\u303f\u3400-\u9fff\uff00-\uffef]/, "no Chinese in the English highlights section (the opponent's own name aside)");
  // both modes have rows: two labelled sections, neither overwriting the other
  const both = buildPlayerDetailModel({
    card: CURRY, ovr: 95, account,
    highlights: [{ source: "myteam", rows: star.highlights }, { source: "gold", rows: star.highlights }],
  });
  const bothHtml = cardTabHtml(both, "zh");
  assert.match(bothHtml, /最近五场（我的赛季）/);
  assert.match(bothHtml, /最近五场（金币晋级赛）/);
  assert.equal((bothHtml.match(/data-testid="pd-highlights"/g) || []).length, 2);
  // a mode with no rows gets no section; no rows anywhere is the honest empty state
  const empty = cardTabHtml(buildPlayerDetailModel({ card: CURRY, ovr: 95, account, highlights: [{ source: "gold", rows: null }] }), "en");
  assert.match(empty, /No last-five record yet/);
  assert.equal((empty.match(/data-testid="highlight"/g) || []).length, 0);
});

test("9. standout evidence covers the whole run, beyond the last-five highlight rows", () => {
  const { c, team, opp, star } = goldRun();
  noteCareerHighlights(c, snapOf(c), team, opp); // 46-point headline night, game 1
  for (let i = 2; i <= 7; i++) {
    noteCareerHighlights(c, snapOf(c, { home: 100 + i, pts: 18 }), team, opp);
  }
  assert.deepEqual(star.highlights.map((h) => h.gameId), [3, 4, 5, 6, 7].map((n) => `run-1:${n}`),
    "the headline night has rotated out of the last five");
  assert.ok(c.challengeStandoutEvidence.some((row) => row.gameId === "run-1:1" && row.playerId === star.id),
    "but its soul-chance ticket is still on the run");
});
