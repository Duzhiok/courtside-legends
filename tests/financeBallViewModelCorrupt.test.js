// B445: corrupt-input guards for financeCard + ballAids + viewModel.
// Valid input must stay byte-identical; corrupt input falls back to the
// existing empty/default/hidden shapes and never fabricates money, a
// team/coach fact, or a ball position.
import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "../js/vendor/three.module.js";
import { financeModel } from "../js/ui/timeTravel/financeCard.js";
import { createBallAids } from "../js/engine/broadcast/ballAids.js";
import { hqModel, kpiModel, onThinIce, teamColorsFor, teamCore } from "../js/ui/timeTravel/viewModel.js";
import { createCoachProfile } from "../js/career/coachProfile.js";

const finRoot = (coach = {}, story = {}) => ({
  leagueCareer: { season: { year: 1996 } },
  story: { eventLog: [], employment: { status: "active" }, timelineDivergence: 0, ...story },
  coach: createCoachProfile(coach),
});
const hqRoot = (story = {}, coach = {}) => ({
  story: { employer: "CHI", employment: { contractYears: 5, tenureStartSeasonCount: 1 }, ...story },
  leagueCareer: { season: { userTeamId: "CHI", userTeamName: "Bulls", teams: { CHI: { name: "Chicago Bulls" } } } },
  coach: createCoachProfile(coach),
});
const report = (over = {}) => ({
  seasons: [{ year: 1995, record: { w: 40, l: 42 } }, { year: 1996, record: { w: 50, l: 32 } }],
  currentYear: 1996, championships: 1, finished: false, ...over,
});

test("anchor: valid finance model, ball aids and view-models render as before", () => {
  const fin = financeModel(finRoot({ cash: 123.6, housing: "house", pendingInvestments: [{ assetId: "bonds", amount: 10 }] }), "en");
  assert.equal(fin.cash, 124);
  assert.equal(fin.housingLabel, "Villa");
  assert.equal(fin.netWorth, null);
  assert.equal(fin.investments.find((a) => a.id === "bonds").pending, 10);
  const aids = createBallAids(THREE, new THREE.Scene());
  aids.update({ now: 100, focus: { x: 3, z: -4 }, ball: { x: 3, y: 1, z: -4, visible: true }, shot: null });
  assert.equal(aids.parts.focusRing.visible, true);
  assert.equal(aids.parts.shadow.visible, true);
  const vm = hqModel(hqRoot(), report());
  assert.equal(vm.teamName, "Chicago Bulls");
  assert.equal(vm.yearsPlayed, 1);
  assert.deepEqual(vm.record, { w: 50, l: 32 });
  assert.equal(kpiModel({ story: { frontOfficeTrust: 8 }, coach: createCoachProfile({ cash: 7 }) }).cash, 7);
  assert.equal(onThinIce({ story: { eventLog: [{ type: "season-goal-result", achieved: false }] } }), true);
  assert.deepEqual(
    teamCore({ players: [{ name: "A", season: 1996, team: "CHI" }], overall: () => 90.4, year: 1996, teamId: "CHI" }),
    [{ name: "A", ovr: 90 }],
  );
});

test("financeModel: non-record root/opts and throwing getters give the default card, never throw", () => {
  for (const root of [null, undefined, "x", 42, {}, { get story() { throw new Error("x"); } }]) {
    const fin = financeModel(root, "en", null);
    assert.equal(fin.cash, 0);
    assert.equal(fin.housingLabel, "");
    assert.equal(fin.netWorth, null);
    assert.ok(Array.isArray(fin.houses) && Array.isArray(fin.investments));
  }
  const throwingCash = finRoot();
  Object.defineProperty(throwingCash.coach, "cash", { get() { throw new Error("x"); } });
  assert.equal(financeModel(throwingCash, "zh").cash, 0);
});

