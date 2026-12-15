import test from "node:test";
import assert from "node:assert/strict";
import {
  rookieClassForYear,
  createDraftState,
  selectDraftProspect,
  advanceDraftRoundIfNeeded,
  PROSPECT_GENERATOR,
  LEGACY_GENERATOR,
} from "../js/engine/leagueDraft.js";
import { generatedProspect, calibratedPotentialRoom, ATTRIBUTES } from "../js/engine/prospectGenerator.js";
import { advancePlayerOneYear } from "../js/engine/develop.js";
import { seededRandom } from "../js/engine/draftRandom.js";
import { completeProspectCard, ceilingsFromPotential } from "../js/data/prospectCard.js";
import { overall } from "../js/data/players.js";
import { attributeCeiling } from "../js/career/playerGrowth.js";

/**
 * B236-B: potential into Career. The potential draw is calibrated to real rookies' peak-minus-debut
 * (scripts/measure/prospect-potential-b.mjs: mean 6.7, sd 6.6, 25% never beat their debut, +5.6 realised in four years;
 * the old rule gave everyone +8..23), a generated card carries it as per-attribute ceilings from generation, and the
 * CPU league's yearly development (declineWithoutHistory via advancePlayerOneYear) never grows him past them.
 * Old saves and already-drawn classes carry no ceilings and must behave exactly as before.
 */

const ovrOf = (player) => overall(completeProspectCard(structuredClone(player)));
const mean = (xs) => xs.reduce((s, x) => s + x, 0) / xs.length;
const sd = (xs) => { const m = mean(xs); return Math.sqrt(mean(xs.map((x) => (x - m) ** 2))); };
const pct = (xs, p) => { const s = [...xs].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))]; };

function season(year = 2026) {
  const ids = ["w", "x", "y", "b"];
  const wins = { w: 10, x: 30, y: 40, b: 60 };
  const mk = (id) => ({ id, name: id, pos: "PG", scoring: 70, defense: 70, pass: 70, rebound: 70, steal: 70, block: 70, speed: 70, strength: 70 });
  return {
    year,
    userTeamId: "y",
    teams: Object.fromEntries(ids.map((id) => [id, { players: Array.from({ length: 12 }, (_, i) => mk(`${id}${i}`)) }])),
    standings: Object.fromEntries(ids.map((id) => [id, { w: wins[id], l: 82 - wins[id], pf: 8000, pa: 8000 }])),
  };
}

test("calibrated room: the draw matches the real peak-minus-debut shape, with headroom", () => {
  // The quantile draw itself, at a fixed current OVR: mean/sd/quantiles of the measured distribution, scaled by headroom.
  const roomsAt = (current) => Array.from({ length: 20000 }, (_, i) => calibratedPotentialRoom((i + 0.5) / 20000, current));
  const at54 = roomsAt(54); // near the real debut mean: headroom ~1
  assert.ok(mean(at54) > 5.8 && mean(at54) < 7.6, `mean room at OVR 54: ${mean(at54)} (real 6.7)`);
  assert.ok(sd(at54) > 5.5 && sd(at54) < 7.8, `sd ${sd(at54)} (real 6.6)`);
  assert.equal(pct(at54, 25), 0, "a quarter of real rookies never beat their debut");
  assert.ok(pct(at54, 50) >= 4 && pct(at54, 50) <= 6, `p50 ${pct(at54, 50)} (real 5)`);
  assert.ok(pct(at54, 90) >= 13 && pct(at54, 90) <= 19, `p90 ${pct(at54, 90)} (real 16)`);
  // Headroom: a man who arrives good has less room left (real: debut 65-69 mean room 4.2 vs 50-54 mean 8.1).
  assert.ok(mean(roomsAt(67)) < mean(roomsAt(52)) - 1.5, `headroom ${mean(roomsAt(52))} -> ${mean(roomsAt(67))}`);
  assert.ok(roomsAt(62).every((r) => r >= 0), "room is never negative: potential never sits below current");
});

test("production draw: a modern generated class carries the calibrated room, not +8..23", () => {
  const cohort = [];
  for (let n = 0; n < 40; n++) cohort.push(...rookieClassForYear(2026, { seed: `pot-${n}`, minimumSize: 30, players: [], generator: PROSPECT_GENERATOR }));
  const rooms = cohort.map((p) => p.potential - ovrOf(p.player));
  // Modern class current OVR ~62, so the OLS headroom puts the mean room near 5.8 (measured 5.8; the old rule: 15.5, never below 8).
  assert.ok(mean(rooms) > 4.8 && mean(rooms) < 6.8, `mean room ${mean(rooms)}`);
  assert.ok(rooms.filter((r) => r === 0).length / rooms.length > 0.15, "a real share is already what he will be");
  assert.ok(Math.min(...rooms) >= 0 && cohort.every((p) => p.potential <= 99));
});

