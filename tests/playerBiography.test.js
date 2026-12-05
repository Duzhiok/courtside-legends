// B198 BIO-1 first slice: Player Encyclopedia base profiles + season
// records as a pure derived module (js/data/playerBiography.js).
// Every expected number below is computed in the test from roster.json
// itself — no totals are hard-coded from memory or from the real world
// (the roster's 1-decimal per-game averages make gp-weighted sums differ
// slightly from real-world career totals, e.g. Kobe sums to 33,633 pts
// from the rows vs 33,643 in real life; the module reports what the data
// says). No network, no RNG, no GameSim, no save.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { BIRTH_YEAR } from "../js/data/careerArc.js";
import {
  biographyFor,
  biographyIndexReady,
  buildBiographyIndex,
  seasonLinesFor,
  seasonProfileFor,
  STAT_RECORDED_FROM,
} from "../js/data/playerBiography.js";

const ROWS = JSON.parse(readFileSync(new URL("../js/data/roster.json", import.meta.url), "utf8")).players;
buildBiographyIndex(ROWS);

/** Independent gp-weighted sums straight from the roster rows. */
function independentSums(bref) {
  const rows = ROWS.filter((r) => r.bref === bref).sort((a, b) => a.season - b.season);
  const sum = (field, only = () => true) => {
    let gp = 0;
    let total = 0;
    for (const r of rows) {
      if (!only(r)) continue;
      gp += r.gp;
      total += r[field] * r.gp;
    }
    return { gp, total: Math.round(total), avg: gp ? Math.round((total / gp) * 10) / 10 : null };
  };
  return {
    rows,
    gp: rows.reduce((s, r) => s + r.gp, 0),
    pts: sum("ppg"),
    reb: sum("rpg"),
    ast: sum("apg"),
    stl: sum("spg", (r) => r.season >= STAT_RECORDED_FROM.spg),
    blk: sum("bpg", (r) => r.season >= STAT_RECORDED_FROM.bpg),
    tov: sum("tpg", (r) => r.season >= STAT_RECORDED_FROM.tpg),
  };
}

test("index builds: lookups work after buildBiographyIndex, unknown bref is null", () => {
  assert.equal(biographyIndexReady(), true);
  assert.equal(biographyFor("nobody00"), null);
  assert.equal(biographyFor(""), null);
  assert.equal(seasonProfileFor("bryanko01", 1990), null, "Kobe has no 1990 season row");
  assert.equal(seasonProfileFor("nobody00", 2006), null);
  assert.equal(seasonLinesFor("nobody00"), null);
});

test("Kobe Bryant: 1997-2016, 20 seasons, LAL only, nickname, known birth year", () => {
  const bio = biographyFor("bryanko01");
  assert.equal(bio.name, "Kobe Bryant");
  assert.equal(bio.firstSeason, 1997);
  assert.equal(bio.lastSeason, 2016);
  assert.equal(bio.seasonCount, 20);
  assert.deepEqual(bio.teams, ["LAL"]);
  assert.equal(bio.nickname, "黑曼巴");
  assert.equal(bio.birthYear, 1978);
  // Final season age 38 -> twilight (生涯末期).
  assert.equal(bio.careerPhase, "twilight");
  assert.equal(bio.careerPhaseLabel, "生涯末期");
  // Everything known except the never-verified identity/honors fields.
  assert.deepEqual(bio.unknown, ["honors", "birthplace", "draft", "height", "weight"]);
});