test("financeModel: coerced cash/pending/estate never fabricate money or a net-worth line", () => {
  const fin = financeModel(finRoot({
    cash: "99999",
    pendingInvestments: [
      { assetId: "bonds", amount: "500" }, { assetId: "bonds", amount: -5 },
      { assetId: "bonds", amount: Infinity }, null, "x", { assetId: 7, amount: 10 },
      { assetId: "bonds", amount: 10 },
    ],
  }), "zh", { estate: "false" });
  assert.equal(fin.cash, 0, "string cash is not money");
  assert.equal(fin.investments.find((a) => a.id === "bonds").pending, 10, "only the real finite positive stake counts");
  assert.equal(fin.netWorth, null, '"false" estate does not turn the readout on');
  assert.equal(financeModel(finRoot({ cash: Infinity }), "zh").cash, 0);
  assert.doesNotThrow(() => financeModel(finRoot({ pendingInvestments: 42 }), "zh"));
  assert.doesNotThrow(() => financeModel(finRoot({ pendingInvestments: "abc" }), "zh"));
});

test("financeModel: prototype housing ids have no label, in either language", () => {
  for (const housing of ["constructor", "__proto__", "toString", 123, { toString: () => "house" }]) {
    assert.equal(financeModel(finRoot({ housing }), "en").housingLabel, "");
    assert.equal(financeModel(finRoot({ housing }), "zh").housingLabel, "");
  }
});

test("ballAids: a THREE-like missing Mesh/material or a corrupt scene gets null, never throws", () => {
  const partial = { RingGeometry: class {}, CircleGeometry: class {}, Line: class {}, LineBasicMaterial: class {}, BufferGeometry: class {}, Float32BufferAttribute: class {} };
  assert.equal(createBallAids(partial, new THREE.Scene()), null);
  assert.equal(createBallAids(THREE, null), null);
  assert.equal(createBallAids(null, new THREE.Scene()), null);
  assert.equal(createBallAids({ get RingGeometry() { throw new Error("x"); } }, new THREE.Scene()), null);
});

test("ballAids update: corrupt focus/ball/now/shot hide or neutralise, never fabricate a position", () => {
  const aids = createBallAids(THREE, new THREE.Scene());
  assert.doesNotThrow(() => aids.update(null));
  aids.update({ now: "x", focus: { x: "3", z: NaN }, ball: { x: 1, y: "999", z: 2, visible: "false" }, shot: null });
  assert.equal(aids.parts.focusRing.visible, false);
  assert.equal(aids.parts.shadow.visible, false, '"false" visible / string height is not an airborne ball');
  aids.update({ now: NaN, focus: { x: 1, z: 2 }, ball: { x: 1, y: Infinity, z: 2, visible: true }, shot: null });
  assert.equal(aids.parts.focusRing.visible, true);
  assert.ok(Number.isFinite(aids.parts.focusRing.scale.x), "NaN now does not poison the pulse scale");
  assert.equal(aids.parts.shadow.visible, false, "Infinity height is not a ball in the air");
  aids.setShot((u) => ({ x: u, y: 2, z: 0 }), { x: 1, y: 3, z: 0 });
  aids.update({ now: 0, focus: null, ball: null, shot: 999 });
  assert.ok(aids.parts.trail.material.opacity >= 0 && aids.parts.trail.material.opacity <= 1, "shot progress is clamped to 0..1");
  aids.update({ now: 0, focus: null, ball: null, shot: NaN });
  assert.ok(Number.isFinite(aids.parts.trail.material.opacity), "NaN shot does not poison opacity");
});

test("ballAids setShot/dispose: corrupt sample/rim hides the path; dispose never throws", () => {
  const aids = createBallAids(THREE, new THREE.Scene());
  for (const [sample, rim] of [[null, { x: 1, y: 3, z: 0 }], [() => null, { x: 1, y: 3, z: 0 }],
    [() => ({ x: "1", y: NaN, z: 0 }), { x: 1, y: 3, z: 0 }], [(u) => ({ x: u, y: 2, z: 0 }), null],
    [() => { throw new Error("x"); }, { x: 1, y: 3, z: 0 }]]) {
    aids.setShot((u) => ({ x: u, y: 2, z: 0 }), { x: 1, y: 3, z: 0 });
    assert.equal(aids.parts.trail.visible, true);
    assert.doesNotThrow(() => aids.setShot(sample, rim));
    assert.equal(aids.parts.trail.visible, false, "a corrupt path is hidden, not half-drawn");
    assert.equal(aids.parts.rimRing.visible, false);
  }
  aids.parts.trail.geometry.dispose = () => { throw new Error("x"); };
  assert.doesNotThrow(() => aids.dispose());
});

