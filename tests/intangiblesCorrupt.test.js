import test from "node:test";
import assert from "node:assert/strict";
import {
  applyLineupPositionEffects,
  attachIntangibles,
  ballRolePlayFactor,
  ballSharingFit,
  hiddenPlayFactor,
  inGameInjuryChance,
  isHiddenGem,
  isPlayerAvailable,
  marketMeta,
  playerPrice,
  rollAdvancementInjuries,
  scoutLabel,
  systemFitNote,
  systemFitScore,
  topIntangibles,
  valueLabel,
} from "../js/data/intangibles.js";

// B374: B370 residual item 6 — systemFitScore/schemeHintBonus internal
// corrupt-input coercion (corrupt name/pos/raw/paint, coach style/note
// template coercion incl. throwing toString, string/Infinity/NaN/boolean
// numeric coercion fabricating fit score / scheme bonus), plus the same
// pattern in its two direct consumers in this file (systemFitNote /
// hiddenPlayFactor). Guards only: valid input is byte-identical, corrupt
// input falls back to the existing default/empty shape and never
// fabricates coach fit/score/bonus.

const base = () => ({
  name: "A",
  nameEn: "A",
  pos: "SF",
  archetype: "connector",
  intangibles: { systemAdapt: 50, winningImpact: 50, ceiling: 55 },
  raw: { ppg: 10 },
  paint: 50,
  three: 70,
  scoring: 50,
  iq: 50,
});
const embiid = () => ({ ...base(), nameEn: "Joel Embiid", pos: "C" });
const throwing = { toString: () => { throw new Error("boom"); } };

test("anchor: valid fit/note/factor behaviour is unchanged", () => {
  assert.equal(systemFitScore(base()), 50);
  assert.equal(systemFitScore(null), 50);
  assert.equal(systemFitScore(base(), { preferred: ["connector"] }, { needs: ["connector"] }), 84);
  assert.equal(systemFitScore({ ...base(), archetype: "shooter" }, null, { id: "smallball" }), 58);
  assert.equal(systemFitScore({ ...base(), archetype: "iso_scorer" }, { buffs: { offense: 20 } }), 57);
  assert.equal(systemFitScore({ ...base(), archetype: "iso_scorer" }, { buffs: { offense: 2 } }), 44);
  assert.equal(systemFitScore({ ...base(), valueArchetype: "bargain" }), 68);
  assert.equal(systemFitScore({ ...base(), valueArchetype: "overpaid" }), 38);
  assert.equal(systemFitScore(embiid(), null, { id: "grind" }), 72);
  assert.equal(systemFitScore(embiid(), null, { id: "smallball" }), 36);
  assert.equal(systemFitScore(embiid(), { style: "魔球体系" }, { id: "grind" }), 70);
  assert.equal(systemFitScore({ ...base(), pos: "C", three: 10 }, null, { id: "smallball" }), 44);
  assert.equal(systemFitScore({ ...base(), intangibles: { systemAdapt: 0 } }), 36);
  assert.equal(systemFitNote({ ...base(), valueArchetype: "overpaid" }), "A：体系不合，纸面强但效率受阻");
  assert.equal(systemFitNote(null), "");
  assert.equal(hiddenPlayFactor(base()), 1.02948);
});

test("systemFitScore: corrupt systemAdapt falls back to the 50 default, never fabricates", () => {
  for (const v of ["100", Infinity, -Infinity, true, NaN, [], { valueOf: () => 100 }]) {
    assert.equal(systemFitScore({ ...base(), intangibles: { systemAdapt: v } }), 50, String(v));
  }
  for (const p of ["x", 42, true, [], { intangibles: "x" }, { intangibles: ["x"] }]) {
    assert.equal(systemFitScore(p), 50, String(p));
  }
});

test("systemFitScore: corrupt archetype/preferred/needs never hit or throw", () => {
  assert.equal(systemFitScore({ ...base(), archetype: 42 }), 50);
  assert.equal(systemFitScore({ ...base(), archetype: ["shooter"] }, null, { id: "smallball" }), 50);
  assert.equal(systemFitScore({ ...base(), archetype: "iso" }, { preferred: "iso_scorer" }), 50);
  assert.equal(systemFitScore(base(), { preferred: 42 }), 50);
  assert.equal(systemFitScore({ ...base(), archetype: "iso" }, null, { needs: "iso_scorer" }), 50);
  assert.equal(systemFitScore(base(), null, { needs: 42 }), 50);
  assert.equal(systemFitScore({ ...base(), archetype: "" }, { preferred: [""] }, { needs: [""] }), 50);
  assert.equal(systemFitScore(base(), "coach", "tactic"), 50);
});

