// B209: a man on `usage: organize` no longer passes first ~94% of the time (he took 0.13x of his real shots). Measured fidelity lives in
// scripts/measure/orders-usage-pairing.mjs; here the rule, and that the engine really applies it (and spares a Reborn hero).
import test from "node:test";
import assert from "node:assert/strict";
import { GameSim, ORGANIZE_KICK_CAP, organizeKickCap } from "../js/engine/sim.js";
import { hashSeed, seededStream } from "../js/core/seededRandom.js";
import { realTeam } from "./helpers/realGame.js";

test("organizeKickCap: only a non-hero on organize usage is capped, and only down", () => {
  const organizer = { orders: { usage: "organize" } };
  assert.equal(organizeKickCap(organizer, 0.94), ORGANIZE_KICK_CAP);
  assert.equal(organizeKickCap(organizer, 0.3), 0.3, "below the cap nothing changes");
  assert.equal(organizeKickCap({ orders: { usage: "organize" }, rebornClone: true }, 0.94), 0.94, "a Reborn hero keeps the old chance");
  assert.equal(organizeKickCap({ orders: { usage: "score" } }, 0.94), 0.94, "another usage is not capped");
  assert.equal(organizeKickCap({ orders: { aggression: "low" } }, 0.94), 0.94, "low aggression alone is not capped (defenders at 1.03x would starve)");
  assert.equal(organizeKickCap({}, 0.94), 0.94);
  assert.equal(organizeKickCap(null, 0.94), 0.94, "no ball handler, no change");
});

const GAMES = 14;
function draymondFgaPer36({ hero = false } = {}) {
  let fga = 0, min = 0;
  for (let g = 0; g < GAMES; g++) {
    const home = realTeam("GSW", 2022);
    const draymond = home.players.find((p) => /Draymond/.test(p.name));
    if (hero) draymond.rebornClone = true;
    const sim = new GameSim({ home, away: realTeam("BOS", 2022), youSide: "home", injuries: false, speed: 3, rng: seededStream(hashSeed(`b209-${g}`)), onEvent() {}, onTick() {}, onEnd() {} });
    const mine = [...sim.home.onCourt, ...sim.home.bench].find((p) => p.id === draymond.id);
    assert.equal(mine.orders?.usage, "organize", "the fixture is a real organizer: the engine's recommended orders say so");
    assert.equal(!!mine.rebornClone, hero, "the hero marker survives the sim's own copy of the card");
    sim.runFast();
    fga += mine.stats.fga; min += mine.stats.min;
  }
  return (fga / min) * 36;
}

test("the engine applies it: a real organizer shoots like a player again, a Reborn hero on the same orders does not (measured 0.9 -> 3.8 FGA/36, real 7.0)", () => {
  const spared = draymondFgaPer36({ hero: true });
  const capped = draymondFgaPer36();
  assert.ok(spared < 2.5, `a hero keeps the old pass-first chance (${spared.toFixed(1)} FGA/36)`);
  assert.ok(capped > 2.5 && capped > spared + 1, `capped he shoots (${capped.toFixed(1)} vs ${spared.toFixed(1)} FGA/36)`);
});
