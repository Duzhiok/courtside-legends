// B174: GameSim paired-season balance check — measure first, change nothing.
//
// The S0 measurement (scripts/measure/b174-chemistry-saturation.mjs,
// chemistry-design.md §9) evaluated the recalibration candidates OFFLINE on
// raw chemistry values only. Two things it explicitly left unmeasured:
//   (1) the ABSOLUTE impact of the base-shift candidates on league
//       scoring/assist baselines was never run as paired GameSim seasons
//       (only estimated from the S0 slope of ~+0.06 pts per chemistry point);
//   (2) bench-lineup chemistry was never measured (starters only).
// This script closes both gaps. The B174 fix itself still awaits the
// owner's decision — this is measurement only, production code untouched.
//
// QUESTION: if the cap moves (95 -> 100) and/or the base shifts (-5 / -10),
// how far do league PPG / assists / FG% / turnovers and team win totals
// move, on identical seasons?
//
// FOUR ARMS (same seeds, same schedule, same rosters; only chemistry.js:85
// differs — see the worktree procedure below):
//   baseline         cap 95 as-is:            clamp(Math.round(chem), 15, 95)
//   cap100           cap 95 -> 100:           clamp(Math.round(chem), 15, 100)
//   baseMinus10      base -10, cap 95:        clamp(Math.round(chem) - 10, 15, 95)
//   cap100baseMinus5 cap 100 + base -5:       clamp(Math.round(chem) - 5, 15, 100)
//
// METHOD (paired seasons): one season year (default 2022 — the S0's most
// saturated era: median raw 101, 28/31 teams at the cap, so the worst case
// for the balance impact), 30 teams, 1230 games per season, coaches on
// (the as-shipped game). Each arm runs SEEDS seasons (default 6) with seed
// strings `b174-balance-0..5`; the schedule seed and every game's seed are
// identical across arms, so arm-vs-baseline deltas are pure chemistry.
// Per team-game the box score is read from the finished GameSim snapshot
// (roster stats: pts/ast/fgm/fga/tov), never from a second clamp — sim.js
// reads off.chem continuously and there is no other 95 clamp.
// Single-season win deltas are chaos (B189): wins are reported as
// multi-seed means/sds only, never as a single season's swing.
//
// WORKTREE PROCEDURE (there is no injection point for chem in the engine,
// so each non-baseline arm runs in its own scratch worktree where ONLY
// js/engine/chemistry.js:85 changes; main is never touched):
//   git worktree add /tmp/b174-cap100 -b b174-cap100
//   cp scripts/measure/b174-gamesim-balance.mjs /tmp/b174-cap100/scripts/measure/
//   sed -i 's/clamp(Math.round(chem), 15, 95)/clamp(Math.round(chem), 15, 100)/' /tmp/b174-cap100/js/engine/chemistry.js
//   git -C /tmp/b174-cap100 diff --stat        # must show ONLY chemistry.js
//   cd /tmp/b174-cap100 && B174_OUT=/tmp/b174-gamesim-balance node scripts/measure/b174-gamesim-balance.mjs arm cap100 6 2022
//   git worktree remove --force /tmp/b174-cap100
// (baseMinus10: replace with `clamp(Math.round(chem) - 10, 15, 95)`;
//  cap100baseMinus5: replace with `clamp(Math.round(chem) - 5, 15, 100)`.
//  The baseline arm runs on main as-is. Never commit in a worktree.)
//
// BENCH CHEMISTRY (`bench` mode, main only): same replica approach as the
// S0 script — bench five = players ranked 6-10 by overall per team-season,
// raw values from a term-for-term replica of teamChemistry validated
// against the production export on uncapped lineups (abort on mismatch).
//
// Usage:
//   node scripts/measure/b174-gamesim-balance.mjs arm <arm> [seeds=6] [year=2022]
//   node scripts/measure/b174-gamesim-balance.mjs bench
//   node scripts/measure/b174-gamesim-balance.mjs aggregate [dir=/tmp/b174-gamesim-balance]
// Arm/bench results are written as JSON to $B174_OUT (default
// /tmp/b174-gamesim-balance); `aggregate` reads the four arm JSONs (+ bench
// if present) and prints the comparison, the slope cross-check and the
// final checksum. Deterministic: same args print the same output
// (checksums at the end); run the baseline arm twice and diff to confirm.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { overall, seasonToCard } from "../../js/data/players.js";
import { teamChemistry } from "../../js/engine/chemistry.js";
import { positionFitScore } from "../../js/data/franchises.js";
import { familyChemistryBonus } from "../../js/data/family.js";
import { ballSharingFit } from "../../js/data/intangibles.js";
import { activeDuoIds } from "../../js/data/skills.js";
import { leagueSchedule, simLeagueGame } from "../../js/reborn/league.js";
import { leagueLayout } from "../../js/reborn/franchises.js";
import { bestFive, rosterCards } from "../../js/reborn/rosters.js";