test("viewModel teamColorsFor/teamCore: corrupt year/players/overall/count fabricate nothing", () => {
  assert.deepEqual(teamColorsFor({ toString() { throw new Error("x"); } }, "CHI"), teamColorsFor(1996, "CHI"),
    "corrupt year falls back to the team id's own colours, never throws");
  assert.deepEqual(teamCore(null), []);
  assert.deepEqual(teamCore({ players: "abc", overall: () => 90, year: 1996, teamId: "CHI" }), []);
  const core = teamCore({
    players: [null, "x", { name: 123, season: 1996, team: "CHI" }, { name: "StrSeason", season: "1996", team: "CHI" },
      { name: "Real", season: 1996, team: "CHI" }, { name: "Nan", season: 1996, team: "CHI" }],
    overall: (p) => (p.name === "Nan" ? NaN : "99"), year: 1996, teamId: "CHI", count: "2",
  });
  assert.deepEqual(core, [], "string overall is not a rating; corrupt rows are dropped");
  const real = teamCore({
    players: [{ name: "A", season: 1996, team: "CHI" }, { name: "B", season: 1996, team: "CHI" }],
    overall: () => 88, year: 1996, teamId: "CHI", count: -1,
  });
  assert.equal(real.length, 2, "corrupt count falls back to the default top-3, not slice-from-end");
  assert.deepEqual(teamCore({ players: [{ name: "A", season: 1996, team: "CHI" }], overall: null, year: 1996, teamId: "CHI" }), []);
});

test("hqModel: corrupt root/report/employment/coach give defaults, prototype team has no name", () => {
  const vm = hqModel(null, null);
  assert.equal(vm.teamId, "");
  assert.equal(vm.teamName, "");
  assert.equal(vm.yearsPlayed, 0);
  assert.equal(vm.record, null);
  assert.equal(vm.titles, 0);
  assert.equal(vm.finished, false);
  const proto = hqModel(hqRoot({ employer: "constructor" }), report());
  assert.equal(proto.teamName, "Bulls", "teams[\"constructor\"] is not a team named Object");
  const corrupt = hqModel(
    hqRoot({ employment: { contractYears: "5", tenureStartSeasonCount: -1 } },
      { level: "9", age: "33", perkPoints: "7", reputation: "88", mood: Infinity }),
    report({ seasons: [{ year: 1995, record: { w: "40", l: NaN } }], currentYear: "1996", championships: "9", finished: "false" }),
  );
  assert.equal(corrupt.contractYears, 5, "string contract years fall back to the initial contract");
  assert.equal(corrupt.currentContractSeasons.length, 1, "negative tenure does not slice from the end");
  assert.deepEqual(corrupt.record, { w: 0, l: 0 });
  assert.equal(corrupt.titles, 0);
  assert.equal(corrupt.finished, false);
  assert.deepEqual(
    [corrupt.coach.level, corrupt.coach.perkPoints, corrupt.coach.reputation, corrupt.coach.mood],
    [1, 0, 0, 0],
  );
  assert.ok(Number.isFinite(corrupt.coach.age) && typeof corrupt.coach.age === "number");
  assert.doesNotThrow(() => hqModel({ get story() { throw new Error("x"); } }, report()));
});

test("kpiModel/onThinIce: corrupt story values read as 0 / no warning, never throw", () => {
  assert.deepEqual(kpiModel(null), { trust: 0, pressure: 0, divergence: 0, knowledge: 0, cash: 0 });
  const kpi = kpiModel({ story: { frontOfficeTrust: "999", mediaPressure: NaN, timelineDivergence: Infinity, futureKnowledge: {} }, coach: createCoachProfile({ cash: "5" }) });
  assert.deepEqual(kpi, { trust: 0, pressure: 0, divergence: 0, knowledge: 0, cash: 0 });
  assert.equal(onThinIce({ story: { eventLog: 42 } }), false);
  assert.equal(onThinIce({ story: { eventLog: "season-goal-result" } }), false);
  assert.equal(onThinIce({ story: { eventLog: [{ type: "season-goal-result", achieved: false }, null] } }), true);
  assert.equal(onThinIce({ story: { eventLog: [{ type: "season-goal-result", achieved: "false" }] } }), false);
  assert.doesNotThrow(() => onThinIce({ get story() { throw new Error("x"); } }));
});
