// B183 slice 4: a managed Career GM season keeps each of the user's players' last five team games (DNP included) on the season copy of the
// card, through the same settlement point and the same classifier as My Team. A season without the `gameMemory` block records nothing.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createMemoryStorage } from "./helpers/memoryStorage.js";

globalThis.localStorage = createMemoryStorage();

const { PLAYERS, overall, seasonToCard } = await import("../js/data/players.js");
const { buildCareerSpanIndex } = await import("../js/data/careerArc.js");
const ROWS = JSON.parse(readFileSync(new URL("../js/data/roster.json", import.meta.url), "utf8")).players;
buildCareerSpanIndex(ROWS);
PLAYERS.push(...ROWS.map(seasonToCard));

const { buildMyTeamSeason } = await import("../js/myteam/mySeason.js");
const { simUserNextGame } = await import("../js/engine/season.js");
const { newGameMemory, gameMemoryOf } = await import("../js/engine/highlights.js");

const STARS = ["curryst01", "jordami01", "jamesle01", "duncati01", "onealsh01", "bryanko01", "johnsma02", "birdla01"];
const peak = (b) => PLAYERS.filter((p) => p.bref === b).sort((x, y) => overall(y) - overall(x))[0];
const account = { id: "acc-a", name: "Zed", playerIds: STARS.map((b) => peak(b).id), cardMods: {}, gold: 5, tacticId: "pace_and_space" };

/** The engine sees a Career GM season as: a plain season object plus the `gameMemory` block (no `myTeam`). */
function gmSeason({ withMemory = true } = {}) {
  const r = buildMyTeamSeason(account, { variant: "quick", seed: 7 });
  assert.equal(r.ok, true, JSON.stringify(r));
  const st = r.season;
  delete st.myTeam;
  if (withMemory) st.gameMemory = newGameMemory();
  return st;
}

test("newGameMemory: a counter block with a fresh id each time; gameMemoryOf reads My Team's block, else a valid gameMemory, else null", () => {
  const a = newGameMemory();
  const b = newGameMemory();
  assert.equal(a.highlightsSeq, 0);
  assert.match(a.seasonId, /^gm-/);
  assert.notEqual(a.seasonId, b.seasonId);
  const mt = { seasonId: "mt-1", highlightsSeq: 3 };
  assert.equal(gameMemoryOf({ myTeam: mt, gameMemory: a }), mt, "My Team keeps its own block");
  assert.equal(gameMemoryOf({ gameMemory: a }), a);
  for (const bad of [undefined, null, {}, { gameMemory: {} }, { gameMemory: { seasonId: 7 } }, { gameMemory: "x" }]) {
    assert.equal(gameMemoryOf(bad), null, `${JSON.stringify(bad)} records nothing`);
  }
});

test("a Career GM season records each player's last five of six user games, on the season copy only", () => {
  const st = gmSeason();
  const team = st.teams[st.userTeamId];
  assert.ok(team.players.every((p) => !("highlights" in p)), "a fresh season carries no rows yet");
  for (let i = 0; i < 6; i++) assert.ok(simUserNextGame(st));
  assert.equal(st.gameMemory.highlightsSeq, 6, "one sequence number per settled user game (CPU games do not count)");
  for (const p of team.players) {
    assert.equal(p.highlights.length, 5, `${p.name} keeps the last five of six`);
    assert.deepEqual(p.highlights.map((h) => h.gameId), [2, 3, 4, 5, 6].map((n) => `${st.gameMemory.seasonId}:${n}`));
    assert.equal("recentGames" in p, false, "no form input is written");
  }
  const cpu = Object.values(st.teams).filter((t) => t !== team);
  assert.ok(cpu.every((t) => t.players.every((p) => !("highlights" in p))), "CPU rosters get nothing");
  const base = PLAYERS.filter((p) => team.players.some((x) => x.id === p.id));
  assert.ok(base.length > 0 && base.every((p) => !("highlights" in p)), "the shared base player library is never written");
});

test("the counter and rows survive a save/load round trip, and play continues from the next number (no duplicate ids)", () => {
  const st = gmSeason();
  for (let i = 0; i < 3; i++) assert.ok(simUserNextGame(st));
  const back = JSON.parse(JSON.stringify(st));
  assert.equal(back.gameMemory.highlightsSeq, 3);
  assert.ok(simUserNextGame(back));
  const rows = back.teams[back.userTeamId].players[0].highlights;
  assert.deepEqual(rows.map((h) => h.gameId), [1, 2, 3, 4].map((n) => `${st.gameMemory.seasonId}:${n}`));
});

test("without the gameMemory block (a plain season, an old save) nothing is recorded; a corrupt block counts as absent", () => {
  for (const mutate of [(s) => s, (s) => { s.gameMemory = { seasonId: 12, highlightsSeq: "x" }; }]) {
    const st = gmSeason({ withMemory: false });
    mutate(st);
    assert.ok(simUserNextGame(st));
    assert.ok(st.teams[st.userTeamId].players.every((p) => !("highlights" in p)));
  }
});

test("a managed GM season never touches a My Team block's counter (the blocks are separate)", () => {
  const st = gmSeason();
  st.myTeam = { seasonId: "mt-x", highlightsSeq: 10 }; // pathological: both present -> My Team's block wins, GM's stays put
  assert.ok(simUserNextGame(st));
  assert.equal(st.myTeam.highlightsSeq, 11);
  assert.equal(st.gameMemory.highlightsSeq, 0);
});