test("systemFitScore: corrupt coach buffs fall back to neutral 5", () => {
  const iso = { ...base(), archetype: "iso_scorer" };
  for (const v of ["20", "2", Infinity, true, NaN, []]) {
    assert.equal(systemFitScore(iso, { buffs: { offense: v } }), 50, String(v));
  }
  const pest = { ...base(), archetype: "pest" };
  for (const v of ["20", "2", Infinity, true]) {
    assert.equal(systemFitScore(pest, { buffs: { defense: v } }), 50, String(v));
  }
  assert.equal(systemFitScore(iso, { buffs: "x" }), 50);
});

test("schemeHintBonus: corrupt name/style/note never fabricate or throw", () => {
  assert.equal(systemFitScore({ ...base(), name: { toString: () => "Embiid" } }, null, { id: "grind" }), 50);
  assert.equal(systemFitScore({ ...base(), nameEn: { toString: () => "De'Aaron Fox" } }, null, { id: "pace_space" }), 50);
  assert.equal(systemFitScore({ ...base(), name: throwing }), 50);
  assert.equal(systemFitScore({ ...base(), nameEn: throwing }), 50);
  assert.equal(systemFitScore(embiid(), { style: { toString: () => "魔球" } }, { id: "grind" }), 72);
  assert.equal(systemFitScore(embiid(), { style: throwing }, { id: "grind" }), 72);
  assert.equal(systemFitScore(base(), { note: throwing }), 50);
  assert.equal(systemFitScore(embiid(), null, { id: ["grind"] }), 50);
});

test("schemeHintBonus: corrupt pos/raw/paint/three fall back to existing defaults", () => {
  const post = { ...base(), pos: "C", raw: { ppg: 30 }, paint: 90 };
  assert.equal(systemFitScore(post, null, { id: "grind" }), 72);
  assert.equal(systemFitScore({ ...post, raw: { ppg: "30" }, paint: "90" }, null, { id: "grind" }), 50);
  assert.equal(systemFitScore({ ...post, raw: { ppg: Infinity }, paint: Infinity }, null, { id: "grind" }), 50);
  assert.equal(systemFitScore({ ...post, raw: "x", paint: true }, null, { id: "grind" }), 50);
  assert.equal(systemFitScore({ ...post, pos: ["C"] }, null, { id: "grind" }), 50);
  // Missing three defaults to 0 (smallball big penalty); corrupt three is the same default.
  const big = { ...base(), pos: "C" };
  for (const v of ["90", Infinity, NaN, true, []]) {
    assert.equal(systemFitScore({ ...big, three: v }, null, { id: "smallball" }), 44, String(v));
  }
  // Corrupt playPos falls back to the natural pos instead of masking it.
  assert.equal(systemFitScore({ ...big, playPos: 42, three: 10 }, null, { id: "smallball" }), 44);
});

test("systemFitNote/hiddenPlayFactor: same-pattern corrupt fields never fabricate or throw", () => {
  assert.equal(systemFitNote({ ...base(), name: 42, valueArchetype: "overpaid" }), "：体系不合，纸面强但效率受阻");
  assert.equal(systemFitNote({ ...base(), name: throwing, valueArchetype: "overpaid" }), "：体系不合，纸面强但效率受阻");
  assert.equal(systemFitNote("x"), "");
  for (const v of ["99", Infinity, NaN, true, []]) {
    assert.equal(
      hiddenPlayFactor({ ...base(), intangibles: { winningImpact: v, ceiling: 55, systemAdapt: 50 } }),
      1.02948,
      String(v),
    );
    assert.equal(
      hiddenPlayFactor({ ...base(), intangibles: { winningImpact: 50, ceiling: v, systemAdapt: 50 } }),
      1.02948,
      String(v),
    );
  }
  assert.equal(hiddenPlayFactor(null), 1);
  assert.equal(hiddenPlayFactor(base(), null), 1.02948);
  const overpaid = { ...base(), valueArchetype: "overpaid", scoring: "90", paint: "90", iq: "90" };
  const ctx = { coach: { preferred: ["connector"] }, tactic: { id: "grind" } };
  assert.equal(hiddenPlayFactor(overpaid, ctx), hiddenPlayFactor({ ...overpaid, scoring: 50, paint: 50, iq: 50 }, ctx));
});

