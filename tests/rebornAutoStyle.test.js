/**
 * B204 Task 5: `autoStyle`, what the AUTOPILOT's answers are built on. `extras` is on by default, `defense` off (owner's call); both only ever touch Automatic mode: a player who is
 * asked sees exactly the questions he saw before. Rules are pinned per rule; plays read the real engine and game results are never asserted (policy), only which moves ran and what comes back unchanged.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { GameSim } from "../js/engine/sim.js";
import { seededStream } from "../js/core/seededRandom.js";
import { realTeam } from "./helpers/realGame.js";
import { offenseMovesFor } from "../js/reborn/activeSkills.js";
import { buildDecisionContext, decisionQuality } from "../js/reborn/agency.js";
import { AUTO_STYLE, buildSeason, playGame } from "../js/reborn/season.js";
import { createRebornState } from "../js/reborn/identity.js";

const ROWS = JSON.parse(readFileSync(new URL("../js/data/roster.json", import.meta.url), "utf8")).players;
const EXTRAS = ["setscreen", "organize", "crash", "cut", "space"];

function liveSim(seed) {
  const sim = new GameSim({ home: realTeam("SEA", 1996), away: realTeam("CHI", 1996), youSide: "home", injuries: false, speed: 3, rng: seededStream(seed), onEvent: () => {}, onTick: () => {}, onEnd: () => {} });
  Object.assign(sim, { autoOffense: true, autoDefense: true, autoRotation: true, _quiet: true, running: true });
  return sim;
}

/** Every possession of ours in a few games where a context is built for each of the five on the floor: [default, wide]. */
function contexts(games = 3) {
  const out = [];
  for (let g = 0; g < games; g++) {
    const sim = liveSim(500 + g);
    for (let guard = 0; guard < 3000 && sim.running; guard++) {
      if (sim.possession === "home" && sim.clock > 30) {
        for (const p of sim.home.onCourt) {
          const args = { decisionId: `t|${g}|${guard}|${p.id}`, routine: true, importance: 0.2, offenseMoves: offenseMovesFor([]) };
          out.push([buildDecisionContext(sim, p.id, args), buildDecisionContext(sim, p.id, { ...args, wide: true })]);
        }
      }
      sim.step();
    }
  }
  return out;
}

test("1. wide only ADDS: the options of a question are the same plus the hero's own moves, and the values he is graded on do not move", () => {
  const all = contexts();
  let crowded = 0;
  for (const [base, wide] of all) {
    for (const o of base.options) assert.ok(wide.options.includes(o) || o === "screenAlt", `wide kept ${o}`);
    for (const k of Object.keys(base.values)) assert.equal(wide.values[k], base.values[k], `${k} is valued the same`);
    for (const o of base.options.filter((x) => !EXTRAS.includes(x))) assert.equal(decisionQuality(wide.values, o, wide.baseline), decisionQuality(base.values, o, base.baseline), `${o} is graded the same: the extras are team options and stay out of the median`);
    const added = wide.options.filter((o) => EXTRAS.includes(o) && !base.options.includes(o));
    if (added.length) crowded++;
    assert.ok(wide.options.length >= base.options.length - 1);
  }
  assert.ok(all.length > 50, "enough questions to mean something");
  assert.ok(crowded > 0, "and the width rule really did crowd a move out somewhere: that is what the switch is for");
});

test("2. wide is opt-in: leaving it out, or false, is the question as it always was", () => {
  const sim = liveSim(77);
  for (let i = 0; i < 80 && !(sim.possession === "home" && sim.clock > 30); i++) sim.step();
  const p = sim.home.onCourt[0];
  const args = { decisionId: "t|2", routine: true, importance: 0.2, offenseMoves: offenseMovesFor([]) };
  assert.deepEqual(buildDecisionContext(sim, p.id, args), buildDecisionContext(sim, p.id, { ...args, wide: false }));
});

