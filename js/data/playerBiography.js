/**
 * Player Encyclopedia — BIO-1 first slice: base profiles + season records.
 *
 * Pure derived module (B198 BIO-1). Everything here is computed from
 * roster.json rows — no GameSim change, no save reads/writes, no network,
 * no RNG, no side effects beyond the index built by buildBiographyIndex.
 *
 * Three strictly separated layers (see docs/implementation/player-encyclopedia-design.md):
 * this module covers the derivable part of the first two only —
 *   - Player Biography: identity / span / teams / career totals (derived)
 *   - Season Profile: one season's team / age / position / real stats (derived)
 * My Card History is game-internal data and is NOT built here (BIO-5).
 *
 * Honest-unknown rules (measured against roster.json, 2026-12-04):
 * - Steals/blocks were first recorded in the 1973-74 season (ending year
 *   1974): in 1951-1973, 0/2,850 rows have spg > 0. A pre-1974 0 is NOT
 *   RECORDED, so season profiles return null (never 0) for spg/bpg there,
 *   and career averages/totals for those stats cover recorded seasons only
 *   (null when the person has no recorded season at all).
 * - Turnovers were first recorded in the 1977-78 season (ending year 1978):
 *   0/963 rows have tpg > 0 in 1974-1977, 826/827 do in 1978-1980. Same
 *   null-not-zero rule, with the later threshold (e.g. Kareem 1974-75 has
 *   real spg 1.0 / bpg 3.3 but tpg null).
 * - Card height/weight is estimated via derivePhysique (position means +
 *   jitter) and is NEVER surfaced here as biography fact: height/weight
 *   appear only in `unknown`.
 * - No honors dataset exists in-repo, no birthplace/draft/college data
 *   exists, and no biography prose exists: those are always unknown, never
 *   invented. `unknown` lists exactly what is not known for the person.
 * - Birth years exist for only 39 brefs (careerArc BIRTH_YEAR); everyone
 *   else's age is the estimate "debut ≈ 20" and is flagged ageEstimated.
 * - Career totals are a gp-weighted summation of the roster rows. The
 *   per-game averages in roster.json are rounded to 1 decimal, so a
 *   gp-weighted total can differ by a few from the real-world career total
 *   (e.g. Kobe sums to 33,633 pts from the rows vs 33,643 in real life);
 *   the module reports what the data says, not the real-world figure.
 *
 * Wiring: call buildBiographyIndex(rows) once with the roster rows (the
 * app already loads them in loadPlayers; the detail page in BIO-3 calls
 * this before reading). Until it is called, every lookup returns null.
 * The index is rebuilt (not merged) on each call, so re-indexing with the
 * same rows is idempotent.
 */

import {
  BIRTH_YEAR,
  buildCareerSpanIndex,
  careerPhase,
  estimateAge,
  isRookieSeason,
  PHASE_LABEL,
} from "./careerArc.js";
import { primaryNickname } from "./nicknames.js";

/** First season (ending year) in which the stat was recorded in the data. */
export const STAT_RECORDED_FROM = { spg: 1974, bpg: 1974, tpg: 1978 };

/** bref -> that person's roster rows, ascending by season. */
let ROWS_BY_BREF = new Map();
let _indexed = false;

/**
 * Build (or rebuild) the biography index from roster rows. Also builds the
 * careerArc span index from the same rows so estimateAge / isRookieSeason
 * see the identical data. Pure derivation; safe to call more than once.
 */
export function buildBiographyIndex(rows) {
  const map = new Map();
  for (const r of rows || []) {
    const bref = r?.bref;
    const season = +r?.season || 0;
    if (!bref || !season) continue;
    if (!map.has(bref)) map.set(bref, []);
    map.get(bref).push(r);
  }
  for (const list of map.values()) list.sort((a, b) => a.season - b.season);
  ROWS_BY_BREF = map;
  _indexed = true;
  buildCareerSpanIndex(rows);
  return map;
}

/** True once buildBiographyIndex has run (even with zero rows). */
export function biographyIndexReady() {
  return _indexed;
}

const round1 = (n) => Math.round(n * 10) / 10;
/** gp-weighted per-game average over `rows`, or null when there is nothing to average. */
function weightedAvg(rows, field) {
  let gp = 0;
  let total = 0;
  for (const r of rows) {
    const g = +r.gp || 0;
    gp += g;
    total += (+r[field] || 0) * g;
  }
  return gp > 0 ? round1(total / gp) : null;
}
/** gp-weighted career total over `rows`, or null when the stat was never recorded for them. */
function weightedTotal(rows, field) {
  if (!rows.length) return null;
  let total = 0;
  for (const r of rows) total += (+r[field] || 0) * (+r.gp || 0);
  return Math.round(total);
}

