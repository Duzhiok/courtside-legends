/**
 * AS9: "chances created" - the shots a man's TEAMMATES take off a kick-out / hand-off / pick-and-roll pass he ran, made or missed (p.created = { a, m }). Unlike an assist
 * (this engine rolls it on its own, independent of the kick-out) it does not depend on whether the teammate then made it. It lives apart from the shot log: a passer who never
 * shot must still have NO shot log (missing = unknown).
 */
import test from "node:test";
import assert from "node:assert/strict";
import { createdOf, shotLogOf, tallyCreated, tallyShot } from "../js/engine/shotLog.js";
import { AWAKENING_RULES, evidenceFromReport } from "../js/career/player/signatureAwakening.js";
import { createDecidedTracker } from "../js/reborn/decided.js";
import { GameSim } from "../js/engine/sim.js";
import { seededStream } from "../js/core/seededRandom.js";
import { realTeam } from "./helpers/realGame.js";

test("1. the counter: attempts and makes, created on first use, a copy out, null when he set nothing up", () => {
  const p = {};
  assert.equal(createdOf(p), null, "no counter = none seen");
  tallyCreated(p, { made: true });
  tallyCreated(p, { made: false });
  tallyCreated(p, { made: false });
  assert.deepEqual(createdOf(p), { a: 3, m: 1 });
  const out = createdOf(p);
  out.a = 99;
  assert.equal(p.created.a, 3, "the report gets a copy");
  assert.equal(shotLogOf(p), null, "a passer who never shot still has NO shot log - a zero line would be a claim");
});

test("2. tallyShot credits the creator with the chance (made or missed) and the shooter with the shot; no creator, no credit", () => {
  const shooter = {}, passer = {};
  tallyShot(shooter, "three", { made: true, selfCreated: false, creator: passer });
  tallyShot(shooter, "mid", { made: false, selfCreated: false, creator: passer });
  tallyShot(shooter, "paint", { made: true, selfCreated: true });
  assert.deepEqual(createdOf(passer), { a: 2, m: 1 });
  assert.equal(createdOf(shooter), null, "his own creation credits nobody");
  assert.equal(shooter.shotLog.three.m, 1);
});

test("3. evidence: a report with the counter says how many (null = none = 0); a report from before it has no field (unknown, never a zero)", () => {
  const base = { game: 1, year: 2001, score: { home: 1, away: 0 }, won: true };
  const line = { min: 30, pts: 10, reb: 2, ast: 3, blk: 0, tov: 1 };
  assert.deepEqual([evidenceFromReport({ ...base, line: { ...line, created: { a: 7, m: 4 } } }).createdAtt, evidenceFromReport({ ...base, line: { ...line, created: { a: 7, m: 4 } } }).createdMade], [7, 4]);
  assert.equal(evidenceFromReport({ ...base, line: { ...line, created: null } }).createdAtt, 0, "a new report that says null: he set nothing up");
  assert.equal("createdAtt" in evidenceFromReport({ ...base, line }), false, "an old report: unknown");
});

test("4. in the real engine: chances are credited to a teammate's setup, makes never exceed attempts, never more chances than shots", () => {
  const total = { shots: 0, created: 0 };
  const by = new Map();
  for (let g = 0; g < 6; g++) {
    const sim = new GameSim({ home: realTeam("LAL", 2001), away: realTeam("SAS", 2003), youSide: "home", injuries: false, speed: 3, rng: seededStream(g * 31 + 7), onEvent() {}, onTick() {}, onEnd() {} });
    Object.assign(sim, { autoOffense: true, autoDefense: true, autoRotation: true, running: true });
    for (let i = 0; sim.running && i < 6000; i++) sim.step();
    for (const p of [...sim.home.roster, ...sim.away.roster]) {
      total.shots += p.stats.fga;
      const c = createdOf(p);
      if (!c) continue;
      assert.ok(c.m <= c.a, `${p.name}: makes ${c.m} cannot exceed attempts ${c.a}`);
      total.created += c.a;
      by.set(p.name, (by.get(p.name) || 0) + c.a);
    }
  }
  assert.ok(total.created > 0, "kick-outs and pick and rolls do create shots");
  assert.ok(total.created <= total.shots, "a chance is a shot somebody took: never more chances than shots");
  assert.ok(total.created < total.shots * 0.8, "and not every shot is somebody's setup");
});

test("5. garbage time: chances created there do not make the playmaker's key game, and the decided tracker counts them", () => {
  const base = { game: 1, year: 2001, score: { home: 100, away: 70 }, won: true };
  const line = { min: 30, pts: 10, reb: 2, ast: 3, blk: 0, tov: 1, created: { a: 14, m: 6 } };
  const garbage = (n) => ({ decided: { minutes: 8, gameScore: 3, counts: { blk: 0, reb: 0, ast: 0, tov: 0, createdAtt: n } } });
  const dime = AWAKENING_RULES.find((r) => r.skillId === "dime_dropper");
  const whole = evidenceFromReport({ ...base, line });
  assert.ok(dime.keyGame(whole), "14 chances, one turnover: a key game");
  const some = evidenceFromReport({ ...base, line, ...garbage(5) });
  assert.equal(some.createdAtt, 14, "ordinary evidence keeps the whole game");
  assert.equal(some.key.createdAtt, 9);
  assert.ok(!dime.keyGame({ ...some, ...some.key }), "9 of them outside garbage time is under the bar");
  assert.ok(dime.qualifies(some), "but the game still counts as an ordinary game");
  const hero = { id: "h", stats: { min: 0 } };
  const sim = { youSide: "home", home: { roster: [hero] }, away: { roster: [] }, quarter: 4, score: { home: 100, away: 70 } };
  const tr = createDecidedTracker(sim, "h");
  tr.before();
  hero.stats.min += 3;
  tallyCreated(hero, { made: true });
  tallyCreated(hero, { made: false });
  tr.after();
  assert.equal(tr.result().counts.createdAtt, 2);
});
