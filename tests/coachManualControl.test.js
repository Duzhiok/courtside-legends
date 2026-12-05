// Coach Personality 2.0, control boundary (B209): a coach's personality decides only what the player has handed over.
// Whole live games with a strongly-styled coach on the user's side. Each autopilot switch owns exactly one channel:
//   autoOffense -> managedOffensePlan (tactic, tempo)   autoDefense -> managedDefense (scheme, defenseAggression)   autoRotation -> autoSubsByFatigue / garbageTimeSubs
// With a switch off, the matching decision point must never run for the user's side, and what the player set by hand must still be there at the final buzzer.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildCareerSpanIndex } from "../js/data/careerArc.js";
import { seasonToCard } from "../js/data/players.js";
import { COACHES } from "../js/data/coaches.js";
import { GameSim } from "../js/engine/sim.js";
import { seededStream, hashSeed } from "../js/core/seededRandom.js";

const ROWS = JSON.parse(readFileSync(new URL("../js/data/roster.json", import.meta.url), "utf8")).players;
buildCareerSpanIndex(ROWS);
const pick = (ids) => ids.map(([b, y]) => seasonToCard(ROWS.find((r) => r.bref === b && r.season === y)));
const THIBS = COACHES.find((c) => c.id === "thibs-2011-chi"); // defenseAggression 75, fatigueTolerance high, own tactics: the loudest personality there is

function liveGame(seed) {
  const h = pick([["paulch01", 2015], ["bryanko01", 2009], ["jamesle01", 2013], ["duncati01", 2003], ["goberru01", 2019], ["nashst01", 2007], ["allenra02", 2008], ["piercpa01", 2008]]);
  const a = pick([["curryst01", 2016], ["thompkl01", 2016], ["duranke01", 2017], ["greendr01", 2017], ["jordade01", 2016], ["iguodan01", 2015], ["livinsh01", 2016]]);
  Math.random = seededStream(hashSeed(`manual|${seed}`));
  const sim = new GameSim({
    home: { players: h, starterIds: h.slice(0, 5).map((p) => p.id), coach: structuredClone(THIBS) },
    away: { players: a, starterIds: a.slice(0, 5).map((p) => p.id), coach: { id: "t", name: "T", specialTactics: [], preferred: [], buffs: {} } },
    youSide: "home", injuries: false, speed: 3, rng: seededStream(hashSeed(`manual-rng|${seed}`)), onEvent: () => {}, onTick: () => {}, onEnd: () => {},
  });
  const calls = { offence: 0, defence: 0, fatigueSubs: 0, garbageSubs: 0, youCpuSubs: 0 };
  const spy = (name, key, only) => { const o = sim[name].bind(sim); sim[name] = (...args) => { if (!only || only(args)) calls[key] += 1; return o(...args); }; };
  spy("managedOffensePlan", "offence");
  spy("managedDefense", "defence");
  spy("autoSubsByFatigue", "fatigueSubs");
  spy("garbageTimeSubs", "garbageSubs", ([team]) => team === sim.you()); // the opponent is always the engine's: only the user's side counts
  spy("cpuAutoSub", "youCpuSubs", ([team]) => team === sim.you());
  return { sim, calls };
}

/** A real live (not quiet) game, stepped to the end; a paused game (timeouts) is resumed like a human pressing play. */
function finish(sim) {
  sim.start();
  for (let i = 0; i < 60000 && sim.running; i += 1) { if (sim.paused) sim.setPaused(false); sim.step(); }
  assert.equal(sim.running, false, "the game finished");
}

test("every switch off: the coach decides nothing for the user's side, and the player's own tactic, tempo and defence are there at the buzzer", () => {
  const { sim, calls } = liveGame(1);
  sim.setTactic("pace_space");
  sim.setTempo("grind");
  const star = sim.away.onCourt[0];
  sim.setDefenseScheme("focus", star.id);
  let schemeChanges = 0;
  const setScheme = sim.setDefenseScheme.bind(sim);
  sim.setDefenseScheme = (...args) => { schemeChanges += 1; return setScheme(...args); };
  finish(sim);
  assert.deepEqual(calls, { offence: 0, defence: 0, fatigueSubs: 0, garbageSubs: 0, youCpuSubs: 0 }, "no personality decision ran for the user's side");
  assert.equal(sim.you().tactic.id, "pace_space", "the tactic the player chose is the tactic he finished with");
  assert.equal(sim.you().gameplan.tempo, "grind", "and so is the pace");
  assert.equal(schemeChanges, 0, "nobody touched the defence scheme after the player set it");
});

test("each switch owns one channel: rotation alone never touches tactics or defence, offence alone never subs, defence alone never changes the offence", () => {
  const only = { rotation: { autoRotation: true }, offence: { autoOffense: true }, defence: { autoDefense: true } };
  for (const [name, on] of Object.entries(only)) {
    const { sim, calls } = liveGame(2);
    Object.assign(sim, on);
    finish(sim);
    if (name !== "rotation") assert.equal(calls.fatigueSubs + calls.garbageSubs, 0, `${name}: the rotation is still the player's`);
    if (name !== "offence") assert.equal(calls.offence, 0, `${name}: the tactic and tempo are still the player's`);
    if (name !== "defence") assert.equal(calls.defence, 0, `${name}: the defence is still the player's`);
    const own = { rotation: calls.fatigueSubs, offence: calls.offence, defence: calls.defence }[name];
    assert.ok(own > 0, `${name}: the switch the player turned on really runs (${own} calls)`);
  }
});

test("a player's manual tempo survives the coach being handed the offence: the coach's tempo lean is a fallback, not an override", () => {
  const { sim } = liveGame(3);
  sim.autoOffense = true;
  sim.setTempo("push");
  sim.quarter = 4; sim.clock = 90; sim.score = { home: 80, away: 70 }; // a lead and the clock running: the engine's own cue to slow down
  sim.managedOffensePlan({ light: false });
  assert.equal(sim.you().gameplan.tempo, "push", "the human's call stands");
});
