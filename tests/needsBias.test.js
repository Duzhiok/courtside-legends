/**
 * B401 follow-up: a generated prospect has a GM-layer character (`needsBias`) that only playerNeeds reads. The promise worth pinning is the negative one:
 * no game, no rating and no v1 draft moves because of it.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { GameSim } from "../js/engine/sim.js";
import { seededStream } from "../js/core/seededRandom.js";
import { completeProspectCard } from "../js/data/prospectCard.js";
import { LEGACY_GENERATOR, PROSPECT_GENERATOR, generatedProspect } from "../js/engine/prospectGenerator.js";
import { NEED_IDS, NEEDS_BIAS_SPREAD, needsBiasFor, playerNeeds } from "../js/engine/playerNeeds.js";

const prospect = (i, generator = PROSPECT_GENERATOR) => generatedProspect(1996, i, "nb-seed", generator).player;

test("a v2 prospect carries a deterministic, bounded character, never on development, never -0", () => {
  for (let i = 0; i < 40; i += 1) {
    const bias = prospect(i).needsBias;
    assert.deepEqual(bias, prospect(i).needsBias, "the same man reads the same");
    assert.equal("development" in bias, false, "development is a fact about his age");
    for (const id of NEED_IDS.filter((n) => n !== "development")) {
      assert.ok(Math.abs(bias[id]) <= NEEDS_BIAS_SPREAD, id);
      assert.equal(Object.is(bias[id], -0), false, `${id}: -0 would not survive a save round-trip`);
    }
  }
  assert.notDeepEqual(prospect(1).needsBias, prospect(2).needsBias, "two men differ");
  assert.deepEqual(needsBiasFor("generated-1996-3"), prospect(3).needsBias, "stamped from his own id");
});

test("a v1 draft is bit-for-bit what it was: no character field at all", () => {
  for (let i = 0; i < 10; i += 1) assert.equal("needsBias" in prospect(i, LEGACY_GENERATOR), false);
});

test("playerNeeds: no bias reads exactly as before; a bias moves only that dimension, and a corrupt one reads as none", () => {
  const card = completeProspectCard({ ...prospect(5) });
  delete card.needsBias;
  const plain = playerNeeds(card, { overall: 60 });
  assert.deepEqual(playerNeeds({ ...card, needsBias: {} }, { overall: 60 }), plain);
  for (const bad of [null, "x", [], { financial: "a", loyalty: NaN }]) assert.deepEqual(playerNeeds({ ...card, needsBias: bad }, { overall: 60 }).dims, plain.dims, JSON.stringify(bad));
  const moved = playerNeeds({ ...card, needsBias: { loyalty: 10 } }, { overall: 60 });
  for (const id of NEED_IDS) {
    if (id === "loyalty") assert.ok(moved.dims[id] > plain.dims[id]);
    else assert.equal(moved.dims[id], plain.dims[id], id);
  }
  const huge = playerNeeds({ ...card, needsBias: { loyalty: 9999 } }, { overall: 60 });
  assert.ok(huge.dims.loyalty - plain.dims.loyalty <= NEEDS_BIAS_SPREAD, "the offset is capped at the generator's own spread");
});

test("the same generated men play the same game with or without the character: GameSim never reads it", () => {
  const roster = (strip) => Array.from({ length: 10 }, (_, i) => {
    const card = completeProspectCard({ ...prospect(i) });
    if (strip) delete card.needsBias;
    return card;
  });
  const play = (strip) => {
    const home = { name: "H", players: roster(strip) };
    const away = { name: "A", players: Array.from({ length: 10 }, (_, i) => {
      const card = completeProspectCard({ ...prospect(20 + i) });
      if (strip) delete card.needsBias;
      return card;
    }) };
    let end = null;
    const sim = new GameSim({ home, away, youSide: "home", injuries: false, speed: 3, rng: seededStream(11), onEvent() {}, onTick() {}, onEnd: (s) => { end = s; } });
    return JSON.stringify(sim.runFast() || end || sim.snapshot());
  };
  assert.ok(roster(false)[0].needsBias, "the cards really do carry it");
  assert.equal(play(false), play(true));
});
