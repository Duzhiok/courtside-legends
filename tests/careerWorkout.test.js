import test from "node:test";
import assert from "node:assert/strict";
import { createLeagueCareer } from "../js/modes/leagueCareer.js";
import { scoutingBoard, scoutProspect, scoutingBudget } from "../js/modes/careerScouting.js";
import { inviteWorkout, workoutBlock } from "../js/modes/careerWorkout.js";
import { WORKOUT_AREAS, WORKOUT_COST, areaTruth, workoutRead } from "../js/engine/draftWorkout.js";

const STAT = ["scoring", "three", "mid", "paint", "pass", "defense", "rebound", "steal", "block", "speed", "strength", "stamina", "iq", "clutch"];
const card = (id, base) => ({
  id, bref: id, name: id, pos: "SF", age: 26, season: 2030, overall: base,
  ...Object.fromEntries(STAT.map((key) => [key, base])),
});

function career({ games = 82, roster = 8, teams = 30, role = "GM" } = {}) {
  const ids = Array.from({ length: teams }, (_, i) => `T${i}`);
  const mk = (id, n) => ({ id, name: id, players: Array.from({ length: n }, (_, i) => card(`${id}-p${i}`, 80 - i * 3)) });
  return createLeagueCareer({
    kind: "franchise", role, careerId: "wk",
    season: {
      phase: "regular", year: 2030, userTeamId: "T3", league: { teamIds: ids },
      teams: Object.fromEntries(ids.map((id) => [id, mk(id, id === "T3" ? roster : 10)])),
      standings: Object.fromEntries(ids.map((id) => [id, { w: Math.ceil(games / 2), l: Math.floor(games / 2), pf: 0, pa: 0 }])),
      freeAgents: [],
    },
  });
}
const firstId = (c) => scoutingBoard(c).rows[0].prospect.prospectId;

test("a workout plays a real 3v3, keeps the prospect's own box line, and costs 2 points", () => {
  const c = career();
  const id = firstId(c);
  const before = scoutingBudget(c).available;
  const next = inviteWorkout(c, id);
  const row = scoutingBoard(next).rows.find((r) => r.prospect.prospectId === id);
  assert.equal(scoutingBudget(next).available, before - WORKOUT_COST);
  assert.ok(row.workout && row.workoutCost === null);
  const { line } = row.workout;
  assert.ok(line.fga1 + line.fga2 + line.tov + line.ast + line.reb + line.stl + line.blk > 0, "he actually played");
  assert.ok(line.fgm1 <= line.fga1 && line.fgm2 <= line.fga2);
  assert.equal(c.management.scouting, undefined, "the input career is untouched");
});

test("one workout per prospect; same career and seed -> the same line; a refused invite changes nothing", () => {
  const c = career();
  const id = firstId(c);
  const a = inviteWorkout(c, id);
  const b = inviteWorkout(c, id);
  assert.deepEqual(a.management.scouting.workouts, b.management.scouting.workouts);
  assert.equal(workoutBlock(a, id), "held");
  assert.throws(() => inviteWorkout(a, id), /held/);
});

test("the area reads contain the true area value, are not centred on it, and are read off the real card", () => {
  const c = career();
  const prospect = scoutingBoard(c).rows[0].prospect;
  const read = workoutRead(prospect, { seed: "s" });
  let offCentre = 0;
  for (const area of Object.keys(WORKOUT_AREAS)) {
    const truth = areaTruth(prospect.player, area);
    assert.ok(read[area].min <= truth && truth <= read[area].max, `${area} band holds the truth`);
    if (Math.abs((read[area].min + read[area].max) / 2 - truth) > 0.5) offCentre += 1;
  }
  assert.ok(offCentre >= 1, "at least one band is visibly off-centre");
  const rich = structuredClone(prospect);
  rich.player.three = 99; rich.player.mid = 99;
  assert.ok(workoutRead(rich, { seed: "s" }).shooting.min >= 90, "a shooter reads like one");
});

test("refusals: not enough points, a thin roster, a stranger, a player-role career", () => {
  const broke = career({ games: 0 });
  const id = firstId(broke);
  let c = broke;
  assert.equal(scoutingBudget(c).available, 2);
  c = inviteWorkout(c, id);
  assert.equal(workoutBlock(c, scoutingBoard(c).rows[1].prospect.prospectId), "points");
  assert.equal(workoutBlock(career({ roster: 5 }), firstId(career({ roster: 5 }))), "roster");
  assert.equal(workoutBlock(broke, "nobody"), "not-in-class");
  assert.throws(() => inviteWorkout(broke, "nobody"), /not-in-class/);
  const player = career({ role: "PLAYER" });
  assert.equal(workoutBlock(player, firstId(player)), "role");
  assert.throws(() => inviteWorkout(player, firstId(player)));
});

test("scouting after a workout keeps it, and the points add up (levels + workouts)", () => {
  const c = career();
  const id = firstId(c);
  const worked = inviteWorkout(c, id);
  const scouted = scoutProspect(worked, id);
  assert.ok(scoutingBoard(scouted).rows.find((r) => r.prospect.prospectId === id).workout);
  assert.equal(scoutingBudget(scouted).spent, WORKOUT_COST + 1);
});

test("a workout never changes the bands the scouts hold or the prospect himself", () => {
  const c = career();
  const id = firstId(c);
  const rowOf = (x) => scoutingBoard(x).rows.find((r) => r.prospect.prospectId === id);
  const before = rowOf(c);
  const after = rowOf(inviteWorkout(c, id));
  assert.deepEqual(after.report, before.report);
  assert.deepEqual(after.prospect, before.prospect);
});
