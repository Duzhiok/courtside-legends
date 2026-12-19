// B241: refreshMeters caches chem/fit by an input snapshot (lineup, playPos,
// orders, coach, tactic, primary) because it runs every possession and the
// recompute was ~12% of a fast-forwarded game. The cache must be invisible:
// at every step the meters equal a fresh teamChemistry/lineupFit computation,
// including right after each kind of input change.
import test from "node:test";
import assert from "node:assert/strict";
import { GameSim } from "../js/engine/sim.js";
import { teamChemistry, lineupFit } from "../js/engine/chemistry.js";
import { seededStream, hashSeed } from "../js/core/seededRandom.js";
import { realTeam } from "./helpers/realGame.js";

function assertMetersFresh(sim, when) {
  for (const side of [sim.home, sim.away]) {
    const opts = sim.ballOpts(side);
    assert.equal(side.chem, teamChemistry(side.onCourt, opts), `${when}: ${side.side} chem`);
    assert.equal(side.fit, lineupFit(side.onCourt, side.coach, side.tactic, opts), `${when}: ${side.side} fit`);
  }
}

test("cached meters always equal a fresh computation, across orders/tactic/playPos/philosophy/sub/focus changes", () => {
  const home = realTeam("CHI", 1996);
  const sim = new GameSim({
    home, away: realTeam("SEA", 1996), youSide: "home", injuries: false, speed: 3,
    rng: seededStream(hashSeed("meter-cache")), onEvent() {}, onTick() {}, onEnd() {},
  });
  sim.running = true;
  const step = (n, when) => {
    for (let i = 0; i < n && sim.running; i += 1) {
      sim.step();
      if (sim.paused) sim.setPaused(false);
      assertMetersFresh(sim, when);
    }
  };
  step(30, "plain possessions (cache hits)");
  sim.setPlayerOrders(home.players[0].id, { usage: "score", action: "iso" });
  assertMetersFresh(sim, "orders change");
  step(10, "after orders");
  sim.setPlayerOrders(home.players[1].id, { usage: "defend", action: "spot", aggression: "lock_d" });
  assertMetersFresh(sim, "off-ball orders");
  sim.setTactic("smallball");
  assertMetersFresh(sim, "tactic switch");
  step(10, "after tactic");
  sim.setPlayPos(home.players[2].id, "C");
  assertMetersFresh(sim, "playPos swap");
  sim.applyPhilosophy({ offense: 14, defense: 3, morale: 9, stamina: 6 });
  assertMetersFresh(sim, "philosophy (coach replaced)");
  step(10, "after philosophy");
  const bench = sim.home.bench[0];
  if (bench) {
    sim.substitute(sim.home.onCourt[4].id, bench.id);
    assertMetersFresh(sim, "substitution");
  }
  sim.setOffenseFocus(home.players[0].id);
  assertMetersFresh(sim, "offense focus (primaryId)");
  // Internal paths that change inputs without a public setter recomputing the
  // meters first: auto-subs swap onCourt inside resolvePossession, the clutch
  // restore rewrites orders, the adaptive coach reassigns the tactic. Simulate
  // each directly, then the next refresh must miss the cache.
  const out = sim.home.onCourt[0];
  const inn = sim.home.bench[0];
  sim.home.onCourt[0] = inn;
  sim.home.bench[0] = out;
  sim.refreshMeters();
  assertMetersFresh(sim, "direct onCourt swap (auto-sub path)");
  inn.orders = { ...(inn.orders || {}), usage: "defend", action: "spot", aggression: "lock_d" };
  sim.refreshMeters();
  assertMetersFresh(sim, "direct orders rewrite (clutch-restore path)");
  sim.away.tactic = { id: "smallball", needs: [] };
  sim.refreshMeters();
  assertMetersFresh(sim, "direct tactic reassignment (adaptive-coach path)");
  step(30, "late possessions");
  sim.stop(); // a clutch/timeout path may have armed the real-time loop timer
});
