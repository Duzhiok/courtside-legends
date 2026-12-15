import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  rookieClassForYear,
  createDraftState,
  selectDraftProspect,
  advanceDraftRoundIfNeeded,
  PROSPECT_GENERATOR,
  LEGACY_GENERATOR,
} from "../js/engine/leagueDraft.js";
import { generatedProspect } from "../js/engine/prospectGenerator.js";
import { eraBasis, softTop, spreadAt, sampleVector } from "../js/engine/prospectSampler.js";
import { PROSPECT_MODEL } from "../js/data/prospectModel.js";
import { HEIGHT_RANGE, WEIGHT_RANGE } from "../js/data/bodyRange.js";
import { completeProspectCard } from "../js/data/prospectCard.js";
import { overall } from "../js/data/players.js";
import { CUSTOM_ATTRIBUTES } from "../js/reborn/customPlayer.js";
import { generatedProspects, identityForGenerated, createRebornState, seasonForStartYear, buildPlayerCard } from "../js/reborn/identity.js";
import { seededRandom } from "../js/engine/draftRandom.js";

/**
 * B236-A: generated prospects come from a versioned generator. v1 (the original flat one) must stay bit-for-bit for drafts saved
 * before v2; v2 (the latent-factor model of real rookies) is what new drafts and new Reborn runs use.
 */

const classOf = (year, seed, generator) => rookieClassForYear(year, { seed, minimumSize: 30, players: [], generator });
const ovrOf = (prospect) => overall(completeProspectCard(structuredClone(prospect.player)));
const mean = (xs) => xs.reduce((s, x) => s + x, 0) / xs.length;
const sd = (xs) => { const m = mean(xs); return Math.sqrt(mean(xs.map((x) => (x - m) ** 2))); };
const corr = (a, b) => { const ma = mean(a), mb = mean(b); const n = a.reduce((s, x, i) => s + (x - ma) * (b[i] - mb), 0); return n / Math.sqrt(a.reduce((s, x) => s + (x - ma) ** 2, 0) * b.reduce((s, x) => s + (x - mb) ** 2, 0)); };
function v2Population(year, classes = 40) {
  const out = [];
  for (let n = 0; n < classes; n++) out.push(...classOf(year, `pop-${year}-${n}`, PROSPECT_GENERATOR));
  return out;
}

test("v1 is bit-for-bit the pre-B236 generator (a draft saved before v2 draws the same round 2)", () => {
  // Golden taken from the original leagueDraft.js before the generator moved out of it: 12 classes, 480 prospects.
  const out = [];
  for (const year of [1995, 2003, 2026, 2031]) for (const seed of ["a", "golden-7", 42]) out.push(rookieClassForYear(year, { seed, minimumSize: 40, players: [], generator: LEGACY_GENERATOR }));
  assert.equal(out.flat().length, 480);
  assert.equal(createHash("sha256").update(JSON.stringify(out)).digest("hex").slice(0, 16), "978ec1f5a44602b3");
});

test("new drafts default to v2 and record it; an old draft without the field draws round 2 with v1", () => {
  assert.equal(PROSPECT_GENERATOR, 2);
  const s = season();
  const draft = createDraftState({ season: s, seed: "gen-flag", players: [], rounds: 2 });
  assert.equal(draft.generator, PROSPECT_GENERATOR);
  assert.deepEqual(draft.prospects, rookieClassForYear(2020, { seed: "gen-flag", minimumSize: draft.order.length, players: [], generator: PROSPECT_GENERATOR }));

  // round 2 is drawn when round 1 completes, from the generator the draft was created with
  const roundTwo = (start) => {
    let next = start;
    while (next.status === "in_progress") next = selectDraftProspect(next, s, next.prospects[0].prospectId);
    const taken = new Set(next.selections.map((x) => x.prospectId));
    const after = advanceDraftRoundIfNeeded(next, s, []);
    assert.equal(after.round, 2);
    return { pool: after.prospects, taken };
  };
  const expected = (generator, taken) => rookieClassForYear(2020, { seed: "gen-flag|round-2", minimumSize: draft.order.length * 2, players: [], generator })
    .filter((p) => !taken.has(p.prospectId));
  const fresh = roundTwo(draft);
  assert.deepEqual(fresh.pool, expected(PROSPECT_GENERATOR, fresh.taken));
  const { generator: _dropped, ...savedBeforeV2 } = draft;
  const old = roundTwo(savedBeforeV2);
  assert.deepEqual(old.pool, expected(LEGACY_GENERATOR, old.taken));
  assert.notDeepEqual(old.pool.map((p) => p.player.three), fresh.pool.map((p) => p.player.three));
});

