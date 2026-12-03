// B174: team-chemistry saturation calibration — measure first, change nothing.
//
// The #11 S0 finding: 173 real team-seasons, starters' chemistry 85-95,
// median 95, 70% pinned at the 95 cap. Owner ruling: saturation is a
// standalone GameSim calibration task; #11 S2 (a +/-5 glue correction
// inside the cap) is DEFERRED until this is calibrated. This script
// answers, on real code and real rosters:
//
//   (A) How saturated is it, really — and how far above 95 does the
//       unclamped raw value go? (How much signal is the cap destroying?)
//   (B) What do the candidate recalibrations buy, evaluated OFFLINE on
//       the raw values — cap 95 -> 100, base shift -5 / -10, glue
//       headroom above the cap (glue applied post-clamp, ceiling 100),
//       and cap 100 + base -5? How much of a +/-5 glue correction
//       survives under each, and how much lineup-to-lineup spread is
//       restored?
//   (C) What is the restored spread worth on court, at the S0-measured
//       slope of ~+0.06 pts per chemistry point?
//
// The raw value is read with a replica of teamChemistry's arithmetic
// (js/engine/chemistry.js), built from the same exported pieces
// (ballSharingFit, positionFitScore, familyChemistryBonus,
// activeDuoIds) and the same term-by-term arithmetic. The replica is
// VALIDATED, not trusted: on every lineup whose production value is
// below the cap, replica must equal teamChemistry exactly — any
// mismatch aborts the run, so no number below comes from a drifted
// copy. Production code is untouched; no formula or cap changes here.
//
// Usage: node scripts/measure/b174-chemistry-saturation.mjs
// Deterministic: same args print the same totals (checksums at the end).
import { readFileSync } from "node:fs";
import { overall, seasonToCard } from "../../js/data/players.js";
import { teamChemistry } from "../../js/engine/chemistry.js";
import { positionFitScore } from "../../js/data/franchises.js";
import { familyChemistryBonus } from "../../js/data/family.js";
import { ballSharingFit } from "../../js/data/intangibles.js";
import { activeDuoIds } from "../../js/data/skills.js";

const ROWS = JSON.parse(readFileSync(new URL("../../js/data/roster.json", import.meta.url), "utf8")).players;
const avg = (xs) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : 0);
const std = (xs) => {
  const m = avg(xs);
  return Math.sqrt(avg(xs.map((x) => (x - m) ** 2)));
};
const countBy = (arr, fn) => {
  const o = {};
  for (const x of arr) {
    const k = fn(x);
    o[k] = (o[k] || 0) + 1;
  }
  return o;
};
const effPos = (p) => p.playPos || p.pos;
const pct = (sorted, q) => sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))];
const f1 = (v) => (Math.round(v * 10) / 10).toFixed(1);
const clampNum = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

// ---- Replica of teamChemistry (chemistry.js), minus the final clamp ------
// Term-for-term identical arithmetic; validated against the real export
// below on every uncapped lineup. Returns the ROUNDED raw value.
function teamChemistryRaw(players, { primaryId = null } = {}) {
  if (!players.length) return 40;
  const egos = players.map((p) => p.personality?.ego ?? 50);
  const teams = players.map((p) => p.personality?.team ?? 50);
  const avgTeam = avg(teams);
  const egoClash = std(egos);

  let chem = 45 + avgTeam * 0.35 - egoClash * 0.45;
  const creators = players.filter((p) =>
    ["iso_scorer", "iso_creator", "mamba", "creator", "engine", "goat"].includes(p.archetype)
  ).length;
  if (creators >= 3) chem -= 12;
  if (creators >= 4) chem -= 10;

  const ball = ballSharingFit(players, { primaryId });
  chem += ball.chemDelta;

  const teamsCount = countBy(players, (p) => p.franchiseId || p.team);
  const maxSame = Math.max(...Object.values(teamsCount));
  if (maxSame >= 3) chem += 8;

  const eras = players.map((p) => Math.floor((p.season || 2000) / 10));
  const eraCount = countBy(eras, (x) => x);
  if (Math.max(...Object.values(eraCount)) >= 3) chem += 5;

  const fiery = avg(players.map((p) => p.personality?.fiery ?? 50));
  if (fiery > 70 && avgTeam < 60) chem -= 8;

  const magnets = avg(players.map((p) => p.intangibles?.chemistryMagnet ?? 50));
  chem += (magnets - 50) * 0.22;
  const leaders = avg(players.map((p) => p.intangibles?.leadership ?? 50));
  chem += (leaders - 50) * 0.1;

  const posFit = avg(players.map((p) => positionFitScore(p.pos, p.playPos || p.pos, p)));
  chem += (posFit - 80) * 0.15;

  const point = players.find((p) => effPos(p) === "PG") || players.find((p) => effPos(p) === "SG");
  const pointOrg = point ? Math.max(point.pass || 0, (point.raw?.apg || 0) * 8) : 0;
  if (point && pointOrg >= 72) {
    chem += 3 + Math.min(5, Math.round((pointOrg - 72) * 0.2));
    chem += ((point.intangibles?.chemistryMagnet ?? 50) - 50) * 0.08;
  }
  const guards = players.filter((p) => ["PG", "SG"].includes(effPos(p)));
  if (guards.length >= 2) {
    const passAvg = avg(guards.map((p) => p.pass || 50));
    if (passAvg >= 70) chem += 4;
    else if (passAvg < 55) chem -= 3;
  }

  const duos = activeDuoIds(players);
  if (duos.length) chem += Math.min(14, 5 + duos.length * 3);

  chem += familyChemistryBonus(players);

  return Math.round(chem);
}

