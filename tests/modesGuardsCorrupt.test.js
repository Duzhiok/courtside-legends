/**
 * B328: trivially-safe subset of the B327 recorded-unrepaired findings ①-③
 * (leagueCareerPhase persistence clone edges, playerDevelopment training-map
 * prototype/plan edges, careerContract goal/trust/offers corrupt shapes).
 * Pure corrupt-input guards: null / non-array / NaN / Infinity / string-number
 * / prototype-key shapes fall back to existing defaults, empty, or refusal
 * shapes; valid inputs stay byte-identical. Nothing fabricates players,
 * scores, gold, championships, or results.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { careerForPersistence } from "../js/modes/leagueCareerPhase.js";
import {
  reconcileDevelopmentPlans,
  recommendDevelopmentPlans,
  setDevelopmentPlan,
} from "../js/modes/playerDevelopment.js";
import {
  acceptCareerContract,
  advanceSeasonGoal,
  careerPerformance,
  contractOffers,
  declineCareerContracts,
  evaluateCareerEmployment,
} from "../js/modes/careerContract.js";

function player(bref, overrides = {}) {
  return {
    id: `${bref}-2030`, bref, name: bref, season: 2030, age: 25, pos: "PG",
    overall: 70, scoring: 70, three: 70, mid: 70, paint: 70, pass: 70,
    defense: 70, rebound: 70, steal: 70, block: 70, speed: 70, strength: 70,
    stamina: 70, iq: 70, clutch: 70, ...overrides,
  };
}
function devCareer(players = [player("alpha"), player("mentor", { age: 31, iq: 85 })]) {
  return {
    careerId: "development", kind: "franchise", phase: "regular",
    season: { phase: "regular", userTeamId: "USER", teams: { USER: { players } } },
    management: { draft: null, draftHistory: [], seasonHistory: [], developmentPlans: {} },
    manualOverrides: {}, recommendations: {},
  };
}
const plan = (overrides = {}) => ({
  focus: "shooting", role: "starter", mentorBref: null, load: "normal",
  source: "manual", ...overrides,
});
const summary = (year, w, l) => ({ year, teamId: "CHI", record: { w, l }, championId: "LAL" });
function rootWith(history = [], storyOverrides = {}, leagueOverrides = {}) {
  return {
    leagueCareer: { season: { year: 1996 }, management: { seasonHistory: history }, ...leagueOverrides },
    story: {
      frontOfficeTrust: 50, mediaPressure: 20, timelineDivergence: 5,
      eventLog: [], pendingDecision: null, employment: { status: "active" },
      ...storyOverrides,
    },
  };
}

test("anchor: valid persistence, plans, and renewal flow are unchanged", () => {
  const career = { phase: "regular", season: { phase: "regular" }, management: {} };
  assert.equal(careerForPersistence(career, { phase: "playoffs" }).phase, "playoffs");
  const next = setDevelopmentPlan(devCareer(), "alpha", plan());
  assert.deepEqual(next.management.developmentPlans.alpha, plan());
  assert.deepEqual(next.manualOverrides.training.alpha, plan());
  const history = Array.from({ length: 5 }, (_, i) => summary(1991 + i, 50, 32));
  const renewal = evaluateCareerEmployment(rootWith(history));
  assert.equal(renewal.story.employment.status, "renewal");
  assert.equal(contractOffers(renewal).length, 2);
  const accepted = acceptCareerContract(renewal, "rebuild-extension");
  assert.equal(accepted.story.employment.status, "active");
  assert.equal(accepted.story.employment.tenureStartSeasonCount, 5);
});

test("① careerForPersistence: non-object career reads as null, corrupt season is ignored", () => {
  for (const career of ["abc", [1, 2], 42, true]) {
    assert.equal(careerForPersistence(career, { phase: "regular" }), null);
  }
  const career = { phase: "regular", season: { phase: "regular", year: 2030 }, management: {} };
  for (const season of ["done", 42, ["done"]]) {
    const persisted = careerForPersistence(career, season);
    assert.equal(persisted.phase, "regular", `season ${JSON.stringify(season)}`);
    assert.equal(persisted.season, career.season);
  }
});

test("② training maps: non-object manualOverrides/recommendations/training read as empty", () => {
  const career = devCareer();
  career.manualOverrides = "abc";
  career.recommendations = { training: "xyz" };
  const next = setDevelopmentPlan(career, "alpha", plan());
  assert.deepEqual(Object.keys(next.manualOverrides), ["training"]);
  assert.deepEqual(Object.keys(next.manualOverrides.training), ["alpha"]);
  assert.deepEqual(Object.keys(next.recommendations.training), ["alpha"]);
  const career2 = devCareer();
  career2.manualOverrides = { training: "alpha" };
  career2.management.developmentPlans = "junk";
  const recommended = recommendDevelopmentPlans(career2);
  assert.ok(recommended.management.developmentPlans.alpha, "real roster still gets plans");
  assert.deepEqual(Object.keys(recommended.manualOverrides.training), []);
});

test("② prototype bref: __proto__ plan is stored as an own key, prototype untouched", () => {
  const career = devCareer([player("__proto__"), player("mentor", { age: 31, iq: 85 })]);
  const next = setDevelopmentPlan(career, "__proto__", plan());
  for (const map of [
    next.management.developmentPlans,
    next.manualOverrides.training,
    next.recommendations.training,
  ]) {
    assert.equal(Object.getPrototypeOf(map), Object.prototype);
    assert.ok(Object.hasOwn(map, "__proto__"), "plan survives as an own key");
    assert.deepEqual(map["__proto__"], plan());
  }
  const reconciled = reconcileDevelopmentPlans(next);
  assert.ok(Object.hasOwn(reconciled.management.developmentPlans, "__proto__"));
  assert.deepEqual(reconciled.management.developmentPlans["__proto__"], plan());
  assert.equal(Object.getPrototypeOf(reconciled.manualOverrides.training), Object.prototype);
});

test("② reconcile: invalid stored/recommended plans drop, uncloneable values never throw", () => {
  const career = devCareer();
  career.manualOverrides = { training: { alpha: { junk: true } } };
  career.recommendations = { training: { alpha: plan(), mentor: { junk: () => {} } } };
  career.management.developmentPlans = { alpha: { junk: true }, mentor: { junk: () => {} } };
  const next = reconcileDevelopmentPlans(career);
  assert.deepEqual(next.management.developmentPlans, {});
  assert.deepEqual(next.recommendations.training, {});
  // Invalid manual values are retained by pinned design (their presence
  // suppresses the automatic plan); B328 does not change that.
  assert.deepEqual(next.manualOverrides.training, { alpha: { junk: true } });
});

test("③ advanceSeasonGoal: corrupt history/eventLog/trust fall back, real hit still counts", () => {
  const pending = {
    year: 1995, tier: "rebuild", kind: "win-rate", target: 0.35,
    label: "x", labelEn: "x", status: "active",
  };
  for (const history of ["abc", [null, "junk"], 42]) {
    const root = rootWith(history, {
      seasonGoal: pending, eventLog: "abc", frontOfficeTrust: "50",
    });
    const next = advanceSeasonGoal(root);
    assert.equal(next.story.frontOfficeTrust, 0, `history ${JSON.stringify(history)}`);
    assert.deepEqual(next.story.eventLog, []);
  }
  const hit = advanceSeasonGoal(rootWith([summary(1995, 50, 32)], {
    seasonGoal: pending, eventLog: "abc", frontOfficeTrust: Number.NaN,
  }));
  assert.equal(hit.story.frontOfficeTrust, 6, "corrupt trust base is 0, bonus still applies");
  assert.equal(hit.story.eventLog.length, 1);
  assert.equal(hit.story.eventLog[0].type, "season-goal-result");
});

test("③ firing: corrupt trust cannot bypass the floor; corrupt log/stints/season never throw", () => {
  for (const trust of ["abc", Infinity, Number.NaN]) {
    const root = rootWith([], { frontOfficeTrust: trust, eventLog: "abc" }, { season: null });
    root.coach = { stints: "abc" };
    const next = evaluateCareerEmployment(root);
    assert.equal(next.story.employment.status, "fired", `trust ${String(trust)}`);
    assert.equal(next.story.employment.reason, "trust-collapsed");
    assert.equal(next.coach.stints.length, 1);
    assert.equal(next.story.eventLog.length, 1);
  }
});

test("③ contractExpired: corrupt years/tenure fall back to the initial term", () => {
  const history = [summary(1991, 50, 32), summary(1992, 50, 32), summary(1993, 50, 32)];
  for (const employment of [
    { status: "active", contractYears: Number.NaN },
    { status: "active", contractYears: Infinity },
    { status: "active", contractYears: "1" },
    { status: "active", contractYears: 0 },
    { status: "active", contractYears: -2 },
    { status: "active", contractYears: 5, tenureStartSeasonCount: -10 },
    { status: "active", contractYears: 5, tenureStartSeasonCount: "0" },
  ]) {
    const root = rootWith(history, { employment });
    assert.equal(evaluateCareerEmployment(root), root, JSON.stringify(employment));
  }
});

test("③ reputation: string/NaN reputation falls back to the default, no trial-only menu", () => {
  const history = Array.from({ length: 5 }, (_, i) => summary(1991 + i, 50, 32));
  const eventLog = [
    { type: "season-goal-result", achieved: false },
    { type: "season-goal-result", achieved: true },
    { type: "season-goal-result", achieved: false },
  ];
  for (const reputation of ["10", Number.NaN, Infinity]) {
    const root = rootWith(history, { eventLog });
    root.coach = { reputation };
    const next = evaluateCareerEmployment(root);
    assert.equal(next.story.employment.status, "renewal");
    assert.equal(next.story.employment.offers.length, 2, `reputation ${String(reputation)}`);
  }
});

test("③ accept: corrupt offers/effects/years/performance/log fall back, never throw or concat", () => {
  const root = rootWith([], {
    frontOfficeTrust: "50", mediaPressure: "20", timelineDivergence: Number.NaN,
    eventLog: "abc", pendingDecision: { type: "contract-renewal", year: 1996 },
    employment: {
      status: "renewal",
      offers: [null, {
        id: "x", years: "3", privileges: "junk",
        effects: { trust: "5", pressure: Number.NaN, divergence: Infinity },
      }],
    },
  }, { season: null });
  const next = acceptCareerContract(root, "x");
  assert.equal(next.story.employment.status, "active");
  assert.equal(next.story.employment.contractYears, 5, "corrupt years fall back to initial term");
  assert.equal(next.story.employment.tenureStartSeasonCount, 0);
  assert.equal(next.story.frontOfficeTrust, 0);
  assert.equal(next.story.mediaPressure, 0);
  assert.equal(next.story.timelineDivergence, 0);
  assert.equal(next.story.eventLog.length, 1);
  const noOffers = rootWith([], {
    pendingDecision: { type: "contract-renewal" },
    employment: { status: "renewal", offers: "abc" },
  });
  assert.throws(() => acceptCareerContract(noOffers, "x"), RangeError);
});

test("③ decline: missing performance and corrupt stints/log/season never throw", () => {
  const root = rootWith([], {
    eventLog: 42, pendingDecision: { type: "contract-renewal" },
    employment: { status: "renewal" },
  }, { season: null });
  root.coach = { stints: "abc" };
  const next = declineCareerContracts(root);
  assert.equal(next.story.employment.status, "departed");
  assert.equal(next.coach.stints.length, 1);
  assert.equal(next.coach.stints[0].seasons, 0);
  assert.equal(next.story.eventLog.length, 1);
});

test("③ contractOffers/requireCareerRoot: corrupt shapes refuse or read as empty", () => {
  for (const offers of ["abc", 42, { id: "x" }, [{ id: "x", junk: () => {} }]]) {
    const root = rootWith([], { employment: { status: "renewal", offers } });
    assert.deepEqual(contractOffers(root), [], `offers ${typeof offers}`);
  }
  assert.throws(() => careerPerformance({ story: "abc", leagueCareer: {} }), TypeError);
  assert.throws(() => careerPerformance({ story: {}, leagueCareer: "abc" }), TypeError);
  assert.throws(() => careerPerformance({ story: [], leagueCareer: {} }), TypeError);
});