test("v2 is deterministic and keeps each generated identity: only ratings and body differ from v1", () => {
  assert.deepEqual(generatedProspect(2026, 7, "same"), generatedProspect(2026, 7, "same"));
  assert.notDeepEqual(generatedProspect(2026, 7, "same"), generatedProspect(2026, 8, "same"));
  for (let i = 0; i < 30; i++) {
    const v1 = generatedProspect(1996, i, "identity", LEGACY_GENERATOR).player;
    const v2 = generatedProspect(1996, i, "identity", PROSPECT_GENERATOR).player;
    for (const key of ["id", "name", "pos", "age", "season"]) assert.equal(v2[key], v1[key], key);
  }
  assert.throws(() => generatedProspect(2026, 0, "x", 3), RangeError);
});

test("v2 cards are complete and in range: ratings 20-99, the builder's body range, potential a calibrated OVR at or above current", () => {
  for (const p of v2Population(2026, 20)) {
    for (const key of CUSTOM_ATTRIBUTES) assert.ok(p.player[key] >= 20 && p.player[key] <= 99, `${key} ${p.player[key]}`);
    assert.ok(p.player.heightCm >= HEIGHT_RANGE.min && p.player.heightCm <= HEIGHT_RANGE.max);
    assert.ok(p.player.weightKg >= WEIGHT_RANGE.min && p.player.weightKg <= WEIGHT_RANGE.max);
    const card = completeProspectCard(structuredClone(p.player));
    assert.ok(Number.isFinite(card.threeFg) && Number.isFinite(card.paintFg));
    // B236-B: the room is calibrated to real peak-minus-debut (mean ~6, a quarter of real rookies never beat their debut),
    // so potential may equal current OVR; it never sits below it or above 99. Distribution bounds: tests/prospectPotential.test.js.
    assert.ok(p.potential >= ovrOf(p) && p.potential <= 99, `potential ${p.potential} vs OVR ${ovrOf(p)}`);
    assert.ok(p.scoutingRange.min <= p.potential && p.potential <= p.scoutingRange.max);
  }
});

test("v2 bodies never leave the builder's range, in a sample large enough for the model's own tail to reach past it", () => {
  // About one raw draw in 750 is taller/shorter/heavier/lighter than the custom builder allows (the model is Gaussian; the clamp is what holds it in).
  // The premise is checked first: a sample too small to meet one would test nothing.
  const hi = PROSPECT_MODEL.vars.indexOf("heightCm"), wi = PROSPECT_MODEL.vars.indexOf("weightKg");
  const rng = seededRandom("body-range-premise");
  let raw = 0;
  for (let i = 0; i < 20000; i++) {
    const x = sampleVector(PROSPECT_MODEL, ["PG", "SG", "SF", "PF", "C"][i % 5], 1986 + (i % 55), rng);
    if (x[hi] < HEIGHT_RANGE.min - 0.5 || x[hi] > HEIGHT_RANGE.max + 0.5 || x[wi] < WEIGHT_RANGE.min - 0.5 || x[wi] > WEIGHT_RANGE.max + 0.5) raw++;
  }
  assert.ok(raw >= 5, `the sample must contain raw draws outside the range (${raw})`);
  for (let i = 0; i < 20000; i++) {
    const { player } = generatedProspect(1986 + (i % 55), i, "body-range", PROSPECT_GENERATOR);
    assert.ok(player.heightCm >= HEIGHT_RANGE.min && player.heightCm <= HEIGHT_RANGE.max, `height ${player.heightCm}`);
    assert.ok(player.weightKg >= WEIGHT_RANGE.min && player.weightKg <= WEIGHT_RANGE.max, `weight ${player.weightKg}`);
  }
});

