/**
 * B384: corrupt-input guards for js/career/stints.js and
 * js/career/careerIdentitySnapshot.js. Valid inputs are byte-identical;
 * corrupt values fall back to existing default/empty shapes and never
 * fabricate a stint, identity, stat, year, team, or result.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { buildStintRecord, burnedBridgeTeamIds, stintSpan } from "../js/career/stints.js";
import {
  snapshotIdentityPlaces,
  careerIdentitySnapshot,
  resolveCareerIdentityPlaces,
} from "../js/career/careerIdentitySnapshot.js";

const root = () => ({
  story: { employer: "CHI", startYear: 1991 },
  leagueCareer: { season: { year: 1995 } },
});
const performance = { seasons: 5, wins: 220, games: 300, championships: 1 };
const PLACES = { birthplace: "Chicago", grewUpIn: "Naperville", representedCity: "Chicago" };

test("anchor: valid stint/identity inputs are unchanged", () => {
  assert.deepEqual(buildStintRecord(root(), performance, "fired"), {
    teamId: "CHI", startYear: 1991, endYear: 1995, seasons: 5,
    wins: 220, losses: 80, championships: 1, reason: "fired",
  });
  assert.deepEqual(burnedBridgeTeamIds({ coach: { stints: [
    { teamId: "CHI", reason: "poached" }, { teamId: "LAL", reason: "fired" },
  ] } }), ["CHI"]);
  assert.equal(stintSpan({ startYear: 1991, seasons: 5 }), "1991–1995");
  assert.equal(stintSpan({ startYear: 1991, seasons: 1 }), "1991");
  assert.deepEqual(snapshotIdentityPlaces(PLACES), PLACES);
  assert.deepEqual(careerIdentitySnapshot({ identitySnapshot: PLACES }), PLACES);
  assert.deepEqual(resolveCareerIdentityPlaces({}, { profile: { identityPlaces: PLACES } }), PLACES);
  assert.deepEqual(resolveCareerIdentityPlaces({}, { identityPlaces: PLACES }), PLACES);
  assert.throws(() => buildStintRecord({}, performance, "fired"), TypeError);
  assert.throws(() => buildStintRecord(null, performance, "fired"), TypeError);
});

test("buildStintRecord: corrupt performance counts never fabricate stats", () => {
  for (const bad of ["5", Infinity, NaN, true, null, undefined, {}, []]) {
    const stint = buildStintRecord(root(),
      { seasons: bad, wins: bad, games: bad, championships: bad }, "fired");
    assert.deepEqual(
      [stint.seasons, stint.wins, stint.losses, stint.championships], [0, 0, 0, 0],
      `count ${String(bad)} must not coerce into a stat`);
  }
  // String arithmetic used to fabricate losses ("300" - "220" = 80).
  const stint = buildStintRecord(root(),
    { seasons: "5", wins: "220", games: "300", championships: "1" }, "fired");
  assert.deepEqual([stint.seasons, stint.wins, stint.losses, stint.championships], [0, 0, 0, 0]);
  // Non-record performance reads as no recorded performance, not a throw/fabrication.
  for (const bad of [null, undefined, "x", 42, []]) {
    const s = buildStintRecord(root(), bad, "fired");
    assert.deepEqual([s.seasons, s.wins, s.losses, s.championships], [0, 0, 0, 0]);
  }
  // Negative counts clamp to the existing no-negative-losses shape.
  const neg = buildStintRecord(root(),
    { seasons: -2, wins: -5, games: -1, championships: -1 }, "fired");
  assert.deepEqual([neg.seasons, neg.wins, neg.losses, neg.championships], [0, 0, 0, 0]);
});

test("buildStintRecord: corrupt team/years/reason fall back, non-record story/leagueCareer refuse", () => {
  const stint = buildStintRecord(
    { story: { employer: { toString: () => "CHI" }, startYear: "1991" },
      leagueCareer: { season: { year: "1995" } } },
    performance, { toString: () => "fired" });
  assert.equal(stint.teamId, null);
  assert.equal(stint.startYear, null);
  assert.equal(stint.endYear, null);
  assert.equal(stint.reason, null);
  for (const badRoot of [
    { story: "CHI", leagueCareer: {} },
    { story: [], leagueCareer: {} },
    { story: {}, leagueCareer: "x" },
    { story: {}, leagueCareer: [] },
    { story: true, leagueCareer: true },
  ]) {
    assert.throws(() => buildStintRecord(badRoot, performance, "fired"), TypeError);
  }
  // Corrupt season container reads as missing year (existing null shape).
  assert.equal(buildStintRecord(
    { story: { employer: "CHI", startYear: 1991 }, leagueCareer: { season: "1995" } },
    performance, "fired").endYear, null);
});

test("burnedBridgeTeamIds: only real poached stints with a string team burn a bridge", () => {
  const ids = burnedBridgeTeamIds({ coach: { stints: [
    null, "poached", 42,
    { reason: "poached" },
    { reason: "poached", teamId: 42 },
    { reason: "poached", teamId: { toString: () => "CHI" } },
    { reason: "poached", teamId: "" },
    Object.assign([], { reason: "poached", teamId: "LAL" }),
    { reason: "poached", teamId: "CHI" },
  ] } });
  assert.deepEqual(ids, ["CHI"]);
  assert.deepEqual(burnedBridgeTeamIds(null), []);
  assert.deepEqual(burnedBridgeTeamIds({ coach: { stints: "CHI" } }), []);
});

test("stintSpan: corrupt stint/seasons never fabricate a span and never throw", () => {
  for (const bad of [null, undefined, "1991", 42, []]) {
    assert.equal(stintSpan(bad), "");
  }
  for (const bad of ["5", Infinity, NaN, true, 2.5, null, {}]) {
    assert.equal(stintSpan({ startYear: 1991, seasons: bad }), "1991",
      `seasons ${String(bad)} must not fabricate an end year`);
  }
});

test("identity snapshot: non-string places never coerce into a city", () => {
  for (const bad of [123, true, ["Chicago"], { toString: () => "Chicago" },
    { toString() { throw new Error("boom"); } }]) {
    assert.equal(snapshotIdentityPlaces({ birthplace: bad }), null,
      `place ${typeof bad} must not coerce into an identity`);
  }
  // A corrupt field drops to null; real string siblings survive.
  assert.deepEqual(
    snapshotIdentityPlaces({ birthplace: 123, grewUpIn: "Naperville", representedCity: ["Chicago"] }),
    { birthplace: null, grewUpIn: "Naperville", representedCity: null });
  // Arrays / non-records are not places, even with place-shaped properties.
  assert.equal(snapshotIdentityPlaces(Object.assign([], PLACES)), null);
  assert.equal(careerIdentitySnapshot(Object.assign([], { identitySnapshot: PLACES })), null);
  assert.equal(careerIdentitySnapshot({ identitySnapshot: { birthplace: 123 } }), null);
});

test("resolveCareerIdentityPlaces: corrupt account shapes read as no live places", () => {
  assert.equal(resolveCareerIdentityPlaces({}, { profile: { identityPlaces: { birthplace: 123 } } }), null);
  assert.equal(resolveCareerIdentityPlaces({}, Object.assign([], { identityPlaces: PLACES })), null);
  assert.equal(resolveCareerIdentityPlaces({}, "Chicago"), null);
  assert.equal(resolveCareerIdentityPlaces(null, null), null);
  // Snapshot still wins over a corrupt account.
  assert.deepEqual(
    resolveCareerIdentityPlaces({ identitySnapshot: PLACES }, { profile: { identityPlaces: { birthplace: 1 } } }),
    PLACES);
});