test("3. a coach's call is still the whole question: wide does not stack moves on an instruction", () => {
  for (const [base, wide] of contexts(2)) {
    if (!base.coachInstruction) continue;
    for (const o of EXTRAS) assert.ok(!wide.options.includes(o) || base.options.includes(o), `${o} is not added under a call`);
  }
});

const hero = (seed) => {
  const reborn = createRebornState(seed, ROWS);
  return { reborn, base: { ...buildSeason(reborn, ROWS), league: false } };
};
async function play(seed, games, opts) {
  let { reborn, base } = hero(seed);
  const reports = [];
  for (let g = 0; g < games; g++) {
    reborn.player.coachTrust = 60;
    const out = await playGame(reborn, { ...base, index: g }, ROWS, { trainingDone: false, activeSkills: true, ...opts });
    reborn = out.reborn;
    reports.push(out.report);
  }
  return reports;
}
const defenseRan = (reports) => reports.reduce((t, r) => t + (r.defense || []).length, 0);

test("4. Automatic mode never answered a defensive question (Key does not ask it); with autoStyle.defense it does, and a move he chose really ran", async () => {
  const auto = { participation: { getMode: () => "auto" } };
  const off = await play("sm-9", 12, auto);
  const on = await play("sm-9", 12, { ...auto, autoStyle: { defense: true } });
  assert.equal(defenseRan(off), 0, "the autopilot's defense is empty: that is the gap");
  assert.ok(defenseRan(on) > 0, "asked, the hero chooses by the same rule and a gamble / press / rim / box-out goes through the engine");
  for (const r of on) for (const d of r.defense || []) assert.ok(["gamble", "press", "rim", "box"].includes(d.move));
});

test("5. autoStyle is the autopilot's alone: a player who is asked (or the classic game) is served exactly as before", async () => {
  const on = { defense: true, extras: true };
  const off = { defense: false, extras: false };
  // The asked player's hook writes down every question it is shown: which questions (and with which options) he is asked is the thing that must not move.
  const asked = (log) => ({ participation: { getMode: () => "high" }, // "high": its gate is tighter than the autopilot's defense gate (Full), so a leak would show
    onTakeover: async ({ context }) => { log.push(context.options.join(",")); return { choiceId: context.options.includes("stay") ? "stay" : "drive" }; } });
  const logOn = [], logOff = [];
  const reportsOn = await play("sm-11", 4, { ...asked(logOn), autoStyle: on });
  const reportsOff = await play("sm-11", 4, { ...asked(logOff), autoStyle: off });
  assert.ok(logOff.length > 20, "he was asked a good deal");
  assert.deepEqual(logOn, logOff, "high mode: the same questions with the same options, in the same order");
  assert.deepEqual(reportsOn, reportsOff, "high mode: not one possession differs");
  assert.deepEqual(await play("sm-11", 4, { autoStyle: on }), await play("sm-11", 4, { autoStyle: off }), "the classic game (no participation): not one possession differs");
});

const movesRan = (reports) => reports.reduce((t, r) => t + (r.offense || []).length, 0);

test("6. the defaults: extras on, defense off; {} and null are the defaults, and turning extras off puts a big's own moves back where the width rule had them", async () => {
  assert.deepEqual(AUTO_STYLE, { extras: true, defense: false });
  const auto = { participation: { getMode: () => "auto" } };
  const dflt = await play("sm-13", 30, auto);
  assert.deepEqual(await play("sm-13", 30, { ...auto, autoStyle: {} }), dflt, "{} is the defaults");
  assert.deepEqual(await play("sm-13", 30, { ...auto, autoStyle: null }), dflt, "null is the defaults");
  const narrow = await play("sm-13", 30, { ...auto, autoStyle: { extras: false } });
  assert.ok(movesRan(dflt) > movesRan(narrow), `a big runs more of his own moves once they are not crowded out (${movesRan(dflt)} against ${movesRan(narrow)})`);
  assert.equal(defenseRan(dflt), 0, "and the defense is still not asked unless the owner turns it on");
});