test("ceilings are stamped at generation and ride the draft clone onto the Career card", () => {
  const s = season();
  const draft = createDraftState({ season: s, seed: "ceilings-draft", players: [], rounds: 2 });
  const prospect = draft.prospects[0];
  assert.equal(prospect.source, "generated");
  assert.deepEqual(Object.keys(prospect.player.ceilings).sort(), [...ATTRIBUTES].sort());
  for (const a of ATTRIBUTES) assert.ok(prospect.player.ceilings[a] >= prospect.player[a], `${a} ceiling below current`);
  const card = completeProspectCard(structuredClone(prospect.player));
  assert.ok(Math.abs(overall({ ...card, ...card.ceilings }) - prospect.potential) <= 3,
    `ceilings OVR ${overall({ ...card, ...card.ceilings })} vs potential ${prospect.potential}`);

  const next = selectDraftProspect(draft, s, prospect.prospectId);
  const rookie = s.teams[next.selections[0].teamId].players.find((p) => p.bref === prospect.bref);
  assert.ok(rookie, "the drafted rookie is on a roster");
  assert.deepEqual(rookie.ceilings, prospect.player.ceilings, "the Career card carries the ceilings");
  // ...and the in-season growth ceiling reads them (playerGrowth.attributeCeiling, no real ladder for a generated man).
  for (const a of ATTRIBUTES) {
    assert.equal(attributeCeiling(rookie, a, rookie[a], []), Math.min(99, Math.max(rookie[a], rookie.ceilings[a])), a);
  }
});

test("yearly development never grows a generated card past his ceilings; decline still bites", () => {
  const base = {
    id: "ceil-1", bref: "ceil-1", name: "Ceiling", pos: "SF", season: 2026, age: 20, heightCm: 201, weightKg: 100,
    scoring: 60, three: 60, mid: 60, paint: 60, defense: 60, rebound: 60, pass: 60,
    speed: 60, strength: 60, stamina: 60, iq: 60, clutch: 60, steal: 60, block: 60,
  };
  const ceilings = Object.fromEntries(ATTRIBUTES.map((a) => [a, 62]));
  let p = completeProspectCard({ ...structuredClone(base), ceilings });
  const rng = seededRandom("ceilings-advance");
  for (let y = 0; y < 20; y++) {
    p = advancePlayerOneYear(p, { rng });
    for (const a of ATTRIBUTES) assert.ok(p[a] <= 62, `year ${y + 1} ${a} ${p[a]} past ceiling 62`);
  }
  assert.ok(p.speed < 60, `old age still takes his legs (speed ${p.speed})`);
  // Control: the same man without ceilings grows well past 62 in his ascending years, so the cap above is the ceilings' doing.
  let q = completeProspectCard(structuredClone(base));
  const rng2 = seededRandom("ceilings-advance");
  for (let y = 0; y < 5; y++) q = advancePlayerOneYear(q, { rng: rng2 });
  assert.ok(q.scoring > 62, `without ceilings scoring reaches ${q.scoring}`);
  // A ceiling below where he already is never forces him down.
  const odd = completeProspectCard({ ...structuredClone(base), age: 24, ceilings: { ...ceilings, scoring: 50 } });
  const after = advancePlayerOneYear(odd, { rng: seededRandom("ceilings-odd") });
  assert.ok(after.scoring >= 60, `scoring ${after.scoring} not forced down to a stale ceiling`);
});

test("no ceilings, no change: yearly development is bit-for-bit the pre-B236 arithmetic", () => {
  // Golden captured from HEAD 8ee61ad4 (before slice B) for this exact card and rng stream; verified identical after.
  const base = {
    id: "golden-1", bref: "golden-1", name: "Golden", pos: "SF", season: 2026, age: 21, heightCm: 201, weightKg: 100,
    scoring: 62, three: 58, mid: 60, paint: 55, defense: 57, rebound: 52, pass: 54,
    speed: 66, strength: 60, stamina: 64, iq: 56, clutch: 53, steal: 50, block: 48,
  };
  const golden = [
    [63, 59, 61, 58, 58, 52, 55, 67, 60, 65, 57, 53, 50, 48],
    [64, 61, 62, 61, 59, 52, 57, 68, 60, 66, 59, 53, 50, 48],
    [66, 62, 64, 64, 61, 52, 58, 69, 60, 67, 61, 53, 50, 48],
    [69, 64, 66, 65, 63, 52, 61, 70, 60, 68, 64, 53, 50, 48],
    [69, 64, 66, 64, 63, 52, 61, 71, 59, 68, 64, 53, 50, 48],
    [69, 63, 66, 65, 63, 53, 61, 71, 59, 68, 65, 53, 49, 48],
    [69, 63, 67, 65, 62, 53, 61, 71, 59, 69, 65, 54, 50, 49],
    [69, 63, 67, 64, 62, 54, 60, 72, 59, 69, 65, 54, 50, 49],
    [69, 63, 68, 64, 62, 54, 61, 70, 59, 67, 66, 55, 46, 49],
    [69, 63, 69, 64, 62, 54, 62, 67, 59, 65, 67, 56, 43, 49],
    [69, 63, 70, 64, 62, 54, 63, 65, 59, 62, 68, 57, 41, 49],
    [69, 63, 71, 64, 62, 54, 64, 61, 59, 60, 69, 58, 39, 49],
  ];
  let p = completeProspectCard(structuredClone(base));
  const rng = seededRandom("b236-golden");
  for (let y = 0; y < golden.length; y++) {
    p = advancePlayerOneYear(p, { rng });
    assert.deepEqual(ATTRIBUTES.map((a) => p[a]), golden[y], `year ${y + 1}`);
  }
});

