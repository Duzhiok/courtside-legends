/** B459 slice 6: which salary limits a season plays by (engine/salaryRules.js) and who gets the era policy. */
import test from "node:test";
import assert from "node:assert/strict";
import { APRON_RATIO, CPU_SLACK_RATIO, ERA_CAP_BANDS, LEGACY_SALARY_LIMITS, SALARY_POLICY_ERA, salaryLimits } from "../js/engine/salaryRules.js";
import { CPU_APRON_SLACK, CPU_PAYROLL_LINE, SEASON_APRON, SEASON_SALARY_CAP } from "../js/engine/seasonMarket.js";
import { createLeagueCareer } from "../js/modes/leagueCareer.js";
import { league } from "./helpers/freeAgencyFixture.js";

const era = (year) => ({ year, salaryPolicy: SALARY_POLICY_ERA });
/** A bare season, as a builder hands it over: the fixture league is already a stamped franchise career, so its stamp is taken off. */
const bareSeason = (over = {}) => {
  const season = { ...league().season, ...over };
  delete season.salaryPolicy;
  return season;
};

test("the shipped constants are the legacy limits, read from one place", () => {
  assert.deepEqual([SEASON_SALARY_CAP, SEASON_APRON, CPU_PAYROLL_LINE, CPU_APRON_SLACK], [2000, 2300, 2350, 50]);
  assert.equal(APRON_RATIO * 2000, 2300);
  assert.equal(CPU_SLACK_RATIO * 2000, 50, "so a cap of 2000 would give back exactly the shipped line");
});

test("a season without the era policy always gets the shipped limits, whatever its year", () => {
  for (const st of [undefined, null, {}, { year: 1996 }, { year: 2023 }, { year: 2023, salaryPolicy: "other" }, { year: 1996, mode: "historical", myTeam: true }]) {
    assert.equal(salaryLimits(st), LEGACY_SALARY_LIMITS);
  }
  assert.equal(salaryLimits({ salaryPolicy: SALARY_POLICY_ERA }), LEGACY_SALARY_LIMITS, "no usable year: fail safe to the shipped limits");
  assert.equal(salaryLimits({ salaryPolicy: SALARY_POLICY_ERA, year: "soon" }), LEGACY_SALARY_LIMITS);
});

test("the era policy reads its cap off the season year, at the band edges", () => {
  const caps = Object.fromEntries([1951, 1980, 1994, 1995, 1996, 2017, 2018, 2023, 2040].map((year) => [year, salaryLimits(era(year)).cap]));
  assert.deepEqual(caps, { 1951: 2160, 1980: 2160, 1994: 2160, 1995: 2320, 1996: 2320, 2017: 2320, 2018: 2800, 2023: 2800, 2040: 2800 });
  assert.deepEqual(ERA_CAP_BANDS.map((band) => band.cap), [2160, 2320, 2800], "the three calibrated bands (target 1.05)");
});

test("the hard cap and the CPU line keep the shipped proportions at every era cap", () => {
  for (const year of [1980, 1996, 2023]) {
    const limits = salaryLimits(era(year));
    assert.equal(limits.apron, Math.round(limits.cap * 1.15));
    assert.equal(limits.cpuLine - limits.apron, Math.round(limits.cap * 0.025));
    assert.ok(limits.cap < limits.apron && limits.apron < limits.cpuLine, "soft < hard < CPU line");
  }
});

test("only a franchise career is put on the era policy; a time-travel career and an unstamped season keep the shipped limits", () => {
  const franchise = createLeagueCareer({ kind: "franchise", careerId: "f", season: bareSeason() });
  assert.equal(franchise.season.salaryPolicy, SALARY_POLICY_ERA);
  assert.equal(salaryLimits(franchise.season).cap, 2800, "league() plays in 2031");
  const timeTravel = createLeagueCareer({ kind: "timeTravel", careerId: "t", season: bareSeason() });
  assert.equal(timeTravel.season.salaryPolicy, undefined);
  assert.equal(salaryLimits(timeTravel.season), LEGACY_SALARY_LIMITS);
});

test("the policy survives a save round trip, so a career keeps the rules it started with", () => {
  const franchise = createLeagueCareer({ kind: "franchise", careerId: "f", season: bareSeason({ year: 1996 }) });
  const again = JSON.parse(JSON.stringify(franchise));
  assert.equal(salaryLimits(again.season).cap, 2320);
  const old = JSON.parse(JSON.stringify({ ...franchise, season: { ...franchise.season, salaryPolicy: undefined } }));
  assert.equal(salaryLimits(old.season), LEGACY_SALARY_LIMITS, "a save made before the policy existed is never moved onto it");
});
