/**
 * B233: the fragment standout bar is the Build's own (js/reborn/fragments.js STANDOUT_MARGIN_BY_BUILD). One bar for everyone paid a scorer about 2.5x a defender for the same
 * minutes, because Game Score prices scoring. These tests pin: the table and its guards, that the SAME game pays one Build and not another, that a game that names no Build
 * keeps the old +3 (old saves, old tests), that nothing else about the award moved, and that a REAL played game carries the Build it was judged as.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { STANDOUT_MARGIN, STANDOUT_MARGIN_BY_BUILD, earnFromGame, standoutMargin } from "../js/reborn/fragments.js";
import { expectedGameScore } from "../js/reborn/trust.js";
import { BUILDS, buildOf } from "../js/reborn/tacticalStatus.js";
import { REBORN_TEAM_IDS, buildPlayerCard, createRebornState } from "../js/reborn/identity.js";
import { buildSeason, playGame } from "../js/reborn/season.js";

const ROWS = JSON.parse(readFileSync(new URL("../js/data/roster.json", import.meta.url), "utf8")).players;
const earn = (extra) => earnFromGame(undefined, { gameId: `g-${Math.random()}`, min: 30, role: "starter", ...extra });
const GS = expectedGameScore("starter"); // 10

test("1. the table: every Build the game classifies has a bar, none sits below the role's own expectation, and the order is the measured one", () => {
  for (const build of BUILDS) assert.ok(Number.isFinite(STANDOUT_MARGIN_BY_BUILD[build]), `${build} has a bar`);
  assert.deepEqual(Object.keys(STANDOUT_MARGIN_BY_BUILD).sort(), [...BUILDS].sort(), "no Build is missing and none is invented");
  for (const [build, m] of Object.entries(STANDOUT_MARGIN_BY_BUILD)) assert.ok(m >= 0, `${build}: a standout is never BELOW what the role is expected to make (owner: -0.2 is not 'meeting the standard')`);
  const m = STANDOUT_MARGIN_BY_BUILD;
  assert.deepEqual(m, { scorer: 4.8, allround: 3.5, rebounder: 3.5, defender: 0.5, organizer: 0.5, shooter: 3 });
  assert.ok(m.scorer > m.allround && m.allround >= m.rebounder && m.rebounder > m.defender && m.rebounder > m.organizer, "scorer asks most, then all-round/rebounder, defender and organizer least");
  assert.ok(Object.isFrozen(STANDOUT_MARGIN_BY_BUILD));
});

test("2. a build the table does not know, or none, takes the old +3 (an old save, a hand-built evidence, a typo is never a free pass or a lockout)", () => {
  for (const build of [undefined, null, "", "wizard", "__proto__", "constructor"]) assert.equal(standoutMargin(build), STANDOUT_MARGIN, String(build));
  const at = GS + STANDOUT_MARGIN;
  assert.deepEqual(earn({ gameScore: at }).reasons, ["standout"]);
  assert.deepEqual(earn({ gameScore: at - 0.1 }).reasons, []);
});

test("3. the SAME game pays a defender and an organizer and not a scorer: that is the whole point", () => {
  const game = GS + 2; // a good night for a defender, an ordinary one for a scorer
  assert.deepEqual(earn({ gameScore: game, build: "defender" }).reasons, ["standout"]);
  assert.deepEqual(earn({ gameScore: game, build: "organizer" }).reasons, ["standout"]);
  assert.deepEqual(earn({ gameScore: game, build: "scorer" }).reasons, []);
  assert.deepEqual(earn({ gameScore: GS + STANDOUT_MARGIN_BY_BUILD.scorer, build: "scorer" }).reasons, ["standout"], "and a scorer is paid at his own bar");
});

test("4. the edge, for every Build: exactly at the bar pays, a tenth under does not (>=, not >)", () => {
  for (const build of BUILDS) {
    const bar = GS + STANDOUT_MARGIN_BY_BUILD[build];
    assert.deepEqual(earn({ gameScore: bar, build }).reasons, ["standout"], `${build} at ${bar}`);
    assert.deepEqual(earn({ gameScore: bar - 0.1, build }).reasons, [], `${build} at ${bar - 0.1}`);
  }
});

test("5. the bar rides on the role's expectation, so a bench player still needs less than a starter, for every Build", () => {
  for (const build of BUILDS) {
    const bench = expectedGameScore("bench") + STANDOUT_MARGIN_BY_BUILD[build];
    assert.deepEqual(earn({ gameScore: bench, build, role: "bench" }).reasons, ["standout"]);
    assert.deepEqual(earn({ gameScore: bench, build, role: "starter" }).reasons, [], `${build}: the bench night is not a starter's standout`);
  }
});

test("6. nothing else about the award moved: no minutes, no standout; the rivalry reasons ignore the Build; the 2-a-game cap still drops the standout", () => {
  for (const build of BUILDS) {
    assert.deepEqual(earn({ gameScore: 99, build, min: 0 }).reasons, [], `${build}: a DNP earns no standout`);
    assert.deepEqual(earn({ gameScore: 0, build, rivalryWon: true }).reasons, ["rivalry-win"], `${build}: a rivalry win pays at any Game Score`);
    assert.deepEqual(earn({ gameScore: 99, build, rivalryWon: true, duelWon: true }).reasons, ["rivalry-win", "duel-win"], `${build}: three reasons, two paid, the standout drops`);
  }
  const once = earnFromGame(undefined, { gameId: "same", min: 30, role: "starter", gameScore: 99, build: "defender" });
  assert.equal(earnFromGame(once.ledger, { gameId: "same", min: 30, role: "starter", gameScore: 99, build: "defender" }).earned, 0, "still once per gameId");
});

/** The first seed whose hero the GAME classifies as one of `kinds` (cards only, no games played: fast). The test needs a Build whose bar differs from the old +3, by its premise, not by luck of one seed. */
function seedFor(kinds) {
  for (let n = 1; n <= 400; n++) {
    const reborn = createRebornState(`bars-real-${n}`, ROWS);
    const card = buildPlayerCard(reborn.identity, ROWS, { season: 1997 });
    if (kinds.includes(buildOf(card))) return { seed: `bars-real-${n}`, kind: buildOf(card) };
  }
  throw new Error(`no hero of ${kinds} in 400 seeds`);
}