const startersOf = (code, year) =>
  ROWS.filter((r) => r.team === code && r.season === year)
    .map(seasonToCard)
    .sort((a, b) => overall(b) - overall(a))
    .slice(0, 5);
const teamsOf = (year) => [...new Set(ROWS.filter((r) => r.season === year).map((r) => r.team))].sort();
const allYears = () => [...new Set(ROWS.map((r) => r.season))].sort((a, b) => a - b);

function collectLineups(years) {
  const lineups = [];
  let skipped = 0;
  for (const year of years) {
    for (const code of teamsOf(year)) {
      const five = startersOf(code, year);
      if (five.length < 5) { skipped += 1; continue; }
      lineups.push({ year, code, five });
    }
  }
  return { lineups, skipped };
}

// ---- Validation + measurement over one lineup set -------------------------
function measure(lineups, label) {
  let mismatch = 0;
  let mismatchDetail = null;
  const capped = [];
  const raw = [];
  let checksum = 0;
  for (const { five } of lineups) {
    const c = teamChemistry(five);
    const r = teamChemistryRaw(five);
    capped.push(c);
    raw.push(r);
    checksum = (checksum + c * 7 + r * 13) % 1000000007;
    if (c < 95 && c > 15 && c !== r) {
      mismatch += 1;
      if (!mismatchDetail) mismatchDetail = { capped: c, raw: r };
    }
    if (c >= 95 && r < 95) {
      mismatch += 1;
      if (!mismatchDetail) mismatchDetail = { capped: c, raw: r, note: "capped but raw below cap" };
    }
  }
  const cs = capped.slice().sort((a, b) => a - b);
  const rs = raw.slice().sort((a, b) => a - b);
  const atCap = capped.filter((c) => c >= 95).length;
  const buckets = {
    rawLE95: raw.filter((r) => r <= 95).length,
    raw96_100: raw.filter((r) => r >= 96 && r <= 100).length,
    raw101_105: raw.filter((r) => r >= 101 && r <= 105).length,
    rawGT105: raw.filter((r) => r > 105).length,
  };
  console.log(`---- ${label}: ${lineups.length} team-seasons`);
  console.log(`  replica validation vs teamChemistry on uncapped lineups: ${mismatch} mismatches${mismatchDetail ? ` (first: ${JSON.stringify(mismatchDetail)})` : " — replica matches production exactly"}`);
  if (mismatch > 0) {
    console.log("  ABORT: replica drifted from production; numbers below are not trustworthy.");
    process.exitCode = 1;
    return null;
  }
  console.log(`  capped chem: min ${cs[0]}, p10 ${pct(cs, 0.1)}, median ${pct(cs, 0.5)}, p90 ${pct(cs, 0.9)}, max ${cs[cs.length - 1]}; at the 95 cap: ${atCap}/${lineups.length} (${Math.round((atCap / lineups.length) * 100)}%)`);
  console.log(`  raw chem:    min ${rs[0]}, p10 ${pct(rs, 0.1)}, median ${pct(rs, 0.5)}, p90 ${pct(rs, 0.9)}, max ${rs[rs.length - 1]}; spread p90-p10 ${pct(rs, 0.9) - pct(rs, 0.1)} (capped: ${pct(cs, 0.9) - pct(cs, 0.1)})`);
  console.log(`  raw buckets: <=95: ${buckets.rawLE95}, 96-100: ${buckets.raw96_100}, 101-105: ${buckets.raw101_105}, >105: ${buckets.rawGT105} — raw above the cap: ${lineups.length - buckets.rawLE95}/${lineups.length} (${Math.round(((lineups.length - buckets.rawLE95) / lineups.length) * 100)}%)`);
  return { capped, raw, checksum };
}

