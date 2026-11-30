/**
 * The hero is one man on one team. History moved his real self to another club the next season in about one run in four (Malik Rose: drawn
 * on CHH in 1997, really on SAS in 1998); the run did not move him, so his real row must not also sit on the opponent's bench.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRebornState } from "../js/reborn/identity.js";
import { rosterCards, withoutPlayer } from "../js/reborn/rosters.js";
import { buildSeason, playGame } from "../js/reborn/season.js";
import { GameSim } from "../js/engine/sim.js";

const ROWS = JSON.parse(readFileSync(new URL("../js/data/roster.json", import.meta.url), "utf8")).players;
const rosterOf = (team) => team.roster.filter((p) => p && p.bref); // the whole roster (onCourt and bench are parts of it)

test("1. the helper drops one man by bref and leaves everything else alone", () => {
  const cards = [{ bref: "a", id: 1 }, { bref: "b", id: 2 }, { bref: "a", id: 3 }];
  assert.deepEqual(withoutPlayer(cards, "a").map((c) => c.id), [2]);
  assert.equal(withoutPlayer(cards, "zzz").length, 3, "not there: nothing changes");
  assert.equal(withoutPlayer(cards, null), cards, "no bref: the very same list");
  assert.deepEqual(withoutPlayer(null, "a"), []);
});

test("2. in a real game against the club his real self moved to, the hero is on one bench only", async () => {
  const start = createRebornState("dup-2", ROWS);
  assert.equal(start.identity.name, "Malik Rose", "the premise: this seed draws Malik Rose on CHH");
  const year = start.identity.season + 1;
  assert.equal(start.player.teamId, "CHH");
  assert.ok(rosterCards(ROWS, "SAS", year).some((c) => c.bref === start.identity.bref), "the premise: history has him on SAS the next year");
  const reborn = { ...start, player: { ...start.player, seasonYear: year, seasonLog: [] } };
  const season = { ...buildSeason(reborn, ROWS), league: false };
  const seen = [];
  const realStep = GameSim.prototype.step;
  GameSim.prototype.step = function patched(...args) {
    if (!seen.length) seen.push(rosterOf(this.home).map((p) => p.bref), rosterOf(this.away).map((p) => p.bref));
    return realStep.apply(this, args);
  };
  try {
    await playGame(reborn, season, ROWS, { game: { homeId: "CHH", awayId: "SAS", day: 1 } });
  } finally {
    GameSim.prototype.step = realStep;
  }
  const [home, away] = seen;
  assert.equal(home.filter((b) => b === start.identity.bref).length, 1, "on his own bench once");
  assert.equal(away.filter((b) => b === start.identity.bref).length, 0, "and not again on the opponent's");
});
