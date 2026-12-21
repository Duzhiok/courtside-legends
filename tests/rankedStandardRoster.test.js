// Owner decision 2026-12-15 (final): the roster's training/growth/stars count where the RULES allow collection-based play (My Team,
// hosted league, free duels) and never in standardised competition. The test is the rules and the roster's source, NOT whether
// the opponent is a human, so the local Ranked ladder against the CPU is standardised too: base ratings.
// (accountGrowthEnabledModes.test.js pins the modes that must use growth; accountGrowthIsolation.test.js the ones that must not.)
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createMemoryStorage } from "./helpers/memoryStorage.js";

globalThis.localStorage = createMemoryStorage();

const { loadSampleRoster } = await import("./helpers/sampleRoster.js");
const SAMPLE = await loadSampleRoster();
const { accountToTeam, rankedTeam } = await import("../js/data/account.js");

const BONUS = 9;
const people = [];
for (const card of SAMPLE) {
  if (people.length === 9) break;
  if (card.three <= 80 && card.three > 0 && !people.some((p) => p.bref === card.bref)) people.push(card);
}
assert.equal(people.length, 9, "the sample roster must offer nine different people with room to train");
const trained = people[0];
const account = {
  id: "ranked-standard",
  name: "QA",
  coachId: "balanced",
  playerIds: people.map((p) => p.id),
  cardMods: { [trained.id]: { training: { attrs: { three: BONUS } }, growth: { three: 2 }, stars: 1 } },
};
const threeOf = (team, id) => team.players.find((p) => p.id === id).three;

test("fixture: the default team (My Team, season) carries the training", () => {
  assert.ok(threeOf(accountToTeam(account), trained.id) >= trained.three + BONUS, "training is in the default roster");
});

test("Ranked plays every card at its base rating: no training, growth or stars", () => {
  const team = rankedTeam(account);
  for (const p of team.players) {
    const base = SAMPLE.find((c) => c.id === p.id);
    for (const key of ["three", "mid", "paint", "scoring", "defense", "rebound", "pass", "speed", "strength", "stamina", "iq"]) {
      assert.equal(p[key], base[key], `${p.id} ${key} is the base value`);
    }
  }
});

test("Ranked still chooses the roster from the account: same people as the collection roster (nine owned, so all nine play)", () => {
  const standard = rankedTeam(account);
  const collection = accountToTeam(account);
  assert.equal(standard.accountId, account.id);
  assert.equal(standard.coach.id, collection.coach.id, "the account's coach is still the coach");
  assert.deepEqual(new Set(standard.players.map((p) => p.id)), new Set(collection.players.map((p) => p.id)));
});

test("the Ranked button asks for rankedTeam, never the growth-carrying accountToTeam", () => {
  const app = readFileSync(new URL("../js/app.js", import.meta.url), "utf8");
  const start = app.indexOf('const acc = requireAccountReady({ zh: "排位赛", en: "Ranked" })');
  assert.ok(start > 0, "found the Ranked starter");
  const body = app.slice(start, start + 1500);
  assert.ok(body.includes("rankedTeam(acc)"), "Ranked builds its team with rankedTeam");
  assert.ok(!body.includes("accountToTeam("), "Ranked must not use the growth-carrying path");
});
