import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { overall, seasonToCard } from "../js/data/players.js";
import { buildCareerSpanIndex } from "../js/data/careerArc.js";
import { rookieClassForYear } from "../js/engine/leagueDraft.js";
import {
  BAND_WIDTH,
  BASE_SCOUT_POINTS,
  consensusView,
  MAX_SCOUT_LEVEL,
  nextLevelCost,
  pointsEarned,
  pointsSpent,
  prospectTruth,
  scoutBand,
  scoutReport,
} from "../js/engine/draftScouting.js";

// PLAYERS is empty in Node: build the real cards of every player who debuted in 1997 (the 1996 class), all his seasons,
// and pass them explicitly (the class's `players`, the truth's `ladder`).
const rows = JSON.parse(readFileSync(new URL("../js/data/roster.json", import.meta.url), "utf8")).players;
buildCareerSpanIndex(rows);
const debut = new Map();
for (const row of rows) debut.set(row.bref, Math.min(debut.get(row.bref) ?? Infinity, row.season));
const CARDS = rows.filter((row) => debut.get(row.bref) === 1997).map(seasonToCard);
const ladder = (bref) => CARDS.filter((card) => card.bref === bref);

// Real classes: the 1996 debut class (historical + generated top-up) and a 2030 class (all generated), several seeds.
const CLASSES = ["s1", "s2", "s3"].flatMap((seed) =>
  [1996, 2030].map((year) => ({
    seed: `${seed}:${year}:draft`,
    prospects: rookieClassForYear(year, { seed: `${seed}:${year}:draft`, minimumSize: 30, players: CARDS }),
  })),
);
const SAMPLE = CLASSES.flatMap(({ seed, prospects }) => prospects.map((prospect) => ({ seed, prospect })));
const truthOf = (prospect) => prospectTruth(prospect, { ladder });

test("the samples cover both historical and generated prospects", () => {
  assert.ok(SAMPLE.length >= 180);
  assert.ok(SAMPLE.some(({ prospect }) => prospect.source === "historical-debut"));
  assert.ok(SAMPLE.some(({ prospect }) => prospect.source === "generated"));
});

test("every band at every level contains the truth, and knowledge only narrows", () => {
  for (const { seed, prospect } of SAMPLE) {
    const truth = truthOf(prospect);
    for (const metric of ["current", "potential"]) {
      let previous = null;
      for (let level = 0; level <= MAX_SCOUT_LEVEL; level++) {
        const band = scoutBand(truth[metric], { seed, prospectId: prospect.prospectId, metric, level });
        assert.ok(band.min <= truth[metric] && truth[metric] <= band.max, `${prospect.prospectId} ${metric} L${level}`);
        assert.ok(band.max - band.min <= BAND_WIDTH[metric][level] + 1, "outward rounding adds at most one point");
        if (previous) assert.ok(band.min >= previous.min && band.max <= previous.max, "never wider than the last report");
        previous = band;
      }
    }
  }
});

test("the band midpoint is not the truth (the old board's leak), but full scouting is a near-certain read", () => {
  const errors = { 0: [], [MAX_SCOUT_LEVEL]: [] };
  for (const { seed, prospect } of SAMPLE) {
    for (const level of [0, MAX_SCOUT_LEVEL]) {
      const { potential } = scoutReport(prospect, { seed, ladder, level });
      errors[level].push(Math.abs((potential.min + potential.max) / 2 - truthOf(prospect).potential));
    }
  }
  const mean = (list) => list.reduce((sum, value) => sum + value, 0) / list.length;
  assert.ok(mean(errors[0]) >= 3, `level-0 midpoint error ${mean(errors[0]).toFixed(2)} should be several points`);
  assert.ok(errors[0].filter((error) => error <= 0.5).length / errors[0].length < 0.2, "the midpoint rarely lands on the truth");
  assert.ok(Math.max(...errors[MAX_SCOUT_LEVEL]) <= 1.5, "level 3 reads within a point or so");
});