test("v2 classes have real-rookie shape: spread, correlated ratings, body coupling, positions, era", () => {
  const modern = v2Population(2026);
  const ovrs = modern.map(ovrOf);
  // real debut rookies (rating-only OVR): sd 7.3; v1: 3.0
  assert.ok(sd(ovrs) > 5.5 && sd(ovrs) < 10, `OVR sd ${sd(ovrs)}`);
  const legacySd = sd(Array.from({ length: 20 }, (_, n) => classOf(2026, `pop-legacy-${n}`, LEGACY_GENERATOR)).flat().map(ovrOf));
  assert.ok(sd(ovrs) > 1.8 * legacySd, `v2 ${sd(ovrs)} vs v1 ${legacySd}`);
  // body and ability move together (real: height~rebound 0.75, weight~strength 0.89)
  const col = (key) => modern.map((p) => p.player[key]);
  assert.ok(corr(col("heightCm"), col("rebound")) > 0.5);
  assert.ok(corr(col("weightKg"), col("strength")) > 0.5);
  assert.ok(corr(col("heightCm"), col("pass")) < -0.3);
  // positions own their attributes
  const byPos = (pos, key) => mean(modern.filter((p) => p.pos === pos).map((p) => p.player[key]));
  assert.ok(byPos("C", "rebound") > byPos("PG", "rebound") + 25);
  assert.ok(byPos("PG", "pass") > byPos("C", "pass") + 15);
  // the era moves the class: 1990 rookies shoot far fewer threes than 2023 ones (real: 38 vs 72)
  const early = v2Population(1990, 20);
  assert.ok(mean(early.map((p) => p.player.three)) < mean(modern.map((p) => p.player.three)) - 15);
  // the era moves the spread too: every modern guard can shoot (real guard three-point sd: 15 in the 1990s, 7 in the 2020s)
  const guardThree = (pop) => pop.filter((p) => p.pos === "PG" || p.pos === "SG").map((p) => p.player.three);
  assert.ok(sd(guardThree(modern)) < 0.7 * sd(guardThree(early)), `guard three sd ${sd(guardThree(modern))} vs ${sd(guardThree(early))}`);
  // and real rookie ratings saturate: no pile at the clamp
  assert.ok(modern.filter((p) => p.player.three >= 99).length / modern.length < 0.01);
});

test("sampler pieces: softTop never passes the real maximum, spread never collapses, years outside the data hold their end", () => {
  assert.equal(softTop(70, 83, 93), 70);
  assert.ok(softTop(90, 83, 93) < 90 && softTop(90, 83, 93) > 83);
  assert.ok(softTop(500, 83, 93) <= 93);
  assert.ok(softTop(88, 83, 93) < softTop(89, 83, 93), "order kept");
  assert.equal(softTop(120, null, null), 120);
  assert.equal(spreadAt(null, [0, 0, 0, 0]), 1);
  assert.equal(spreadAt([-5, 0, 0, 0, 0], [0, 0, 0, 0]), 0.25);
  assert.deepEqual(eraBasis(PROSPECT_MODEL, 2040), eraBasis(PROSPECT_MODEL, PROSPECT_MODEL.eraLast));
  assert.deepEqual(eraBasis(PROSPECT_MODEL, 1950), eraBasis(PROSPECT_MODEL, PROSPECT_MODEL.eraFirst));
  assert.equal(sampleVector(PROSPECT_MODEL, "PG", 2020, seededRandom("v")).length, PROSPECT_MODEL.vars.length);
  assert.throws(() => sampleVector(PROSPECT_MODEL, "G", 2020, seededRandom("v")), RangeError);
});

test("Reborn: a new run's fictional choices come from v2; a run built from a stored card keeps that card", () => {
  const players = [];
  const v2 = generatedProspects("reborn-v2", players, 1996);
  const v1 = generatedProspects("reborn-v2", players, 1996, { generator: LEGACY_GENERATOR });
  assert.equal(v2.length, 20);
  assert.deepEqual(v2.map((p) => p.player.name), v1.map((p) => p.player.name));
  assert.notDeepEqual(v2.map((p) => p.player.three), v1.map((p) => p.player.three));
  // an existing save holds identity.generated (the full card): building the run again reads it, never the generator
  const pick = v1[3];
  const season = seasonForStartYear(1996);
  const identity = identityForGenerated(pick.player, "CHI", season, { potential: pick.potential });
  const state = createRebornState("stored-card", players, { identity, startYear: 1996 });
  const card = buildPlayerCard(state.identity, players, { season });
  for (const key of CUSTOM_ATTRIBUTES) assert.equal(card[key], pick.player[key], key);
});

function season() {
  const ids = ["w", "x", "y", "b"];
  const wins = { w: 10, x: 30, y: 40, b: 60 };
  const mk = (id) => ({ id, name: id, pos: "PG", scoring: 70, defense: 70, pass: 70, rebound: 70, steal: 70, block: 70, speed: 70, strength: 70 });
  return {
    year: 2020,
    userTeamId: "y",
    teams: Object.fromEntries(ids.map((id) => [id, { players: Array.from({ length: 12 }, (_, i) => mk(`${id}${i}`)) }])),
    standings: Object.fromEntries(ids.map((id) => [id, { w: wins[id], l: 82 - wins[id], pf: 8000, pa: 8000 }])),
    picks: null,
  };
}
