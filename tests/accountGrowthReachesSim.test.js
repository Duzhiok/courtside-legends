// Behaviour-level half of accountGrowthEnabledModes.test.js: not "the resolver returns a trained card" but "the rating
// the engine actually reads inside GameSim is the trained one". Owner decision 2026-12-15: My Team and hosted league use
// trained cards. (The duel hands its duelist straight to the duel engine; that object is pinned in the other file.)
import test from "node:test";
import assert from "node:assert/strict";
import { createMemoryStorage } from "./helpers/memoryStorage.js";

globalThis.localStorage = createMemoryStorage();

const { loadSampleRoster } = await import("./helpers/sampleRoster.js");
const SAMPLE = await loadSampleRoster();
const { GameSim } = await import("../js/engine/sim.js");
const { seededStream } = await import("../js/core/seededRandom.js");
const { hostedSquad } = await import("../js/data/hostedPlay.js");
const { ownedCards } = await import("../js/myteam/lineup.js");

const BONUS = 9;
const people = [];
for (const card of SAMPLE) {
  if (people.length === 6) break;
  if (card.three <= 80 && card.three > 0 && !people.some((p) => p.bref === card.bref)) people.push(card);
}
const [trained] = people;
const opponents = SAMPLE.filter((c) => !people.some((p) => p.bref === c.bref)).slice(0, 5);
const accountWith = (cardMods) => ({ id: "reaches-sim", playerIds: people.map((p) => p.id), cardMods });
const trainedAccount = accountWith({ [trained.id]: { training: { attrs: { three: BONUS } } } });

const simWith = (players) => new GameSim({
  home: { name: "H", players, starterIds: players.slice(0, 5).map((p) => p.id) },
  away: { name: "A", players: opponents, starterIds: opponents.map((p) => p.id) },
  youSide: "home", injuries: false, speed: 3, rng: seededStream(7), onEvent() {}, onTick() {}, onEnd() {},
});
const threeInSim = (sim) => sim.home.roster.find((p) => p.id === trained.id).three;

test("hosted league: the trained rating is what GameSim holds for that player", () => {
  const squad = hostedSquad(trainedAccount, SAMPLE);
  assert.equal(threeInSim(simWith(squad.players)), trained.three + BONUS);
  assert.equal(threeInSim(simWith(hostedSquad(accountWith({}), SAMPLE).players)), trained.three);
});

test("My Team: the trained rating is what GameSim holds for that player", () => {
  assert.equal(threeInSim(simWith(ownedCards(trainedAccount))), trained.three + BONUS);
});

test("determinism guard: same squad, same game; an empty training record changes nothing", () => {
  const play = (players) => { const sim = simWith(players); sim.runFast(); return JSON.stringify(sim.exportState().score); };
  const base = hostedSquad(accountWith({}), SAMPLE).players;
  assert.equal(play(base), play(hostedSquad(accountWith({}), SAMPLE).players), "same inputs, same game");
  const untouched = accountWith({ [people[5].id]: { training: { attrs: {} } } });
  assert.equal(play(hostedSquad(untouched, SAMPLE).players), play(base), "an empty training record changes nothing");
});