test("two reports cannot be solved for the truth (each level draws its own split)", () => {
  // With one shared split f, lo0 = t - 20f and lo1 = t - 12f solve to f = (lo1 - lo0) / 8 and t = lo1 + 12f.
  // Run that attack on the real bands: it must not beat simply reading the level-1 band.
  const [w0, w1] = BAND_WIDTH.potential;
  const attackErrors = [];
  for (const { seed, prospect } of SAMPLE) {
    const truth = truthOf(prospect).potential;
    const band = (level) => scoutBand(truth, { seed, prospectId: prospect.prospectId, metric: "potential", level });
    const [lo0, lo1] = [band(0).min, band(1).min];
    const guess = lo1 + w1 * ((lo1 - lo0) / (w0 - w1));
    attackErrors.push(Math.abs(guess - truth));
  }
  const mean = attackErrors.reduce((sum, value) => sum + value, 0) / attackErrors.length;
  assert.ok(mean >= 2.5, `shared-split attack error ${mean.toFixed(2)} must stay large`);
});

test("the public consensus (what the CPU drafts on) sits inside the level-0 band and is usually off the truth", () => {
  let off = 0;
  for (const { seed, prospect } of SAMPLE) {
    const view = consensusView(prospect, { seed, ladder });
    const board = scoutReport(prospect, { seed, ladder, level: 0 });
    const truth = truthOf(prospect);
    for (const metric of ["current", "potential"]) {
      assert.ok(board[metric].min <= view[metric] && view[metric] <= board[metric].max);
    }
    if (Math.abs(view.potential - truth.potential) >= 2) off++;
  }
  assert.ok(off / SAMPLE.length > 0.5);
});

test("truth: generated potential is the stamped one; historical potential is his best real card; never below current", () => {
  const generated = SAMPLE.find(({ prospect }) => prospect.source === "generated").prospect;
  assert.equal(prospectTruth(generated).potential, Math.max(overall(generated.player), generated.potential));

  const historical = SAMPLE.find(({ prospect }) => prospect.source === "historical-debut").prospect;
  const peakCard = { ...historical.player, season: 2005, scoring: 99, three: 99, pass: 99, defense: 99 };
  const ladder = (bref) => (bref === historical.bref ? [historical.player, peakCard] : []);
  assert.equal(prospectTruth(historical, { ladder }).potential, Math.min(99, overall(peakCard)));
  const noCards = prospectTruth({ ...historical, potential: 1 }, { ladder: () => [] });
  assert.equal(noCards.potential, noCards.current, "falls back to the stamped number, floored at current");
});

test("reports are deterministic and do not depend on call order", () => {
  const { seed, prospect } = SAMPLE[7];
  assert.deepEqual(scoutReport(prospect, { seed, ladder, level: 2 }), scoutReport(prospect, { seed, ladder, level: 2 }));
  scoutReport(SAMPLE[3].prospect, { seed: SAMPLE[3].seed, ladder, level: 1 });
  assert.deepEqual(scoutReport(prospect, { seed, ladder, level: 2 }), scoutReport(structuredClone(prospect), { seed, ladder, level: 2 }));
});

test("points: earned from games played, spent derived from levels, damaged levels clamp", () => {
  assert.equal(pointsEarned(0, 4), BASE_SCOUT_POINTS);
  assert.equal(pointsEarned(7, 4), BASE_SCOUT_POINTS, "one point every two weeks (8 games)");
  assert.equal(pointsEarned(8, 4), BASE_SCOUT_POINTS + 1);
  assert.equal(pointsEarned(82, 4), BASE_SCOUT_POINTS + 10);
  assert.equal(pointsEarned(-5, 4), BASE_SCOUT_POINTS);
  assert.equal(pointsSpent({ a: 1, b: 2, c: 3 }), 1 + 3 + 6);
  assert.equal(pointsSpent({ a: -4, b: "x", c: 99 }), 6, "negative/garbage count as 0, beyond max as max");
  assert.equal(nextLevelCost(0), 1);
  assert.equal(nextLevelCost(2), 3);
  assert.equal(nextLevelCost(MAX_SCOUT_LEVEL), null);
});