// B375: B374 residual — the remaining intangibles.js exports
// (attachIntangibles/ballSharingFit/ballRolePlayFactor/topIntangibles/
// playerPrice/marketMeta and same-pattern siblings) corrupt-input
// coercion. Guards only: valid input (incl. prices) is byte-identical,
// corrupt input falls back to existing defaults and never fabricates
// fit/score/bonus/player/coins/results/prices.

const card = (o = {}) => ({
  id: "a", name: "A", nameEn: "A", bref: "aaaaa01", season: 2020, pos: "PG",
  archetype: "connector", scoring: 50, defense: 50, pass: 50, rebound: 50,
  three: 50, mid: 50, iq: 50, stamina: 50, strength: 50, steal: 50,
  clutch: 50, speed: 50, personality: { team: 50, calm: 50, ego: 50 },
  raw: { gp: 70, mpg: 20, ppg: 10, apg: 3, tpg: 2, spg: 1, bpg: 1 },
  skills: [], tags: [], ...o,
});
const core = (id, name, extra = {}) => card({ id, name, intangibles: { ballNeed: 90, offBall: 30 }, ...extra });

test("B375 anchor: valid attach/sharing/role/top/price/meta behaviour is unchanged", () => {
  const p = attachIntangibles(card());
  assert.deepEqual(p.intangibles, {
    gravity: 49, shotCreation: 70, toughness: 53, leadership: 63, motor: 77,
    composure: 83, killerInstinct: 64, switchability: 41, chemistryMagnet: 90,
    clutchVision: 66, injuryRisk: 45, winningImpact: 99, ceiling: 75,
    ballNeed: 43, offBall: 67, systemAdapt: 68,
  });
  assert.deepEqual(p.market, { leagueAvg: 8700000, salaryEst: 4938120, salaryMult: 0.57, season: 2020 });
  assert.equal(p.valueArchetype, "fair_plus");
  assert.deepEqual(p.tags, []);
  assert.equal(playerPrice(p), 123);
  assert.equal(marketMeta(p), "估年薪 4.9M（当季均薪 8.7M · 0.57×）");
  assert.deepEqual(ballSharingFit([core("a", "A"), core("b", "B")]), {
    fitDelta: -13.5, chemDelta: -5, note: "持球冲突：A / B",
    highNeedCount: 2, spacerCount: 0, handlerCount: 2,
  });
  assert.equal(ballRolePlayFactor(core("a", "A"), [core("a", "A"), core("b", "B")]), 0.88);
  assert.deepEqual(topIntangibles({ intangibles: { gravity: 60, motor: 70, injuryRisk: 80 } }).map((t) => t.key),
    ["injuryRisk", "motor", "gravity"]);
  assert.equal(inGameInjuryChance(90, { fatigue: 50 }), 0.0072);
  assert.equal(inGameInjuryChance(50), 0);
  assert.equal(isPlayerAvailable({}), true);
  assert.equal(isPlayerAvailable({ injuredGames: 2 }), false);
  assert.equal(scoutLabel(card({
    intangibles: { winningImpact: 80, systemAdapt: 70, ceiling: 70 },
    market: { salaryMult: 1 }, raw: { mpg: 20, ppg: 12 },
    scoring: 80, defense: 70, hiddenTier: "bench",
  })), "板凳匪徒");
});

