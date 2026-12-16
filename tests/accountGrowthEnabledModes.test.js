// The other half of accountGrowthIsolation.test.js. That file pins the modes that must NEVER read an account card's
// training / growth / stars. This one pins the modes that MUST read them (owner decision 2026-12-15): My Team, hosted
// league, and the single-player duel against gallery legends. Culling a trained card out of any of these would quietly
// make the Training Center pointless, and nothing else would notice.
import test from "node:test";
import assert from "node:assert/strict";
import { createMemoryStorage } from "./helpers/memoryStorage.js";

globalThis.localStorage = createMemoryStorage();

const { loadSampleRoster } = await import("./helpers/sampleRoster.js");
const SAMPLE = await loadSampleRoster();
const { ownedCards } = await import("../js/myteam/lineup.js");
const { ownedDuelists } = await import("../js/duel/duelStore.js");
const { hostedSquad } = await import("../js/data/hostedPlay.js");

const BONUS = 9; // divisible by 3, so the duel's `shooting` (mean of three/mid/paint) moves by a whole 3
const people = [];
for (const card of SAMPLE) {
  if (people.length === 6) break;
  if (card.three <= 80 && card.three > 0 && !people.some((p) => p.bref === card.bref)) people.push(card);
}
assert.equal(people.length, 6, "the sample roster must offer six different people with room to train");
const [trained, ...rest] = people;

const accountWith = (cardMods) => ({ id: "growth-modes", playerIds: people.map((p) => p.id), cardMods });
const plain = accountWith({});
const withTraining = accountWith({ [trained.id]: { training: { attrs: { three: BONUS } } } });
const pick = (cards) => cards.find((c) => c.id === trained.id);

test("fixture: training really changes the resolved card, and only that card", () => {
  assert.equal(pick(ownedCards(withTraining)).three, pick(ownedCards(plain)).three + BONUS);
  for (const other of rest) {
    assert.equal(ownedCards(withTraining).find((c) => c.id === other.id).three, ownedCards(plain).find((c) => c.id === other.id).three);
  }
});

test("My Team: the lineup sees the trained card", () => {
  assert.equal(pick(ownedCards(withTraining)).three, trained.three + BONUS);
});

test("hosted league: the squad is built from the trained card (breakthrough stripped, growth kept)", () => {
  const squad = hostedSquad(withTraining, SAMPLE);
  assert.ok(squad, "six distinct people can field a hosted squad");
  assert.equal(pick(squad.players).three, trained.three + BONUS);
  assert.equal(pick(hostedSquad(plain, SAMPLE).players).three, trained.three);
});

test("single-player duel: the owned duelist carries the training", () => {
  const train = ownedDuelists(withTraining).find((d) => d.id === trained.id);
  const base = ownedDuelists(plain).find((d) => d.id === trained.id);
  assert.equal(train.shooting, base.shooting + BONUS / 3);
});