const ROWS = JSON.parse(readFileSync(new URL("../../js/data/roster.json", import.meta.url), "utf8")).players;
const OUT_DIR = process.env.B174_OUT || "/tmp/b174-gamesim-balance";
const ARMS = ["baseline", "cap100", "baseMinus10", "cap100baseMinus5"];
const SLOPE_S0 = 0.06; // pts per chemistry point, chemistry-design.md §9 (S0 part C)
const avg = (xs) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : 0);
const sd = (xs) => {
  const m = avg(xs);
  return Math.sqrt(avg(xs.map((x) => (x - m) ** 2)));
};
const pct = (sorted, q) => sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))];
const f1 = (v) => (Math.round(v * 10) / 10).toFixed(1);
const f2 = (v) => (Math.round(v * 100) / 100).toFixed(2);
const f3 = (v) => (Math.round(v * 1000) / 1000).toFixed(3);
const clampNum = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const countBy = (arr, fn) => {
  const o = {};
  for (const x of arr) {
    const k = fn(x);
    o[k] = (o[k] || 0) + 1;
  }
  return o;
};

// ---- Replica of teamChemistry (chemistry.js), minus the final clamp ------
// Copied verbatim from scripts/measure/b174-chemistry-saturation.mjs (S0);
// validated against the production export below on every uncapped lineup.
// Returns the ROUNDED raw value. Bench mode only.
function teamChemistryRaw(players, { primaryId = null } = {}) {
  if (!players.length) return 40;
  const egos = players.map((p) => p.personality?.ego ?? 50);
  const teams = players.map((p) => p.personality?.team ?? 50);
  const avgTeam = avg(teams);
  const egoClash = sd(egos);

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

  const effPos = (p) => p.playPos || p.pos;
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

// ---- One paired season under the current checkout's chemistry rule --------
function runSeason(year, seed) {
  const cardsOf = new Map();
  const cards = (id) => (cardsOf.has(id) ? cardsOf.get(id) : cardsOf.set(id, rosterCards(ROWS, id, year)).get(id));
  const { games } = leagueSchedule(seed, year);
  const wins = {};
  let pts = 0, ast = 0, fgm = 0, fga = 0, tov = 0, endChem = 0, teamGames = 0;
  for (const g of games) {
    const r = simLeagueGame({ cards, game: g, seed, year });
    const snap = r.sim.snapshot();
    for (const [side, score, opp] of [[snap.home, r.home, r.away], [snap.away, r.away, r.home]]) {
      for (const p of side.roster) {
        const s = p.stats || {};
        pts += s.pts || 0; ast += s.ast || 0; fgm += s.fgm || 0; fga += s.fga || 0; tov += s.tov || 0;
      }
      endChem += side.chem || 0;
      teamGames += 1;
      if (score > opp) wins[side.name] = (wins[side.name] || 0) + 1;
    }
  }
  return {
    seed, games: games.length, teamGames,
    ppg: pts / teamGames, apg: ast / teamGames,
    fgpct: fga ? fgm / fga : 0, tov: tov / teamGames,
    endChemMean: endChem / teamGames, wins,
  };
}

// ---- arm mode: N paired seasons under this checkout's chemistry rule ------
function runArm(arm, seeds, year) {
  if (!ARMS.includes(arm)) {
    console.log(`unknown arm "${arm}" (want one of ${ARMS.join(", ")})`);
    process.exitCode = 1;
    return;
  }
  // Starter chemistry under THIS checkout's rule (production teamChemistry,
  // so each worktree reports its own arm's levels — the slope denominator).
  // bestFive returns starter IDs (the game's own shape); map them back to
  // cards — passing bare IDs into teamChemistry would read all-default
  // personalities and silently report ~79 for every team.
  const starters = [];
  for (const id of leagueLayout(year).teamIds) {
    const teamCards = rosterCards(ROWS, id, year);
    const ids = new Set(bestFive(teamCards));
    const five = teamCards.filter((c) => ids.has(c.id));
    if (five.length >= 5) starters.push(teamChemistry(five));
  }
  const starterChem = { mean: avg(starters), atCap: starters.filter((c) => c >= (arm === "cap100" || arm === "cap100baseMinus5" ? 100 : 95)).length, n: starters.length };

  const perSeason = [];
  let checksum = 0;
  for (let k = 0; k < seeds; k += 1) {
    const s = runSeason(year, `b174-balance-${k}`);
    perSeason.push(s);
    checksum = (checksum + Math.round(s.ppg * 1000) * 7 + Math.round(s.apg * 1000) * 11 + Math.round(s.fgpct * 100000) * 13 + Math.round(s.tov * 1000) * 17 + Math.round(s.endChemMean * 100)) % 1000000007;
    for (const w of Object.values(s.wins)) checksum = (checksum + w * 19) % 1000000007;
    console.log(`seed ${k}: ${s.games} games, PPG ${f2(s.ppg)}, APG ${f2(s.apg)}, FG% ${f3(s.fgpct)}, TOV ${f2(s.tov)}, end-of-game on-court chem mean ${f1(s.endChemMean)}`);
  }
  const meanOf = (k) => avg(perSeason.map((s) => s[k]));
  const sdOf = (k) => sd(perSeason.map((s) => s[k]));
  const teamIds = leagueLayout(year).teamIds.slice().sort();
  const perTeamWinsMean = Object.fromEntries(teamIds.map((id) => [id, avg(perSeason.map((s) => s.wins[id] || 0))]));
  const perTeamWinsSd = Object.fromEntries(teamIds.map((id) => [id, sd(perSeason.map((s) => s.wins[id] || 0))]));
  const out = {
    arm, year, seeds, seedPrefix: "b174-balance", gamesPerSeason: perSeason[0].games,
    perSeason: perSeason.map((s) => ({ seed: s.seed, ppg: s.ppg, apg: s.apg, fgpct: s.fgpct, tov: s.tov, endChemMean: s.endChemMean, wins: s.wins })),
    means: { ppg: meanOf("ppg"), apg: meanOf("apg"), fgpct: meanOf("fgpct"), tov: meanOf("tov"), endChemMean: meanOf("endChemMean") },
    sds: { ppg: sdOf("ppg"), apg: sdOf("apg"), fgpct: sdOf("fgpct"), tov: sdOf("tov") },
    perTeamWinsMean, perTeamWinsSd,
    winsSpreadSd: sd(teamIds.map((id) => perTeamWinsMean[id])), // sd of mean wins across teams = parity
    starterChem, checksum,
  };
  mkdirSync(OUT_DIR, { recursive: true });
  writeFileSync(join(OUT_DIR, `${arm}.json`), JSON.stringify(out, null, 2));
  console.log(`---- arm ${arm}: ${seeds} paired seasons, ${year}, ${out.gamesPerSeason} games/season`);
  console.log(`  PPG ${f2(out.means.ppg)} (sd ${f2(out.sds.ppg)}), APG ${f2(out.means.apg)} (sd ${f2(out.sds.apg)}), FG% ${f3(out.means.fgpct)} (sd ${f3(out.sds.fgpct)}), TOV ${f2(out.means.tov)} (sd ${f2(out.sds.tov)})`);
  console.log(`  starter chem (production teamChemistry, this checkout): mean ${f1(starterChem.mean)}, at cap ${starterChem.atCap}/${starterChem.n}; end-of-game on-court chem mean ${f1(out.means.endChemMean)}`);
  console.log(`  wins: mean ${f1(avg(teamIds.map((id) => perTeamWinsMean[id])))} (41.0 by construction), sd across teams of mean wins ${f1(out.winsSpreadSd)}, mean per-team sd across seeds ${f1(avg(teamIds.map((id) => perTeamWinsSd[id])))}`);
  console.log(`  checksum ${checksum} (same args + same checkout => same checksum)`);
  return out;
}

// ---- bench mode: bench-five chemistry over all team-seasons (S0 replica) --
function runBench() {
  const startersOf = (code, y) =>
    ROWS.filter((r) => r.team === code && r.season === y).map(seasonToCard).sort((a, b) => overall(b) - overall(a));
  const teamsOf = (year) => [...new Set(ROWS.filter((r) => r.season === year).map((r) => r.team))].sort();
  const allYears = [...new Set(ROWS.map((r) => r.season))].sort((a, b) => a - b);
  const lineups = [];
  let skipped = 0;
  for (const year of allYears) {
    for (const code of teamsOf(year)) {
      const ranked = startersOf(code, year);
      if (ranked.length < 10) { skipped += 1; continue; }
      lineups.push({ year, code, five: ranked.slice(5, 10) });
    }
  }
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
  console.log(`---- bench fives (ranked 6-10 by overall): ${lineups.length} team-seasons, skipped ${skipped} short rosters (<10 cards)`);
  console.log(`  replica validation vs teamChemistry on uncapped lineups: ${mismatch} mismatches${mismatchDetail ? ` (first: ${JSON.stringify(mismatchDetail)})` : " — replica matches production exactly"}`);
  if (mismatch > 0) {
    console.log("  ABORT: replica drifted from production; numbers below are not trustworthy.");
    process.exitCode = 1;
    return;
  }
  const cs = capped.slice().sort((a, b) => a - b);
  const rs = raw.slice().sort((a, b) => a - b);
  const atCap = capped.filter((c) => c >= 95).length;
  console.log(`  capped chem: min ${cs[0]}, p10 ${pct(cs, 0.1)}, median ${pct(cs, 0.5)}, p90 ${pct(cs, 0.9)}, max ${cs[cs.length - 1]}; at the 95 cap: ${atCap}/${lineups.length} (${Math.round((atCap / lineups.length) * 100)}%)`);
  console.log(`  raw chem:    min ${rs[0]}, p10 ${pct(rs, 0.1)}, median ${pct(rs, 0.5)}, p90 ${pct(rs, 0.9)}, max ${rs[rs.length - 1]}; spread p90-p10 ${pct(rs, 0.9) - pct(rs, 0.1)} (capped: ${pct(cs, 0.9) - pct(cs, 0.1)})`);
  // Candidates, evaluated offline on the bench raw values (same set as S0).
  const cands = {
    "today (cap 95)": [raw.map((r) => clampNum(r, 15, 95)), 95],
    "cap 100": [raw.map((r) => clampNum(r, 15, 100)), 100],
    "base -10, cap 95": [raw.map((r) => clampNum(r - 10, 15, 95)), 95],
    "cap 100 + base -5": [raw.map((r) => clampNum(r - 5, 15, 100)), 100],
  };
  for (const [name, [xs, cap]] of Object.entries(cands)) {
    const s = xs.slice().sort((a, b) => a - b);
    console.log(`  ${name}: p10 ${pct(s, 0.1)}, median ${pct(s, 0.5)}, p90 ${pct(s, 0.9)}, spread p90-p10 ${pct(s, 0.9) - pct(s, 0.1)}, at cap ${xs.filter((x) => x >= cap).length}/${xs.length} (${Math.round((xs.filter((x) => x >= cap).length / xs.length) * 100)}%)`);
  }
  const gluePlus5 = raw.map((r) => clampNum(r + 5, 15, 95) - clampNum(r, 15, 95));
  console.log(`  glue +5 survival today (pre-cap): mean +${f1(avg(gluePlus5))} of 5 (fully survives ${gluePlus5.filter((d) => d >= 5).length}/${raw.length}, fully eaten ${gluePlus5.filter((d) => d === 0).length}/${raw.length})`);
  console.log(`  bench checksum ${checksum} (same args => same checksum)`);
  mkdirSync(OUT_DIR, { recursive: true });
  writeFileSync(join(OUT_DIR, "bench.json"), JSON.stringify({
    n: lineups.length, skipped, capped, raw,
    summary: {
      capped: { min: cs[0], p10: pct(cs, 0.1), median: pct(cs, 0.5), p90: pct(cs, 0.9), max: cs[cs.length - 1], atCap },
      raw: { min: rs[0], p10: pct(rs, 0.1), median: pct(rs, 0.5), p90: pct(rs, 0.9), max: rs[rs.length - 1] },
    },
    checksum,
  }));
  return checksum;
}

// ---- aggregate mode: compare the four arm JSONs (+ bench) ------------------
function runAggregate(dir) {
  const read = (name) => JSON.parse(readFileSync(join(dir, `${name}.json`), "utf8"));
  const base = read("baseline");
  const arms = ["baseline", ...ARMS.slice(1)].map(read);
  console.log(`---- paired-season comparison: ${base.seeds} seeds x ${base.gamesPerSeason} games, season ${base.year}, seed prefix ${base.seedPrefix}`);
  console.log("arm               PPG        APG       FG%        TOV      starterChem");
  for (const a of arms) {
    const d = (k) => a.means[k] - base.means[k];
    const sign = (v, digits = 2) => `${v >= 0 ? "+" : ""}${v.toFixed(digits)}`;
    console.log(`${a.arm.padEnd(18)} ${f2(a.means.ppg)} (${sign(d("ppg"))})  ${f2(a.means.apg)} (${sign(d("apg"))})  ${f3(a.means.fgpct)} (${sign(d("fgpct"), 3)})  ${f2(a.means.tov)} (${sign(d("tov"))})  ${f1(a.starterChem.mean)} (${sign(a.starterChem.mean - base.starterChem.mean, 1)})`);
  }
  console.log("---- wins (multi-seed means/sds only — a single season's win swing is chaos, B189)");
  for (const a of arms) {
    const ids = Object.keys(a.perTeamWinsMean);
    const meanAbsDelta = avg(ids.map((id) => Math.abs(a.perTeamWinsMean[id] - base.perTeamWinsMean[id])));
    const maxAbsDelta = Math.max(...ids.map((id) => Math.abs(a.perTeamWinsMean[id] - base.perTeamWinsMean[id])));
    console.log(`  ${a.arm.padEnd(18)} mean |per-team mean-win delta| vs baseline ${f2(meanAbsDelta)} wins, max ${f1(maxAbsDelta)}, sd of mean wins across teams ${f1(a.winsSpreadSd)} (baseline ${f1(base.winsSpreadSd)}), mean per-team sd across seeds ${f1(avg(ids.map((id) => a.perTeamWinsSd[id])))}`);
  }
  console.log(`---- slope cross-check (S0 estimate ~+${SLOPE_S0} pts per chemistry point, chemistry-design.md §9)`);
  console.log("  Two denominators, because the cap eats base shifts asymmetrically: starter chem is cap-compressed (a -10 base shift moves it only -4.5),");
  console.log("  while the on-court mix the game actually plays with (bench minutes included) moves by nearly the full shift. The end-of-game on-court");
  console.log("  chem is the honest denominator; starter chem is reported alongside so the gap is visible. An arm is RESOLVED only if |dPPG| clears");
  console.log("  twice the pooled seed sd of PPG — otherwise its slope is noise, not a measurement.");
  for (const a of arms.slice(1)) {
    const dChemStart = a.starterChem.mean - base.starterChem.mean;
    const dChemCourt = a.means.endChemMean - base.means.endChemMean;
    const dPpg = a.means.ppg - base.means.ppg;
    const slopeStart = dChemStart !== 0 ? dPpg / dChemStart : 0;
    const slopeCourt = dChemCourt !== 0 ? dPpg / dChemCourt : 0;
    const noise = 2 * Math.max(base.sds.ppg, a.sds.ppg);
    const resolved = Math.abs(dPpg) >= noise;
    const verdict = !resolved ? "UNRESOLVED (inside seed noise)" : (Math.abs(slopeCourt - SLOPE_S0) <= 0.05 ? "CONFIRMS (order of magnitude)" : "DIFFERS");
    console.log(`  ${a.arm}: dPPG ${dPpg >= 0 ? "+" : ""}${f2(dPpg)} (noise floor 2x sd = ${f2(noise)}); slope vs starter chem ${slopeStart >= 0 ? "+" : ""}${f3(slopeStart)} (dStarterChem ${dChemStart >= 0 ? "+" : ""}${f1(dChemStart)}); slope vs on-court chem ${slopeCourt >= 0 ? "+" : ""}${f3(slopeCourt)} (dOnCourtChem ${dChemCourt >= 0 ? "+" : ""}${f1(dChemCourt)}) — ${verdict}`);
  }
  let bench = null;
  try {
    bench = read("bench");
    const s = bench.summary;
    console.log(`---- bench fives (n=${bench.n}): capped median ${s.capped.median}, p10 ${s.capped.p10}, p90 ${s.capped.p90}, at 95 cap ${s.capped.atCap}/${bench.n} (${Math.round((s.capped.atCap / bench.n) * 100)}%); raw median ${s.raw.median}, p10 ${s.raw.p10}, p90 ${s.raw.p90}, max ${s.raw.max}`);
  } catch { console.log("---- bench: no bench.json in this dir (run `bench` mode first)"); }
  let finalChecksum = 0;
  for (const a of arms) finalChecksum = (finalChecksum + a.checksum) % 1000000007;
  if (bench) finalChecksum = (finalChecksum + bench.checksum) % 1000000007;
  console.log(`checksums: ${arms.map((a) => `${a.arm} ${a.checksum}`).join(" / ")}${bench ? ` / bench ${bench.checksum}` : ""}`);
  console.log(`final checksum ${finalChecksum} (same args + same checkouts => same checksum)`);
}

// ---- CLI -------------------------------------------------------------------
const mode = process.argv[2];
if (mode === "arm") runArm(process.argv[3], Number(process.argv[4] || 6), Number(process.argv[5] || 2022));
else if (mode === "bench") runBench();
else if (mode === "aggregate") runAggregate(process.argv[3] || OUT_DIR);
else {
  console.log("usage: node scripts/measure/b174-gamesim-balance.mjs arm <arm> [seeds=6] [year=2022] | bench | aggregate [dir]");
  process.exitCode = 1;
}
