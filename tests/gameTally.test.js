// What each side did, counted as it happened (engine/sim.js `tally`): the numbers a coach report can show without inventing any.
import test from "node:test";
import assert from "node:assert/strict";
import { COACHES, TACTICS } from "../js/data/coaches.js";
import { boxOf, checksum, playGolden } from "./helpers/coachGolden.js";

const sum = (o) => Object.values(o).reduce((a, b) => a + b, 0);
const dantonio = () => COACHES.find((c) => c.id === "dantonio-2018-hou");

test("every counted possession names its tactic, the sides alternate, and counting does not move the game", () => {
  const sim = playGolden(11);
  for (const side of ["home", "away"]) {
    const t = sim.tally[side];
    assert.ok(t.poss > 70 && t.poss < 140, `${side} played a believable number of possessions (${t.poss})`);
    assert.equal(sum(t.tactics), t.poss, "one tactic recorded per possession");
    assert.ok(Object.keys(t.tactics).every((id) => TACTICS[id]), "only real tactic ids");
  }
  assert.ok(Math.abs(sim.tally.home.poss - sim.tally.away.poss) <= 25, "the two sides have similar possession counts (offensive rebounds give one side the ball again)");
  assert.equal(checksum(boxOf(sim)), checksum(boxOf(playGolden(11))), "same seed, same game");
});

test("under the player's own control one tactic is all that is ever counted; handed to a coach, the choices are recorded as made", () => {
  // adaptiveRotation off (B240 AC8): the tally counting is pinned to a known trajectory. With
  // targeted rotation on, the managed coach answers the matchup with a substitution instead and
  // never needs to change the offence in this seed (pace_space all 106 possessions, CI
  // 50483811230) — the premise moved, not the counting.
  const manual = playGolden(13, { coach: dantonio, autopilot: false, adaptiveRotation: false });
  assert.deepEqual(Object.keys(manual.tally.home.tactics), ["pace_space"], "nobody changed it: D'Antoni's own tactic the whole game");
  assert.equal(sum(manual.tally.home.schemes), 0, "and no defence scheme was asked for");

  const managed = playGolden(13, { coach: dantonio, autopilot: true, adaptiveRotation: false });
  const t = managed.tally.home;
  assert.equal(sum(t.tactics), t.poss, "every possession still counted once");
  assert.ok(Object.keys(t.tactics).length >= 2, `the coach changed the offence during the game (${JSON.stringify(t.tactics)})`);
  assert.ok(sum(t.schemes) > 0, "and the managed defence recorded the schemes it ran against the other side's possessions");
  assert.ok(sum(t.schemes) <= managed.tally.away.poss, "never more schemes than the opponent had possessions");
  assert.ok(t.doubles > 0, "and it did send doubles (asked for 60 times, sent when the ball was with the target)");
  assert.ok(t.doubles <= (t.schemes.double || 0), "a double is only sent when the double was asked for (and the ball is with the target)");
  assert.ok(t.doubles >= 0 && manual.tally.home.doubles === 0, "no double was sent while the player ran the defence himself");
});