test("Kobe career totals match an independent gp-weighted sum from roster.json", () => {
  // MUTATION CHECK: this test fails if gp-weighting is dropped — summing
  // raw ppg over 20 seasons gives ~500, not ~33,633. Verified 2026-12-04
  // by temporarily patching weightedTotal to sum the per-game values
  // unweighted: this test then failed (pts 500 vs 33633) and was reverted.
  const bio = biographyFor("bryanko01");
  const exp = independentSums("bryanko01");
  assert.equal(bio.careerTotals.gp, exp.gp);
  assert.equal(bio.careerTotals.pts, exp.pts.total);
  assert.equal(bio.careerTotals.reb, exp.reb.total);
  assert.equal(bio.careerTotals.ast, exp.ast.total);
  assert.equal(bio.careerTotals.stl, exp.stl.total);
  assert.equal(bio.careerTotals.blk, exp.blk.total);
  assert.equal(bio.careerTotals.tov, exp.tov.total);
  assert.equal(bio.careerAverages.ppg, exp.pts.avg);
  assert.equal(bio.careerAverages.rpg, exp.reb.avg);
  assert.equal(bio.careerAverages.apg, exp.ast.avg);
  assert.equal(bio.careerAverages.spg, exp.stl.avg);
  assert.equal(bio.careerAverages.bpg, exp.blk.avg);
  assert.equal(bio.careerAverages.tpg, exp.tov.avg);
});

test("Kobe 2005-06 season profile: LAL, SG, 35.4 ppg, age 28 from known birth year", () => {
  const p = seasonProfileFor("bryanko01", 2006);
  assert.equal(p.team, "LAL");
  assert.equal(p.pos, "SG");
  assert.equal(p.gp, 80);
  assert.equal(p.ppg, 35.4);
  assert.equal(p.age, 28);
  assert.equal(p.ageEstimated, false, "birth year is known for Kobe");
  assert.equal(p.isRookieSeason, false);
  assert.equal(p.spg, 1.8);
  assert.equal(p.tpg, 3.1);
  // No card height/weight is ever surfaced as biography fact.
  assert.equal("heightCm" in p, false);
  assert.equal("weightKg" in p, false);
});

test("Kobe rookie season is flagged; season lines are all 20 seasons ascending", () => {
  assert.equal(seasonProfileFor("bryanko01", 1997).isRookieSeason, true);
  const lines = seasonLinesFor("bryanko01");
  assert.equal(lines.length, 20);
  assert.deepEqual(lines.map((l) => l.season), lines.map((l) => l.season).sort((a, b) => a - b));
  assert.equal(lines[0].season, 1997);
  assert.equal(lines[19].season, 2016);
  assert.equal(lines[0].isRookieSeason, true);
});

test("one-season person (Alex Groza, 1951): totals equal that season's row", () => {
  const bio = biographyFor("grozaal01");
  assert.equal(bio.name, "Alex Groza");
  assert.equal(bio.seasonCount, 1);
  assert.equal(bio.firstSeason, 1951);
  assert.equal(bio.lastSeason, 1951);
  assert.deepEqual(bio.teams, ["INO"]);
  const row = ROWS.find((r) => r.bref === "grozaal01");
  assert.equal(bio.careerTotals.gp, row.gp);
  assert.equal(bio.careerTotals.pts, Math.round(row.ppg * row.gp));
  assert.equal(bio.careerTotals.reb, Math.round(row.rpg * row.gp));
  assert.equal(bio.careerTotals.ast, Math.round(row.apg * row.gp));
  assert.equal(bio.careerAverages.ppg, row.ppg);
  // 1951 predates steals/blocks/turnovers recording: null, not 0.
  assert.equal(bio.careerTotals.stl, null);
  assert.equal(bio.careerTotals.blk, null);
  assert.equal(bio.careerTotals.tov, null);
  assert.equal(bio.careerAverages.spg, null);
  assert.equal(bio.careerAverages.bpg, null);
  assert.equal(bio.careerAverages.tpg, null);
  assert.ok(bio.unknown.includes("steals"));
  assert.ok(bio.unknown.includes("blocks"));
  assert.ok(bio.unknown.includes("turnovers"));
  assert.equal(bio.nickname, null);
  assert.equal(bio.birthYear, null);
  assert.ok(bio.unknown.includes("birthYear"), "no birth year on record: age is estimated");
  const p = seasonProfileFor("grozaal01", 1951);
  assert.equal(p.spg, null);
  assert.equal(p.bpg, null);
  assert.equal(p.tpg, null);
  assert.equal(p.ageEstimated, true);
  // Career starts at the dataset's first season: rookie status unknowable.
  assert.equal(p.isRookieSeason, null);
});

