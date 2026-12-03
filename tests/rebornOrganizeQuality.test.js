/**
 * AS5d: running the offence counts for HOW GOOD the setup is: the passer's passing, IQ and handle, what the receiver can do with it, the man closing out, and dime_dropper. A good passer
 * makes a real look, a poor one a worse look than the engine's average. Measured (scripts/measure/organize-quality.mjs, 14,600 possessions a group): counted - not counted is
 * +0.001 / +0.028 / +0.085 +/-0.024 for poor / average / good passers. Pure rules, the make-probability seam, one live possession, the words.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { GameSim, calcMakeProb } from "../js/engine/sim.js";
import { ORGANIZE_TUNING, organizeQuality, organizeSetupMake } from "../js/engine/organizePlan.js";
import { seededStream } from "../js/core/seededRandom.js";
import { realTeam } from "./helpers/realGame.js";
import { offenseMovesFor } from "../js/reborn/activeSkills.js";
import { organizeOffer, organizeValue, playOrganizePossession } from "../js/reborn/offenseMoves.js";
import { createCooldowns } from "../js/reborn/activeSkills.js";
import { offenseOptionLabel } from "../js/ui/reborn/offenseMovesView.js";

const avg = { pass: 60, iq: 60, handle: 60 };
const finisher = { catchShoot: 60, paint: 60 };
const closer = { perimDef: 60 };
const q = (org, rec = finisher, def = closer) => organizeQuality(org, rec, def);

test("1. quality follows the passer, the finisher and the man closing out - and stays on its scale", () => {
  const base = q(avg);
  assert.ok(q({ ...avg, pass: 85 }) > base + 0.15 && q({ ...avg, pass: 35 }) < base - 0.15, "passing");
  assert.ok(q({ ...avg, iq: 85 }) > base && q({ ...avg, iq: 35 }) < base, "reading the floor");
  assert.ok(q({ ...avg, handle: 85 }) > base, "a secure handle");
  assert.ok(q(avg, { catchShoot: 85, paint: 40 }) > base && q(avg, { catchShoot: 40, paint: 40 }) < base, "what the receiver can do with it");
  assert.ok(q(avg, finisher, { perimDef: 85 }) < base && q(avg, finisher, { perimDef: 35 }) > base, "a good closer-out takes it back");
  assert.ok(q({ ...avg, pass: 85 }) > q({ ...avg, iq: 85 }) && q({ ...avg, iq: 85 }) > q({ ...avg, handle: 85 }), "passing counts most, then the read, then the handle");
  assert.equal(organizeQuality(null), 0);
  assert.ok(Math.abs(organizeQuality({ pass: 99, iq: 99, handle: 99, skills: ["dime_dropper"] }, { catchShoot: 99 }, { perimDef: 1 })) <= 1);
  assert.ok(Math.abs(organizeQuality({ pass: 1, iq: 1, handle: 1 }, { catchShoot: 1, paint: 1 }, { perimDef: 99 })) <= 1);
  assert.ok(organizeQuality(avg) === organizeQuality({ ...avg, skills: ["pnr_master", "glove"] }), "the pick and roll handler's skill is not a setup skill");
});

test("2. dime_dropper starts him higher; the make it adds is bounded by what was measured", () => {
  const dime = { ...avg, skills: ["dime_dropper"] };
  assert.ok(q(dime) > q(avg) + 0.3);
  assert.ok(ORGANIZE_TUNING.dimeShift > 0);
  assert.equal(organizeSetupMake(avg, finisher, closer), ORGANIZE_TUNING.setupMax * q(avg));
  assert.ok(organizeSetupMake({ pass: 99, iq: 99, handle: 99, skills: ["dime_dropper"] }, { catchShoot: 99 }, null) <= ORGANIZE_TUNING.setupMax);
  assert.ok(organizeSetupMake({ pass: 20, iq: 20, handle: 20 }, finisher, closer) < 0, "a poor passer's look is worse than the engine's average");
  assert.equal(offenseMovesFor(["dime_dropper"]).find((m) => m.move === "organize").skill, "dime_dropper");
  assert.equal(offenseMovesFor(["pnr_master"]).find((m) => m.move === "organize").skill, null);
});

test("3. the engine reads it: the same shot is likelier off a good setup and less likely off a poor one; with none asked for it is the old number", () => {
  const sim = new GameSim({ home: realTeam("SEA", 1996), away: realTeam("CHI", 1996), youSide: "home", injuries: false, speed: 3, rng: seededStream(5), onEvent: () => {}, onTick: () => {}, onEnd: () => {} });
  const shooter = { ...sim.home.onCourt[0], mid: 45, midFg: 0.36, offDribble: 45, catchShoot: 45 }; // well under the zone's cap, or a bonus is capped away
  const make = (setupBoost) => calcMakeProb(shooter, { zone: "mid", pts: 2 }, 0.3, sim.home, sim.away, sim.away.onCourt[0], {}, null, { scheme: "drive_kick", kickedOut: true, setupBoost });
  assert.ok(make(0.03) - make(0) > 0.02 && make(-0.03) < make(0));
  assert.equal(make(undefined), make(0));
});

test("4. the price follows the passer, in the measured direction; the offer carries his own part of the setup", () => {
  assert.ok(organizeValue(-0.25) < -0.03 && organizeValue(0.04) > -0.015 && organizeValue(0.46) > 0.03, "poor costs, good pays");
  assert.ok(organizeValue(0.46) > organizeValue(0.04) && organizeValue(0.04) > organizeValue(-0.25));
  assert.equal(organizeValue(undefined), organizeValue(0));
  const sim = new GameSim({ home: realTeam("SEA", 1996), away: realTeam("CHI", 1996), youSide: "home", injuries: false, speed: 3, rng: seededStream(7), onEvent: () => {}, onTick: () => {}, onEnd: () => {} });
  Object.assign(sim, { autoOffense: true, autoDefense: true, autoRotation: true, _quiet: true, running: true, clock: 600 });
  for (let i = 0; i < 60 && !(sim.possession === "home" && sim.clock > 30); i++) sim.step();
  const best = [...sim.home.onCourt].sort((a, b) => b.pass - a.pass)[0];
  Object.assign(best, { pass: 62, iq: 55, handle: 55, skills: [] }); // an ordinary passer: the best one is already near the top of the scale
  const offer = organizeOffer(sim, best.id);
  assert.ok(offer && Number.isFinite(offer.quality));
  best.skills = [...(best.skills || []), "dime_dropper"];
  assert.ok(organizeOffer(sim, best.id).quality > offer.quality + 0.2);
});

test("5. a live possession: the kick-out carries the setup's quality when it is asked for and not when it is not, and the flag never leaks past the possession", () => {
  const run = (quality, weight) => {
    const sim = new GameSim({ home: realTeam("SEA", 1996), away: realTeam("CHI", 1996), youSide: "home", injuries: false, speed: 3, rng: seededStream(11), onEvent: () => {}, onTick: () => {}, onEnd: () => {} });
    Object.assign(sim, { autoOffense: true, autoDefense: true, autoRotation: true, _quiet: true, running: true, clock: 600 });
    const hero = [...sim.home.onCourt].sort((a, b) => b.pass - a.pass)[0];
    const seen = [];
    const step = sim.step.bind(sim);
    sim.step = () => { step(); if (sim.organizeUsed && typeof sim.organizeUsed.boost === "number") seen.push(sim.organizeUsed.boost); };
    for (let i = 0; i < 400 && sim.running && seen.length < 3; i++) {
      if (sim.possession !== "home" || sim.clock < 30) { step(); continue; }
      playOrganizePossession(sim, { playerId: hero.id, cooldowns: createCooldowns(), ...(quality === undefined ? {} : { quality }), ...(weight ? { weight } : {}) });
      assert.equal(sim.organizeCounted, 0, "cleared after the possession");
    }
    return seen;
  };
  const asked = run(undefined);
  assert.ok(asked.length >= 1 && asked.every((b) => b !== 0), "by default every kick-out he runs carries the quality");
  const notAsked = run(false);
  assert.equal(notAsked.length, 0, "and with it switched off none does");
  const heavy = run(undefined, 4);
  assert.ok(heavy.length >= 1 && Math.abs(heavy[0] / asked[0] - 4) < 1e-9, "a takeover stretch weights the same setup (same seed, the first kick-out is the same one) four times as much");
});

test("6. the words say how good HIS eye is, that a weak one costs, and that a clean pass is a good pass whatever the shot did", () => {
  for (const [value, zh, en] of [[0.5, "出色", "sharp"], [0, "一般", "ordinary"], [-0.4, "偏弱", "weak"]]) {
    assert.match(offenseOptionLabel("organize", { organizeOffer: { quality: value } }, "zh")[1], new RegExp(`传球视野${zh}`));
    assert.match(offenseOptionLabel("organize", { organizeOffer: { quality: value } }, "en")[1], new RegExp(`passing eye is ${en}`));
  }
  const text = offenseOptionLabel("organize", { organizeOffer: { quality: -0.4 } }, "en")[1];
  assert.match(text, /does worse than playing it naturally/);
  assert.match(text, /No guarantee/);
  assert.doesNotMatch(offenseOptionLabel("organize", { organizeOffer: { quality: 0.5 } }, "en")[1], /[\u4e00-\u9fff]/);
});
