// B320: B319 findings ①②③ trivial subset. careerWorkout / playerPool /
// careerTimeline read corrupt save/input shapes raw: null career or null
// roster entries threw, non-array collections spread/iterated weirdly,
// workouts["constructor"] read an inherited value and misreported "held",
// dealPlayerPool threw on non-iterable excludeIds / non-function ovrOf /
// non-array cards and dealt the whole pool for count=Infinity, and the
// timeline builders threw on non-array history/transactions/selections and
// null filter entries. Corrupt inputs now fall back to each function's
// existing defaults/empty/refusal shapes; nothing is fabricated and valid
// inputs stay byte-identical.
import test from "node:test";
import assert from "node:assert/strict";
import { createLeagueCareer } from "../js/modes/leagueCareer.js";
import { workoutBlock, workoutSquad } from "../js/modes/careerWorkout.js";
import { dealPlayerPool, PLAYER_POOL_SIZE } from "../js/modes/playerPool.js";
import { buildCareerTimeline, filterCareerTimeline } from "../js/modes/careerTimeline.js";
import { SCOUTING_RULE } from "../js/engine/draftScouting.js";

const STAT = ["scoring", "three", "mid", "paint", "pass", "defense", "rebound", "steal", "block", "speed", "strength", "stamina", "iq", "clutch"];
const card = (id, base) => ({
  id, bref: id, name: id, pos: "SF", age: 26, season: 2030, overall: base,
  ...Object.fromEntries(STAT.map((key) => [key, base])),
});

function career({ roster = 8 } = {}) {
  const ids = Array.from({ length: 30 }, (_, i) => `T${i}`);
  const mk = (id, n) => ({ id, name: id, players: Array.from({ length: n }, (_, i) => card(`${id}-p${i}`, 80 - i * 3)) });
  return createLeagueCareer({
    kind: "franchise", role: "GM", careerId: "wk",
    season: {
      phase: "regular", year: 2030, userTeamId: "T3", league: { teamIds: ids },
      teams: Object.fromEntries(ids.map((id) => [id, mk(id, id === "T3" ? roster : 10)])),
      standings: Object.fromEntries(ids.map((id) => [id, { w: 41, l: 41, pf: 0, pa: 0 }])),
      freeAgents: [],
    },
  });
}

const mkPool = (bref, ovr) => ({ id: `${bref}-2000-xxx`, bref, name: bref, _ovr: ovr });
const ovrOf = (c) => c._ovr;
const bigPool = [
  ...["s1", "s2", "s3", "s4", "s5"].map((b) => mkPool(b, 90)),
  ...["m1", "m2", "m3", "m4", "m5", "m6"].map((b) => mkPool(b, 80)),
  ...["r1", "r2", "r3", "r4", "r5", "r6", "r7", "r8"].map((b) => mkPool(b, 70)),
];

test("anchor: valid squad, deal and timeline are unchanged", () => {
  const squad = workoutSquad(career());
  assert.deepEqual(squad.partners.map((p) => p.id), ["T3-p4", "T3-p5"]);
  assert.deepEqual(squad.opponents.map((p) => p.id), ["T3-p1", "T3-p2", "T3-p3"]);
  assert.equal(dealPlayerPool(bigPool, { seed: "t1", ovrOf }).length, PLAYER_POOL_SIZE);
  const timeline = buildCareerTimeline({
    management: { seasonHistory: [{ year: 2030, teamId: "T3", record: { w: 41, l: 41 }, transactions: [{ type: "trade", year: 2030 }] }] },
    history: [],
  });
  assert.equal(timeline.length, 1);
  assert.equal(timeline[0].transactions.length, 1);
  assert.equal(filterCareerTimeline(timeline, "transactions").length, 1);
});

test("workoutSquad: null career / corrupt players fall back to the thin-roster refusal", () => {
  for (const bad of [null, undefined, {}, { season: null }]) {
    assert.throws(() => workoutSquad(bad), /too thin/, String(bad));
  }
  const stringPlayers = career();
  stringPlayers.season.teams.T3.players = "T3-p0T3-p1";
  assert.throws(() => workoutSquad(stringPlayers), /too thin/);
  const objectPlayers = career();
  objectPlayers.season.teams.T3.players = { 0: card("x", 80) };
  assert.throws(() => workoutSquad(objectPlayers), /too thin/);
});

test("workoutSquad: null roster entries are skipped, real players still field both sides", () => {
  const c = career();
  c.season.teams.T3.players = [null, ...c.season.teams.T3.players, null, "junk", 42];
  const squad = workoutSquad(c);
  assert.deepEqual(squad.partners.map((p) => p.id), ["T3-p4", "T3-p5"]);
  assert.deepEqual(squad.opponents.map((p) => p.id), ["T3-p1", "T3-p2", "T3-p3"]);
});