test("attachIntangibles: non-record/prototype bref/corrupt identity never fabricates or throws", () => {
  assert.equal(attachIntangibles(null), null);
  assert.equal(attachIntangibles("x"), "x");
  for (const bref of ["constructor", "__proto__", "toString", "hasOwnProperty"]) {
    const p = attachIntangibles(card({ bref }));
    assert.ok(Object.values(p.intangibles).every(Number.isFinite), bref);
  }
  // toString-coerced name/bref must not impersonate a named fingerprint.
  const plain = attachIntangibles(card({ bref: "", nameEn: "A" }));
  const fake = attachIntangibles(card({ bref: "", nameEn: { toString: () => "Westbrook" } }));
  assert.equal(fake.intangibles.ballNeed, plain.intangibles.ballNeed);
  assert.equal(attachIntangibles(card({ name: throwing })).intangibles.gravity,
    attachIntangibles(card({ name: "" })).intangibles.gravity);
  assert.doesNotThrow(() => attachIntangibles(Object.freeze(card())));
});

test("attachIntangibles: corrupt numeric/raw/personality/archetype/skills/tags fall back to defaults", () => {
  const plain = attachIntangibles(card());
  for (const o of [
    { stamina: "100" }, { stamina: Infinity }, { iq: "99" }, { scoring: true },
    { raw: { gp: "10", mpg: "40", ppg: "30", apg: "12", tpg: "0" } },
    { raw: "x" }, { personality: "x" }, { personality: { team: "99", calm: "99", ego: "99" } },
    { age: "19" }, { age: Infinity },
  ]) {
    const p = attachIntangibles(card(o));
    assert.ok(Object.values(p.intangibles).every(Number.isFinite), JSON.stringify(o));
  }
  assert.equal(attachIntangibles(card({ stamina: "100" })).intangibles.injuryRisk, plain.intangibles.injuryRisk);
  assert.equal(attachIntangibles(card({ archetype: 42 })).intangibles.gravity, plain.intangibles.gravity);
  assert.equal(attachIntangibles(card({ archetype: ["shooter"] })).intangibles.offBall, plain.intangibles.offBall);
  assert.equal(attachIntangibles(card({ skills: "positionless" })).intangibles.switchability,
    plain.intangibles.switchability);
  assert.deepEqual(attachIntangibles(card({ tags: 42 })).tags, []);
  assert.deepEqual(attachIntangibles(card({ tags: "玻璃人" })).tags, []);
});

test("ballSharingFit/ballRolePlayFactor: corrupt entries/need/off/opts never fabricate clash or factor", () => {
  const empty = { fitDelta: 0, chemDelta: 0, note: "" };
  assert.deepEqual(ballSharingFit(null), empty);
  assert.deepEqual(ballSharingFit("ab"), empty);
  assert.deepEqual(ballSharingFit([null, 42, "x"]), empty);
  assert.deepEqual(ballSharingFit([core("a", "A")], null).handlerCount, 1);
  for (const v of ["90", Infinity, NaN, true, []]) {
    const fit = ballSharingFit([
      core("a", "A", { intangibles: { ballNeed: v, offBall: 30 } }),
      core("b", "B", { intangibles: { ballNeed: v, offBall: 30 } }),
    ]);
    assert.equal(fit.handlerCount, 0, String(v));
    assert.equal(fit.note, "");
    assert.equal(ballRolePlayFactor(
      core("a", "A", { intangibles: { ballNeed: v, offBall: 30 } }),
      [core("a", "A", { intangibles: { ballNeed: v, offBall: 30 } }),
       core("b", "B", { intangibles: { ballNeed: v, offBall: 30 } })],
    ), 1, String(v));
  }
  assert.equal(ballRolePlayFactor(null, [core("a", "A")]), 1);
  assert.equal(ballRolePlayFactor(core("a", "A"), "ab"), 1);
  assert.equal(ballRolePlayFactor(core("a", "A"), [null, core("a", "A")], null), 1.03);
  // Corrupt name in a real clash note reads as empty, never coerced/throwing.
  assert.equal(ballSharingFit([core("a", throwing), core("b", "B")]).note, "持球冲突： / B");
});