test("7. a REAL played game carries the Build it was judged as, and pays standout exactly when THAT bar is cleared, including the nights the old +3 would have refused", async () => {
  const { seed, kind } = seedFor(["defender", "organizer"]);
  const reborn = createRebornState(seed, ROWS);
  reborn.player.coachTrust = 80;
  const teamId = reborn.player.teamId;
  const opps = REBORN_TEAM_IDS.filter((t) => t !== teamId);
  const N = 24;
  const games = Array.from({ length: N }, (_, i) => ({ homeId: i % 2 === 0 ? teamId : opps[i % opps.length], awayId: i % 2 === 0 ? opps[i % opps.length] : teamId, day: i + 1, played: false }));
  const season = buildSeason(reborn, ROWS, { games });
  const card = buildPlayerCard(reborn.identity, ROWS, { season: season.year });
  assert.equal(buildOf(card), kind);
  let cur = reborn;
  let judged = 0;
  let onlyTheBuildBar = 0; // paid because of the Build's lower bar; the old +3 would have refused
  for (let i = 0; i < N; i++) {
    const out = await playGame(cur, season, ROWS, { participation: "auto" });
    if (!out) break;
    cur = out.reborn;
    const f = out.report.fragments;
    assert.equal(f.build, kind, "the report names the game's own classification of his card");
    const min = out.report.line?.min || 0;
    const gap = out.report.gameScore - expectedGameScore(out.report.roleBefore);
    const clears = min > 0 && gap >= standoutMargin(kind);
    assert.equal(f.reasons.includes("standout"), clears, `game ${i + 1} (gap ${gap.toFixed(1)}): standout paid exactly when the ${kind} bar is cleared`);
    if (clears && gap < STANDOUT_MARGIN) onlyTheBuildBar += 1;
    judged += 1;
  }
  assert.ok(judged >= 20, `the premise: games were really judged (${judged})`);
  assert.ok(onlyTheBuildBar >= 1, `the premise: a ${kind} night between his bar and the old +3 happened in ${judged} games, so a missing build wiring would be seen`);
});