// ---- Candidates, evaluated offline on the raw values ----------------------
function evaluateCandidates(raw, label) {
  const SLOPE = 0.06; // pts per chemistry point, chemistry-design.md §2 (S0 part C)
  const cappedNow = raw.map((r) => clampNum(r, 15, 95));
  const spread = (xs, cap) => {
    const s = xs.slice().sort((a, b) => a - b);
    return { p10: pct(s, 0.1), median: pct(s, 0.5), p90: pct(s, 0.9), atCap: xs.filter((x) => x >= cap).length, spread: pct(s, 0.9) - pct(s, 0.1) };
  };
  // Glue survival: how much of a +/-5 glue correction reaches the game.
  const glueSurvival = (apply) => {
    const deltas = raw.map((r) => apply(r) - clampNum(r, 15, 95));
    return { mean: avg(deltas), full: deltas.filter((d) => Math.abs(d) >= 5).length, zero: deltas.filter((d) => d === 0).length };
  };
  const todayPlus5 = glueSurvival((r) => clampNum(r + 5, 15, 95)); // S2-as-designed: glue inside the cap
  const headroomPlus5 = glueSurvival((r) => Math.min(100, clampNum(r, 15, 95) + 5)); // glue above the cap, ceiling 100
  const headroomMinus5 = glueSurvival((r) => Math.max(15, clampNum(r, 15, 95) - 5)); // negative glue is never eaten by the top cap
  const cands = {
    "today (cap 95)": [cappedNow, 95],
    "cap 100": [raw.map((r) => clampNum(r, 15, 100)), 100],
    "base -5, cap 95": [raw.map((r) => clampNum(r - 5, 15, 95)), 95],
    "base -10, cap 95": [raw.map((r) => clampNum(r - 10, 15, 95)), 95],
    "cap 100 + base -5": [raw.map((r) => clampNum(r - 5, 15, 100)), 100],
  };
  console.log(`---- candidates (${label}, n=${raw.length}; on-court value at S0 slope +${SLOPE} pts/chem point)`);
  let checksum = 0;
  for (const [name, [xs, cap]] of Object.entries(cands)) {
    const s = spread(xs, cap);
    checksum = (checksum + xs.reduce((t, x) => t + x, 0)) % 1000000007;
    console.log(`  ${name}: p10 ${s.p10}, median ${s.median}, p90 ${s.p90}, spread p90-p10 ${s.spread} (~${f1(s.spread * SLOPE)} pts/game between a p10 and a p90 lineup), at cap ${s.atCap}/${xs.length} (${Math.round((s.atCap / xs.length) * 100)}%)`);
  }
  console.log(`  glue +5 survival today (pre-cap, the deferred S2 shape): mean +${f1(todayPlus5.mean)} of 5 (fully survives ${todayPlus5.full}/${raw.length}, fully eaten ${todayPlus5.zero}/${raw.length})`);
  console.log(`  glue +5 survival with headroom (post-clamp, ceiling 100): mean +${f1(headroomPlus5.mean)} of 5 (fully survives ${headroomPlus5.full}/${raw.length}, fully eaten ${headroomPlus5.zero}/${raw.length})`);
  console.log(`  glue -5 survival (either shape): mean ${f1(headroomMinus5.mean)} of -5 (fully survives ${headroomMinus5.full}/${raw.length}, fully eaten ${headroomMinus5.zero}/${raw.length}) — the cap only ever eats positive glue`);
  return checksum;
}

// ---- A: S0's six eras (reproduction) + all seasons (breadth) --------------
const S0_YEARS = [1986, 1996, 2001, 2008, 2014, 2022];
const { lineups: sixEra, skipped: skipped6 } = collectLineups(S0_YEARS);
const m6 = measure(sixEra, `A1 six eras ${S0_YEARS.join(", ")} (S0-A reproduction, skipped ${skipped6} short lineups)`);
if (!m6) process.exit(1);
for (const year of S0_YEARS) {
  const ys = sixEra.filter((l) => l.year === year);
  const raws = ys.map((l) => teamChemistryRaw(l.five)).sort((a, b) => a - b);
  const caps = ys.map((l) => teamChemistry(l.five));
  console.log(`  ${year}: n=${ys.length} raw median ${pct(raws, 0.5)} max ${raws[raws.length - 1]}, capped at 95: ${caps.filter((c) => c >= 95).length}`);
}
const { lineups: all, skipped: skippedAll } = collectLineups(allYears());
const mAll = measure(all, `A2 all seasons 1951-2025 (skipped ${skippedAll} short lineups)`);
if (!mAll) process.exit(1);

// ---- B/C: candidates on the all-seasons raw values -------------------------
const checksumB = evaluateCandidates(mAll.raw, "all seasons");
console.log(`checksum A-six ${(m6.checksum)} checksum A-all ${mAll.checksum} checksum B ${checksumB} (same args => same checksums)`);
console.log("Note: sim.js reads off.chem continuously (steal -0.00025/pt, TOV -0.0003/pt, assist rate +0.002/pt, shot quality +(chem-50)*0.001, FG% x1+(chem-50)*0.0007) — a cap raise flows through all five with no second 95 clamp; talk() already bumps chem +3 clamped to 100, so in-game chem above 95 already exists today.");