test("pre-1974 player (Wilt Chamberlain, 1960-1973): steals/blocks/turnovers unknown, not zero", () => {
  // MUTATION CHECK: returning 0 instead of null here breaks both asserts
  // below. Verified 2026-12-04 by temporarily patching seasonProfileFor
  // to return +row.spg for pre-1974 rows: this test then failed and the
  // patch was reverted.
  const bio = biographyFor("chambwi01");
  assert.equal(bio.firstSeason, 1960);
  assert.equal(bio.lastSeason, 1973);
  assert.equal(bio.seasonCount, 14);
  assert.equal(bio.careerTotals.stl, null);
  assert.equal(bio.careerTotals.blk, null);
  assert.equal(bio.careerTotals.tov, null);
  assert.equal(bio.careerAverages.spg, null);
  assert.equal(bio.careerAverages.bpg, null);
  assert.equal(bio.careerAverages.tpg, null);
  assert.ok(bio.unknown.includes("steals"));
  assert.ok(bio.unknown.includes("blocks"));
  assert.ok(bio.unknown.includes("turnovers"));
  const p = seasonProfileFor("chambwi01", 1960);
  assert.equal(p.spg, null);
  assert.equal(p.bpg, null);
  assert.equal(p.tpg, null);
  assert.equal(p.ppg, 37.6, "the recorded stats are still real numbers");
});

test("turnovers start in 1978, steals/blocks in 1974 (Kareem 1975 vs 1978)", () => {
  const p75 = seasonProfileFor("abdulka01", 1975);
  assert.equal(p75.spg, 1, "steals were recorded in 1975");
  assert.equal(p75.bpg, 3.3, "blocks were recorded in 1975");
  assert.equal(p75.tpg, null, "turnovers were NOT recorded in 1975");
  const p78 = seasonProfileFor("abdulka01", 1978);
  assert.equal(p78.tpg, 3.4, "turnovers were recorded from 1978");
});

test("Kareem Abdul-Jabbar (1970-1989): career turnovers count recorded seasons only", () => {
  // MUTATION CHECK: averaging tpg over all 20 seasons (with 1970-1977
  // unrecorded zeros) dilutes the average — this test fails if the
  // recorded-only filter is dropped.
  const bio = biographyFor("abdulka01");
  const exp = independentSums("abdulka01");
  assert.equal(bio.seasonCount, 20);
  assert.equal(bio.careerTotals.tov, exp.tov.total);
  assert.ok(bio.careerTotals.tov > 0, "12 recorded seasons carry real turnovers");
  assert.equal(bio.careerAverages.tpg, exp.tov.avg);
  let allGp = 0;
  let allTotal = 0;
  for (const r of ROWS.filter((r) => r.bref === "abdulka01")) {
    allGp += r.gp;
    allTotal += r.tpg * r.gp;
  }
  const dilutedAvg = Math.round((allTotal / allGp) * 10) / 10;
  assert.notEqual(bio.careerAverages.tpg, dilutedAvg, "unrecorded-zero seasons must not dilute the average");
  assert.ok(!bio.unknown.includes("turnovers"), "Kareem has recorded turnover seasons");
});

test("nickname present only where nicknames.js has one; birthYear only for the 39 BIRTH_YEAR brefs", () => {
  assert.equal(biographyFor("bryanko01").nickname, "黑曼巴");
  assert.equal(biographyFor("jordami01").nickname, "飞人");
  assert.equal(biographyFor("grozaal01").nickname, null);
  assert.equal(biographyFor("chambwi01").nickname, "The Big Dipper");
  assert.equal(Object.keys(BIRTH_YEAR).length, 39, "audit count: BIRTH_YEAR covers 39 brefs");
  assert.equal(biographyFor("jordami01").birthYear, 1963);
  assert.equal(biographyFor("chambwi01").birthYear, null);
  assert.equal(biographyFor("abdulka01").birthYear, null);
});