test("topIntangibles/applyLineupPositionEffects: corrupt shapes never fabricate or throw", () => {
  assert.deepEqual(topIntangibles(null), []);
  assert.deepEqual(topIntangibles({ intangibles: "x" }), []);
  assert.deepEqual(topIntangibles({ intangibles: { gravity: "90", motor: 70, injuryRisk: "90" } })
    .map((t) => t.key), ["motor"]);
  assert.deepEqual(topIntangibles({ intangibles: { constructor: 90 } }),
    [{ key: "constructor", value: 90, name: "constructor", desc: "" }]);
  assert.equal(topIntangibles({ intangibles: { gravity: 60, motor: 70 } }, "1").length, 2);
  assert.deepEqual(applyLineupPositionEffects(null), []);
  assert.deepEqual(applyLineupPositionEffects(42), []);
  const p = card({ playPos: "SG", intangibles: { offBall: 50 }, _baseIntangibles: { offBall: "50", gravity: "90" } });
  assert.doesNotThrow(() => applyLineupPositionEffects([p, null, "x"]));
  assert.ok(Object.values(p.intangibles).every(Number.isFinite));
  const q = card({ playPos: 42, archetype: 42, skills: "positionless", pass: "99", intangibles: { offBall: 50 } });
  assert.doesNotThrow(() => applyLineupPositionEffects([q]));
});

test("playerPrice/marketMeta: corrupt market/stats/season never fabricate a price", () => {
  const plain = playerPrice(card({ market: { salaryMult: 1 } }));
  assert.equal(playerPrice(null), playerPrice({}));
  // B376: a present-but-corrupt salaryMult is unpriceable (NaN refusal
  // shape), never a fabricated default price -- B375's default-to-1 let
  // familyDuel buy/auto-fill corrupt-priced players and broke
  // contractBoard's fallback to the card salary. NaN itself is falsy and
  // keeps the historical `|| 1` default.
  for (const v of ["4", "x", Infinity, true, []]) {
    assert.ok(Number.isNaN(playerPrice(card({ market: { salaryMult: v } }))), String(v));
  }
  assert.equal(playerPrice(card({ market: { salaryMult: NaN } })), plain);
  assert.equal(playerPrice(card({ market: "x" })), playerPrice(card()));
  assert.equal(playerPrice(card({ scoring: "90", defense: "90", market: { salaryMult: 1 } })), plain);
  // Corrupt season reads as the existing 2000 default, not an era discount.
  const eraDefault = playerPrice(card({ season: 2000, market: { salaryMult: 1 } }));
  assert.equal(playerPrice(card({ season: "1970", market: { salaryMult: 1 } })), eraDefault);
  assert.equal(playerPrice(card({ season: Infinity, market: { salaryMult: 1 } })), eraDefault);
  assert.equal(marketMeta(card({ market: { salaryEst: "9000000", leagueAvg: Infinity, salaryMult: { toString: () => "9" } } })),
    "估年薪 0K（当季均薪 0K · 1×）");
  assert.equal(marketMeta(null), marketMeta({}));
  // B376/B93: a string salaryMult is shown verbatim; views escape it.
  assert.match(marketMeta(card({ market: { salaryEst: 5e6, leagueAvg: 5e6, salaryMult: "<x-9>" } })), /<x-9>×/);
});

test("injury/availability/labels: corrupt risk/counts/stats never fabricate", () => {
  for (const v of ["90", Infinity, NaN, true, []]) {
    assert.equal(inGameInjuryChance(v), 0, String(v));
  }
  assert.equal(inGameInjuryChance(90, { fatigue: "100" }), inGameInjuryChance(90));
  assert.equal(inGameInjuryChance(90, { ironBody: "false" }), inGameInjuryChance(90));
  assert.equal(inGameInjuryChance(90, null), inGameInjuryChance(90));
  assert.deepEqual(rollAdvancementInjuries(null), []);
  assert.deepEqual(rollAdvancementInjuries("ab"), []);
  const hurt = card({ injuredGames: "2" });
  assert.deepEqual(rollAdvancementInjuries([null, hurt], null), []);
  assert.equal(hurt.injuredGames, "2");
  assert.equal(isPlayerAvailable(null), false);
  assert.equal(isPlayerAvailable({ injuredGames: "2" }), true);
  assert.equal(isPlayerAvailable({ injuredGames: Infinity }), true);
  assert.equal(valueLabel(null), null);
  assert.equal(scoutLabel(card({
    intangibles: { winningImpact: "90", systemAdapt: "90", ceiling: "90" },
    market: { salaryMult: "0.5" }, raw: { mpg: "10", ppg: "20" },
    scoring: "80", defense: "80",
  })), null);
  assert.equal(isHiddenGem(null), false);
});