function isRecorded(row, field) {
  return (+row.season || 0) >= (STAT_RECORDED_FROM[field] || 0);
}

/**
 * Base profile for one real person, derived from their roster rows.
 * Unknown bref (or an index that was never built) -> null.
 */
export function biographyFor(bref) {
  const key = String(bref || "").toLowerCase();
  if (!key || !_indexed) return null;
  const rows = ROWS_BY_BREF.get(key);
  if (!rows || !rows.length) return null;

  const first = rows[0];
  const last = rows[rows.length - 1];
  const teams = [];
  for (const r of rows) {
    if (!teams.includes(r.team)) teams.push(r.team);
  }

  const totalGp = rows.reduce((sum, r) => sum + (+r.gp || 0), 0);
  const recorded = (field) => rows.filter((r) => isRecorded(r, field));
  const stlRows = recorded("spg");
  const blkRows = recorded("bpg");
  const tovRows = recorded("tpg");

  // Phase at the final season in the data — where the career ended up, not a peak.
  const lastAge = estimateAge(last);
  const phase = careerPhase(lastAge);

  const birthYear = BIRTH_YEAR[key] ?? null;
  const unknown = ["honors", "birthplace", "draft", "height", "weight"];
  if (birthYear == null) unknown.push("birthYear");
  if (!stlRows.length) unknown.push("steals");
  if (!blkRows.length) unknown.push("blocks");
  if (!tovRows.length) unknown.push("turnovers");

  return {
    bref: key,
    name: first.name,
    firstSeason: first.season,
    lastSeason: last.season,
    seasonCount: rows.length,
    teams,
    careerTotals: {
      gp: totalGp,
      pts: weightedTotal(rows, "ppg"),
      reb: weightedTotal(rows, "rpg"),
      ast: weightedTotal(rows, "apg"),
      stl: weightedTotal(stlRows, "spg"),
      blk: weightedTotal(blkRows, "bpg"),
      // Turnovers over recorded seasons only (1978+): null when the
      // person has no recorded season, never 0 — same rule as stl/blk.
      tov: weightedTotal(tovRows, "tpg"),
    },
    careerAverages: {
      ppg: weightedAvg(rows, "ppg"),
      rpg: weightedAvg(rows, "rpg"),
      apg: weightedAvg(rows, "apg"),
      // Averages over recorded seasons only: a 1970-1980 player's spg is
      // their 1974+ average, not diluted by unrecorded zeros; same for
      // tpg (1978+).
      spg: stlRows.length ? weightedAvg(stlRows, "spg") : null,
      bpg: blkRows.length ? weightedAvg(blkRows, "bpg") : null,
      tpg: tovRows.length ? weightedAvg(tovRows, "tpg") : null,
    },
    careerPhase: phase,
    careerPhaseLabel: PHASE_LABEL[phase] || phase,
    nickname: primaryNickname({ bref: key }) || null,
    birthYear,
    unknown,
  };
}

/**
 * One season's profile: team / (estimated) age / position / real stats.
 * Unknown bref/season (or an index that was never built) -> null.
 * spg/bpg/tpg are null when that season predates recording, never 0.
 */
export function seasonProfileFor(bref, season) {
  const key = String(bref || "").toLowerCase();
  const year = +season || 0;
  if (!key || !year || !_indexed) return null;
  const rows = ROWS_BY_BREF.get(key);
  if (!rows) return null;
  const row = rows.find((r) => +r.season === year);
  if (!row) return null;

  const birthYear = BIRTH_YEAR[key] ?? null;
  return {
    bref: key,
    season: year,
    team: row.team,
    pos: row.pos,
    age: estimateAge(row),
    ageEstimated: birthYear == null,
    gp: +row.gp || 0,
    mpg: +row.mpg || 0,
    ppg: +row.ppg || 0,
    rpg: +row.rpg || 0,
    apg: +row.apg || 0,
    spg: isRecorded(row, "spg") ? +row.spg || 0 : null,
    bpg: isRecorded(row, "bpg") ? +row.bpg || 0 : null,
    tpg: isRecorded(row, "tpg") ? +row.tpg || 0 : null,
    fg: +row.fg || 0,
    tp: +row.tp || 0,
    ft: +row.ft || 0,
    // null when the data cannot tell (career starts at the dataset's first
    // season, 1951, and may have begun earlier) — not a guess.
    isRookieSeason: isRookieSeason(row),
  };
}

/** Every season profile for the person, ascending. Unknown bref -> null. */
export function seasonLinesFor(bref) {
  const key = String(bref || "").toLowerCase();
  if (!key || !_indexed) return null;
  const rows = ROWS_BY_BREF.get(key);
  if (!rows || !rows.length) return null;
  return rows.map((r) => seasonProfileFor(key, r.season));
}