test("old saves: a v1 class and an already-drawn class draft exactly as before (no ceilings appear)", () => {
  // v1 generation is untouched: no ceilings, legacy potential room.
  const legacy = generatedProspect(2026, 3, "old-save", LEGACY_GENERATOR);
  assert.equal(legacy.player.ceilings, undefined);
  const legacyRoom = legacy.potential - Math.round(mean(ATTRIBUTES.map((a) => legacy.player[a])));
  assert.ok(legacyRoom >= 8 - 1 && legacyRoom <= 23, `legacy room ${legacyRoom}`);

  // A draft saved before v2 (no generator field): round 2 draws v1, so no ceilings enter through the back door.
  const s = season(2020);
  const draft = createDraftState({ season: s, seed: "old-draft", players: [], rounds: 2 });
  const oldDraft = { ...draft, prospects: rookieClassForYear(2020, { seed: "old-draft", minimumSize: draft.order.length, players: [], generator: LEGACY_GENERATOR }) };
  delete oldDraft.generator;
  let next = oldDraft;
  while (next.status === "in_progress") next = selectDraftProspect(next, s, next.prospects[0].prospectId);
  const drafted = Object.values(s.teams).flatMap((t) => t.players).filter((p) => p._draftYear === 2020);
  assert.ok(drafted.length > 0 && drafted.every((p) => p.ceilings === undefined), "already-drawn class: no ceilings on the cards");
  const round2 = advanceDraftRoundIfNeeded(next, s, []);
  assert.ok(round2.prospects.every((p) => p.player.ceilings === undefined), "round 2 of an old draft: still v1, no ceilings");
});

test("historical prospects: card untouched, no ceilings, scout potential on the calibrated scale in a v2 draft", () => {
  const historical = {
    id: "hist-1", bref: "histone01", name: "Hist One", nameEn: "Hist One", season: 2027, team: "BOS", pos: "SG", age: 20,
    heightCm: 196, weightKg: 95, ovr2k: 88, ratingSource: "anchor",
    scoring: 62, three: 60, mid: 61, paint: 50, defense: 55, rebound: 45, pass: 58,
    speed: 70, strength: 58, stamina: 66, iq: 57, clutch: 59, steal: 52, block: 40,
  };
  const before = structuredClone(historical);
  const [prospect] = rookieClassForYear(2026, { seed: "hist", minimumSize: 1, players: [historical], generator: PROSPECT_GENERATOR });
  assert.equal(prospect.source, "historical-debut");
  assert.deepEqual(historical, before, "the historical card itself is not mutated");
  assert.equal(prospect.player.ceilings, undefined, "historical cards never get ceilings");
  const formulaOvr = overall({ ...historical, ovr2k: undefined, ratingSource: undefined, raw: undefined, archetype: undefined, twilight: undefined });
  assert.ok(prospect.potential >= formulaOvr && prospect.potential <= formulaOvr + 34,
    `potential ${prospect.potential} vs formula OVR ${formulaOvr} (not the 88 anchor)`);
  // The same man in a v1 draft keeps the legacy scout rule exactly.
  const [legacyProspect] = rookieClassForYear(2026, { seed: "hist", minimumSize: 1, players: [historical], generator: LEGACY_GENERATOR });
  const legacyRoom = legacyProspect.potential - Math.round(mean(ATTRIBUTES.map((a) => historical[a])));
  assert.ok(legacyRoom >= 7 && legacyRoom <= 23, `legacy room ${legacyRoom}`);
});

test("ceilingsFromPotential is the same function from the data layer and the reborn re-export", async () => {
  const reborn = await import("../js/reborn/development.js");
  assert.equal(reborn.ceilingsFromPotential, ceilingsFromPotential);
});