test("workoutBlock: prototype-key prospect ids are not misreported as held", () => {
  for (const prospectId of ["constructor", "__proto__", "toString"]) {
    const c = career();
    c.management.draft = {
      year: 2030, status: "in_progress", scouting: SCOUTING_RULE, seed: "s",
      prospects: [{ prospectId, player: card("prospect", 70) }],
    };
    c.management.scouting = { year: 2030, levels: {}, workouts: {} };
    assert.equal(workoutBlock(c, prospectId), null, prospectId);
    c.management.scouting.workouts = { [prospectId]: { line: {} } };
    assert.equal(workoutBlock(c, prospectId), "held", `${prospectId} really held`);
  }
});

test("dealPlayerPool: corrupt excludeIds / cards / ovrOf fall back, never throw or iterate chars", () => {
  assert.equal(dealPlayerPool(bigPool, { seed: "a", ovrOf, excludeIds: 42 }).length, PLAYER_POOL_SIZE);
  assert.equal(dealPlayerPool(bigPool, { seed: "a", ovrOf, excludeIds: {} }).length, PLAYER_POOL_SIZE);
  // A string is not a list of ids: its characters must not exclude cards.
  const dealt = dealPlayerPool(bigPool, { seed: "a", ovrOf, excludeIds: "s1-2000-xxx" });
  assert.equal(dealt.length, PLAYER_POOL_SIZE);
  assert.deepEqual(dealPlayerPool("not-cards", { seed: "a", ovrOf }), []);
  assert.deepEqual(dealPlayerPool({ 0: bigPool[0] }, { seed: "a", ovrOf }), []);
  assert.deepEqual(dealPlayerPool(null, { seed: "a", ovrOf }), []);
  // No rating function: still deals the count, unrated, from the pool.
  const unrated = dealPlayerPool(bigPool, { seed: "a", ovrOf: "nope" });
  assert.equal(unrated.length, PLAYER_POOL_SIZE);
  assert.equal(new Set(unrated.map((c) => c.bref)).size, PLAYER_POOL_SIZE);
});

test("dealPlayerPool: corrupt count falls back to the default size, fractions floor", () => {
  assert.equal(dealPlayerPool(bigPool, { seed: "a", ovrOf, count: Infinity }).length, PLAYER_POOL_SIZE);
  assert.equal(dealPlayerPool(bigPool, { seed: "a", ovrOf, count: NaN }).length, PLAYER_POOL_SIZE);
  assert.equal(dealPlayerPool(bigPool, { seed: "a", ovrOf, count: 2.5 }).length, 2);
  assert.equal(dealPlayerPool(bigPool, { seed: "a", ovrOf, count: -3 }).length, 0);
});

test("dealPlayerPool: same id under different brefs deals once; identity-less cards never deal", () => {
  const dupId = [mkPool("a", 90), { ...mkPool("b", 90), id: "a-2000-xxx" }, mkPool("c", 80), mkPool("d", 70)];
  const dealt = dealPlayerPool(dupId, { seed: "a", ovrOf, count: 4 });
  assert.equal(new Set(dealt.map((c) => c.id)).size, dealt.length);
  const noIdentity = [{ name: "ghost1", _ovr: 90 }, { name: "ghost2", _ovr: 90 }, mkPool("c", 80)];
  assert.deepEqual(dealPlayerPool(noIdentity, { seed: "a", ovrOf, count: 3 }).map((c) => c.bref), ["c"]);
});

test("buildCareerTimeline: non-array history shapes fall back to empty, never iterate chars", () => {
  for (const bad of [{}, "2030", 42]) {
    const timeline = buildCareerTimeline({
      management: { seasonHistory: bad, draftHistory: bad },
      history: bad,
    });
    assert.deepEqual(timeline, [], String(bad));
  }
  const mixed = buildCareerTimeline({
    management: {
      seasonHistory: [{ year: 2030, teamId: "T3", transactions: "trade" }],
      draftHistory: [{ year: 2030, selections: { 0: { teamId: "T3" } } }],
    },
    history: "events",
  });
  assert.equal(mixed.length, 1);
  assert.deepEqual(mixed[0].transactions, []);
  assert.equal(mixed[0].userDraftPick, null);
});

test("buildCareerTimeline: null transaction entries are skipped, real ones kept", () => {
  const timeline = buildCareerTimeline({
    management: {
      seasonHistory: [{
        year: 2030, teamId: "T3",
        transactions: [null, { type: "trade", year: 2030, day: 3 }, "junk", 42],
      }],
    },
    history: [],
  });
  assert.deepEqual(timeline[0].transactions.map((t) => t.type), ["trade"]);
});

test("filterCareerTimeline: null / shape-less entries never throw", () => {
  const timeline = [
    null,
    { year: 2030 },
    { year: 2031, record: { w: 1, l: 1 }, userDraftPick: { pickNumber: 1 }, transactions: [{ type: "trade" }] },
    { year: 2032, record: null, userDraftPick: null, transactions: "nope" },
  ];
  assert.equal(filterCareerTimeline(timeline, "all").length, 4);
  assert.deepEqual(filterCareerTimeline(timeline, "seasons").map((e) => e.year), [2031]);
  assert.deepEqual(filterCareerTimeline(timeline, "drafts").map((e) => e.year), [2031]);
  assert.deepEqual(filterCareerTimeline(timeline, "transactions").map((e) => e.year), [2031]);
});
