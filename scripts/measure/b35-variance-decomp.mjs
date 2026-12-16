/**
 * B35 §41 measurement (READ-ONLY): where do the two ~2x-wide layers of
 * §40 come from? (i) single-game margin noise (sd ~21.7 vs external
 * benchmark ~12) and (ii) team quality outside top8 OVR (R2 0.34/0.45,
 * residual sd ~11 wins). No production code/parameter is changed; js/
 * is untouched. Every ablation mutates only this script's own copies
 * (team inputs before wrapTeam, or the script's own GameSim instance
 * fields), exactly as §32-§40 did.
 *
 * DATA HONESTY: the repo has NO real standings dataset. Real-NBA shapes
 * (margin sd ~12, diff/g sd ~4-5, win% sd ~0.13) are EXTERNAL
 * general-knowledge benchmarks, labelled as such wherever used. No
 * real historical record is asserted. "Rule-derived" = arithmetic /
 * regression / binomial algebra on measured inputs, labelled.
 *
 * Mechanism (read-only inspection, sim.js/season.js/coachStyle.js/
 * chemistry.js/gameplan.js):
 * - Quiet season sims never bench starters in a blowout: isGarbageTime
 *   is false in quiet sims unless sim.garbageTimeQuiet is opted in
 *   (Reborn only). The opt-in state is symmetric (both benches clear at
 *   a 20+ gap in Q4, back on at <=14, margin shifted +-6 by the coach
 *   garbageMargin dial) but the mass sub is only *called* for the CPU
 *   side in maybeCpuManage and for the you side under autoRotation.
 *   This script therefore drives its own GameSim instances step by
 *   step and calls the engine's own garbageTimeSubs(home/away)
 *   between steps for ALL paired variants (base included, where it is
 *   a no-op because garbageTimeQuiet is off), so the harness is
 *   constant and only the opt-in flag differs. No autoRotation side
 *   effects are introduced. Two garbage variants: "garbage" is the
 *   engine opt-in as-is (BOTH benches clear -- a decided game is
 *   decided for both sides); "garbage-lead" calls the same engine
 *   mass-sub only for the LEADING side (the live-game / real-NBA
 *   shape: the leader rests, the trailer keeps its starters), which
 *   the quiet opt-in does not offer directly -- script-side
 *   approximation, put-back refusal still follows the symmetric
 *   decided state.
 * - Pace: possession seconds = clamp(rand(8,20)/pace, 6, 24) with
 *   pace = tactic.pace (0.88-1.18) x realPaceFactor(roster) (0.85-1.25,
 *   from the roster's real FGA volume) x temp/comeback/chase terms.
 *   The you-side gameplan tempo is normal for CPU teams. "tempo-pin"
 *   copies each side's tactic with pace=1 (tactic id/effects kept) and
 *   presets _realPace=1; comeback (B4, down 10+ in 2nd half: pace up
 *   to +12%, more threes/hunting) and the late chase script (deficit
 *   <=9, Q4: pace boost + designated shooter) plus intentional fouls
 *   (deficit <=6, last 36s) are score-driven with no input switch and
 *   stay live in every variant -- they compress margins, so their
 *   presence cannot explain excess width; their magnitude is not
 *   isolated here (§38: intentional fouls are a small late-game term).
 * - Coach dials: coachStyleFor(coach) profile (null = neutral);
 *   stripping coach id/archetype on the script's copies neutralizes
 *   all dials incl. tempoLean/defenseAggression, keeping coach
 *   tactics/ability (§37 method).
 * - Directives: recommended player orders; neutral = balanced/auto/
 *   normal + ordersManual (§38 method).
 * - Chemistry: teamChemistry(onCourt) feeds make prob
 *   (x(1+(chem-50)*0.0007)), assist dice (0.45+chem*0.002), tov and
 *   personalityOnPlay. There is no off switch and chem is recomputed
 *   on every sub, so the season variant neutralizes its *inputs* on
 *   the script's copies: personality (ego/team/fiery=50), intangibles
 *   chemistryMagnet/leadership/ballNeed/offBall=50 (ballNeed/offBall
 *   also feed ball-sharing play factors -- combined effect, labelled),
 *   franchiseId made unique (kills the same-team +8). Residual chem
 *   variance from creator count, position fit, PG organization and
 *   guard passing stays (those are roster quality, not a chemistry
 *   dial); the script reports chem5 sd before/after so the reader can
 *   see how much of the chem spread was actually neutralized.
 *
 * Protocol:
 * Part 1 (paired games, 1996): the §37/§38/§40 150-matchup
 * construction x 4 game seeds = 600 games per variant; variants base /
 * garbage (garbageTimeQuiet on) / tempo-pin / garbage+tempo. Same
 * matchup construction seed and same game seed across variants
 * (paired). ANOVA across the 4 seeds splits margin variance into
 * between-matchup (expected-margin / quality) and within-matchup
 * (noise). Mirror games: each of the 29 teams vs itself, 12 seeds,
 * base + garbage -- true margin zero, so margin sd is pure noise.
 * Binomial floor [rule-derived] from measured attempt mix.
 * Part 2 (whole seasons 1995+1996 seed 1, §40 protocol): base /
 * coach-neutral / orders-neutral / chem-inputs-neutral, mutated on
 * st.teams copies before the season is played. Reports diff/g sd,
 * wins sd, margin distribution, top8->wins and top8->diff/g R2 and
 * residual sd, per-team deltas vs base, and (base only) candidate
 * COTY regressors' R2 for wins/diff.
 *
 * Usage: node scripts/measure/b35-variance-decomp.mjs
 * Deterministic: fixed seeds everywhere, no timings in the output.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { seasonToCard, overall, PLAYERS } from "../../js/data/players.js";
import { seededStream, hashSeed } from "../../js/core/seededRandom.js";
import { createSeason, buildCpuTeamForYear, simUserNextGame, standingsList } from "../../js/engine/season.js";
import { historicalSeason } from "../../js/data/historicalSeasons.js";
import { buildCareerSpanIndex } from "../../js/data/careerArc.js";
import { teamStrength } from "../../js/engine/awardsTeam.js";
import { GameSim, realPaceFactor } from "../../js/engine/sim.js";
import { teamChemistry } from "../../js/engine/chemistry.js";
import { coachStyleFor } from "../../js/data/coachStyle.js";
import { withRng } from "../../js/core/rng.js";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROWS = JSON.parse(readFileSync(join(HERE, "../../js/data/roster.json"), "utf8")).players;
buildCareerSpanIndex(ROWS);

const f1 = (x) => (Number.isFinite(x) ? x.toFixed(1) : "-");
const f2 = (x) => (Number.isFinite(x) ? x.toFixed(2) : "-");
const f3 = (x) => (Number.isFinite(x) ? x.toFixed(3) : "-");
const pct = (x) => (Number.isFinite(x) ? (100 * x).toFixed(1) + "%" : "-");
const mean = (a) => a.reduce((s, v) => s + v, 0) / a.length;
const variance = (a) => { const m = mean(a); return mean(a.map((v) => (v - m) ** 2)); };
const sd = (a) => Math.sqrt(variance(a));
function corr(xs, ys) {
  const mx = mean(xs), my = mean(ys);
  return mean(xs.map((x, i) => (x - mx) * (ys[i] - my))) / (sd(xs) * sd(ys));
}
function regress(xs, ys) {
  const mx = mean(xs), my = mean(ys);
  const b = mean(xs.map((x, i) => (x - mx) * (ys[i] - my))) / mean(xs.map((x) => (x - mx) ** 2));
  const a = my - b * mx;
  const resid = ys.map((y, i) => y - (a + b * xs[i]));
  return { a, b, r: corr(xs, ys), r2: corr(xs, ys) ** 2, residSd: sd(resid), resid };
}
/** OLS with intercept for a small design matrix; returns R2 + resid sd. */
function regressMulti(X, ys) {
  const n = ys.length, k = X[0].length + 1;
  const A = X.map((row) => [1, ...row]);
  const M = Array.from({ length: k }, (_, i) =>
    Array.from({ length: k + 1 }, (_, j) =>
      j < k ? A.reduce((s, r) => s + r[i] * r[j], 0) : A.reduce((s, r, t) => s + r[i] * ys[t], 0)));
  for (let c = 0; c < k; c++) {
    let piv = c;
    for (let r = c + 1; r < k; r++) if (Math.abs(M[r][c]) > Math.abs(M[piv][c])) piv = r;
    [M[c], M[piv]] = [M[piv], M[c]];
    for (let r = 0; r < k; r++) {
      if (r === c) continue;
      const f = M[r][c] / M[c][c];
      for (let j = c; j <= k; j++) M[r][j] -= f * M[c][j];
    }
  }
  const beta = M.map((row, i) => row[k] / row[i]);
  const resid = ys.map((y, t) => y - A[t].reduce((s, v, i) => s + v * beta[i], 0));
  return { beta, r2: 1 - variance(resid) / variance(ys), residSd: sd(resid) };
}

function installYear(year) {
  if (!PLAYERS.some((p) => p.season === year)) PLAYERS.push(...ROWS.filter((r) => r.season === year).map(seasonToCard));
}

// ================= Part 1: paired games, 1996 =================
const ABL_YEAR = 1996;
installYear(ABL_YEAR);
const metas = historicalSeason(ABL_YEAR).teams;
const matchups = [];
for (let r = 0; r < 10; r++) {
  for (let i = 0; i < metas.length; i += 2) {
    matchups.push([metas[(i + r) % metas.length], metas[(i + 1 + r) % metas.length]]);
  }
}
const SEEDS = [0, 1, 2, 3];

/** Drive a GameSim step by step (runFast equivalent) so the engine's
 *  own garbageTimeSubs can be called symmetrically between steps. */
function drive(sim, garbageMode = null) {
  sim._quiet = true;
  sim.running = true;
  sim.paused = false;
  let guard = 0;
  while (sim.running && guard++ < 8000) {
    sim.step();
    if (garbageMode === "lead") {
      const lead = sim.score.home >= sim.score.away ? sim.home : sim.away;
      sim.garbageTimeSubs(lead);
    } else {
      sim.garbageTimeSubs(sim.home);
      sim.garbageTimeSubs(sim.away);
    }
  }
  sim._quiet = false;
  return sim.snapshot(true);
}

function playPaired(metaA, metaB, mi, s, variant) {
  return withRng(seededStream(hashSeed(`b35var-build|${mi}`)), () => {
    const home = buildCpuTeamForYear(ABL_YEAR, metaA, new Set());
    const away = buildCpuTeamForYear(ABL_YEAR, metaB, new Set());
    const sim = new GameSim({
      home, away, youSide: "home", injuries: false, speed: 3,
      rng: seededStream(hashSeed(`b35var|${mi}|${s}`)),
      onEvent: () => {}, onTick: () => {}, onEnd: () => {},
    });
    if (variant.includes("garbage")) sim.garbageTimeQuiet = true;
    if (variant.includes("tempo")) {
      for (const side of [sim.home, sim.away]) {
        side.tactic = { ...side.tactic, pace: 1 };
        side._realPace = 1;
      }
    }
    const snap = drive(sim, variant === "garbage-lead" ? "lead" : null);
    const box = (side) => side.roster.reduce((acc, p) => {
      const st = p.stats || {};
      for (const k of ["fga", "fgm", "tpa", "tpm", "fta", "ftm", "tov", "oreb", "min"]) acc[k] += st[k] || 0;
      return acc;
    }, { fga: 0, fgm: 0, tpa: 0, tpm: 0, fta: 0, ftm: 0, tov: 0, oreb: 0, min: 0 });
    return {
      margin: snap.score.home - snap.score.away,
      hs: snap.score.home, as: snap.score.away,
      possH: sim.tally.home.poss, possA: sim.tally.away.poss,
      boxH: box(sim.home), boxA: box(sim.away),
      paceH: sim.home.tactic?.pace, paceA: sim.away.tactic?.pace,
      realPaceH: realPaceFactor(sim.home.roster), realPaceA: realPaceFactor(sim.away.roster),
      top8H: mean([...sim.home.roster].map((p) => overall(p)).sort((a, b) => b - a).slice(0, 8)),
      top8A: mean([...sim.away.roster].map((p) => overall(p)).sort((a, b) => b - a).slice(0, 8)),
    };
  });
}

console.log(`===== Part 1 · ${ABL_YEAR} paired games: ${matchups.length} matchups x ${SEEDS.length} seeds = ${matchups.length * SEEDS.length} games/variant (own copies only) =====`);
const paired = {};
for (const variant of ["base", "garbage", "garbage-lead", "tempo-pin", "garbage+tempo"]) {
  const rows = [];
  matchups.forEach(([a, b], mi) => { for (const s of SEEDS) rows.push({ mi, s, ...playPaired(a, b, mi, s, variant) }); });
  paired[variant] = rows;
  const m = rows.map((r) => r.margin);
  console.log(`${variant}: margin mean ${f2(mean(m))} sd ${f2(sd(m))} var ${f1(variance(m))} · mean |margin| ${f2(mean(m.map(Math.abs)))} · <=5 ${pct(m.filter((v) => Math.abs(v) <= 5).length / m.length)} · 20+ ${pct(m.filter((v) => Math.abs(v) >= 20).length / m.length)} · 30+ ${pct(m.filter((v) => Math.abs(v) >= 30).length / m.length)} · pts/team-game ${f1(mean(rows.map((r) => (r.hs + r.as) / 2)))} · tally poss/team-game ${f1(mean(rows.map((r) => (r.possH + r.possA) / 2)))} (sd of poss diff ${f1(sd(rows.map((r) => r.possH - r.possA)))})`);
}
// paired effects vs base
for (const variant of ["garbage", "garbage-lead", "tempo-pin", "garbage+tempo"]) {
  const b = paired.base, v = paired[variant];
  const eff = (fn) => {
    const d = v.map((r, i) => fn(r) - fn(b[i]));
    return `${f2(mean(d))}±${f2(sd(d) / Math.sqrt(d.length))}`;
  };
  const varDiff = variance(v.map((r) => r.margin)) - variance(b.map((r) => r.margin));
  const dSq = v.map((r, i) => r.margin ** 2 - b[i].margin ** 2);
  const seVar = sd(dSq) / Math.sqrt(dSq.length);
  console.log(`paired ${variant} - base (n=${b.length}): d|margin| ${eff((r) => Math.abs(r.margin))} pts · d(margin^2) ${eff((r) => r.margin ** 2)} · dVar ${f1(varDiff)}±~${f1(seVar)} [approx SE via paired margin^2] · d sd ${f2(sd(v.map((r) => r.margin)) - sd(b.map((r) => r.margin)))}±~${f2(seVar / (2 * sd(b.map((r) => r.margin))))} · d20+share ${eff((r) => (Math.abs(r.margin) >= 20 ? 1 : 0))} · d pts/team-game ${eff((r) => (r.hs + r.as) / 2)}`);
}
// ANOVA on base: between-matchup vs within-matchup variance
{
  const rows = paired.base;
  const byMi = matchups.map((_, mi) => rows.filter((r) => r.mi === mi).map((r) => r.margin));
  const means = byMi.map(mean);
  const withinVar = mean(byMi.map(variance));
  const betweenVar = variance(means) - withinVar / SEEDS.length;
  const totalVar = variance(rows.map((r) => r.margin));
  const structVar = betweenVar + withinVar;
  console.log(`[rule-derived ANOVA on base] raw margin var ${f1(totalVar)} (sd ${f2(Math.sqrt(totalVar))}); sampling-corrected structural var ${f1(structVar)} = between-matchup (expected-margin) var ${f1(betweenVar)} (sd ${f2(Math.sqrt(Math.max(0, betweenVar)))}, ${pct(betweenVar / structVar)} of structural var) + within-matchup noise var ${f1(withinVar)} (sd ${f2(Math.sqrt(withinVar))}, ${pct(withinVar / structVar)} of structural var)`);
  const gapReg = regress(rows.map((r) => r.top8H - r.top8A), rows.map((r) => r.margin));
  console.log(`  margin ~ top8 gap (paired sample): slope ${f2(gapReg.b)} pts/OVR · R2 ${f3(gapReg.r2)} · resid sd ${f2(gapReg.residSd)} · top8 gap sd ${f2(sd(rows.map((r) => r.top8H - r.top8A)))}`);
  const meanReg = regress(matchups.map((_, mi) => rows.find((r) => r.mi === mi).top8H - rows.find((r) => r.mi === mi).top8A), means);
  console.log(`  matchup-mean margin ~ top8 gap: slope ${f2(meanReg.b)} · R2 ${f3(meanReg.r2)} · resid sd ${f2(meanReg.residSd)} (expected-margin spread top8 does not capture, 4-seed means)`);
  console.log(`  pace inputs (base): tactic pace mean ${f3(mean(rows.flatMap((r) => [r.paceH, r.paceA])))} sd ${f3(sd(rows.flatMap((r) => [r.paceH, r.paceA])))} · realPaceFactor mean ${f3(mean(rows.flatMap((r) => [r.realPaceH, r.realPaceA])))} sd ${f3(sd(rows.flatMap((r) => [r.realPaceH, r.realPaceA])))}`);
  // binomial floor from measured attempt mix
  const agg = { fga: 0, fgm: 0, tpa: 0, tpm: 0, fta: 0, ftm: 0, tov: 0, oreb: 0 };
  let teamGames = 0;
  for (const r of rows) for (const bx of [r.boxH, r.boxA]) { teamGames++; for (const k of Object.keys(agg)) agg[k] += bx[k]; }
  const per = Object.fromEntries(Object.entries(agg).map(([k, v]) => [k, v / teamGames]));
  const n2 = per.fga - per.tpa, p2 = (per.fgm - per.tpm) / n2, p3 = per.tpm / per.tpa, pft = per.ftm / per.fta;
  const varPts = 4 * n2 * p2 * (1 - p2) + 9 * per.tpa * p3 * (1 - p3) + per.fta * pft * (1 - pft);
  console.log(`  attempt mix/team-game (base): FGA ${f1(per.fga)} (2PA ${f1(n2)} @ ${pct(p2)}, 3PA ${f1(per.tpa)} @ ${pct(p3)}) FTA ${f1(per.fta)} @ ${pct(pft)} TOV ${f1(per.tov)} ORB ${f1(per.oreb)}`);
  console.log(`  [rule-derived binomial floor] fixed attempts, independent shots: var(team pts) ${f1(varPts)} (sd ${f2(Math.sqrt(varPts))}) · var(margin) ${f1(2 * varPts)} (sd ${f2(Math.sqrt(2 * varPts))}) -- the shot-variance floor at this pace/mix; ignores attempt-count variance, and-one correlation, ORB continuation`);
  const teamPts = rows.flatMap((r) => [r.hs, r.as]);
  console.log(`  measured var(team pts) ${f1(variance(teamPts))} (sd ${f2(sd(teamPts))}) vs binomial floor ${f1(varPts)} · corr(home pts, away pts) ${f2(corr(rows.map((r) => r.hs), rows.map((r) => r.as)))}`);
}
// mirror games: pure noise
console.log(`\n===== Part 1b · mirror games (team vs itself, ${metas.length} teams x 12 seeds) =====`);
for (const variant of ["base", "garbage", "garbage-lead"]) {
  const rows = [];
  metas.forEach((meta, ti) => {
    for (let s = 0; s < 12; s++) {
      rows.push(withRng(seededStream(hashSeed(`b35var-mirror-build|${ti}`)), () => {
        // identical copies: each build restarts the same build stream, so coach/roster draws match exactly
        const home = withRng(seededStream(hashSeed(`b35var-mirror-build|${ti}`)), () => buildCpuTeamForYear(ABL_YEAR, meta, new Set()));
        const away = withRng(seededStream(hashSeed(`b35var-mirror-build|${ti}`)), () => buildCpuTeamForYear(ABL_YEAR, meta, new Set()));
        const sim = new GameSim({
          home, away, youSide: "home", injuries: false, speed: 3,
          rng: seededStream(hashSeed(`b35var-mirror|${ti}|${s}`)),
          onEvent: () => {}, onTick: () => {}, onEnd: () => {},
        });
        if (variant.includes("garbage")) sim.garbageTimeQuiet = true;
        const snap = drive(sim, variant === "garbage-lead" ? "lead" : null);
        return { margin: snap.score.home - snap.score.away, hs: snap.score.home, as: snap.score.away };
      }));
    }
  });
  const m = rows.map((r) => r.margin);
  console.log(`mirror ${variant} (n=${rows.length}): margin mean ${f2(mean(m))} sd ${f2(sd(m))} var ${f1(variance(m))} · mean |margin| ${f2(mean(m.map(Math.abs)))} · 20+ ${pct(m.filter((v) => Math.abs(v) >= 20).length / m.length)} · pts/team-game ${f1(mean(rows.map((r) => (r.hs + r.as) / 2)))}`);
  if (variant === "base") var mirrorBase = rows;
  else {
    const d = rows.map((r, i) => Math.abs(r.margin) - Math.abs(mirrorBase[i].margin));
    const dSq = rows.map((r, i) => r.margin ** 2 - mirrorBase[i].margin ** 2);
    console.log(`  paired ${variant} - base (mirror): d|margin| ${f2(mean(d))}±${f2(sd(d) / Math.sqrt(d.length))} · d(margin^2) ${f1(mean(dSq))}±${f1(sd(dSq) / Math.sqrt(dSq.length))} · d sd ${f2(sd(m) - sd(mirrorBase.map((r) => r.margin)))}`);
  }
}

// ================= Part 2: whole-season ablations =================
function chem5(players) {
  const top5 = [...players].sort((a, b) => overall(b) - overall(a)).slice(0, 5);
  return teamChemistry(top5);
}
function mutateSeason(st, variant) {
  for (const t of Object.values(st.teams)) {
    if (variant === "coach-neutral" && t.coach) {
      t.coach = { ...t.coach, id: "b35var-no-profile", archetype: undefined };
    }
    if (variant === "orders-neutral") {
      for (const p of t.players) {
        p.orders = { usage: "balanced", action: "auto", attack: "auto", hunt: "auto", aggression: "normal", defFocus: "auto" };
        p.ordersManual = true;
      }
    }
    if (variant === "chem-neutral") {
      t.players.forEach((p, i) => {
        p.personality = { ...(p.personality || {}), ego: 50, team: 50, fiery: 50 };
        p.intangibles = { ...(p.intangibles || {}), chemistryMagnet: 50, leadership: 50, ballNeed: 50, offBall: 50 };
        p.franchiseId = `b35var-unique-${t.teamId || t.name}-${i}`;
      });
    }
  }
}
function playSeason(year, seed, variant) {
  installYear(year);
  const real = Math.random;
  Math.random = seededStream(seed * 1000 + year);
  try {
    const hist = historicalSeason(year);
    const teamMeta = hist.teams[0];
    const userTeam = buildCpuTeamForYear(year, teamMeta, new Set());
    const st = createSeason({ userTeamId: teamMeta.id, userTeamName: teamMeta.name, userTeam, mode: "historical", year, seed });
    const chemBefore = Object.values(st.teams).map((t) => chem5(t.players));
    const dials = Object.values(st.teams).map((t) => coachStyleFor(t.coach)).filter(Boolean);
    mutateSeason(st, variant);
    const chemAfter = Object.values(st.teams).map((t) => chem5(t.players));
    let guard = 0;
    while (guard++ < 200 && simUserNextGame(st)) { /* whole league */ }
    return { st, chemBefore, chemAfter, dials };
  } finally {
    Math.random = real;
  }
}
function seasonTeams(st, year) {
  const standings = standingsList(st);
  const realById = new Map(ROWS.filter((r) => r.season === year).map((r) => [r.id, r]));
  return standings.map((t) => {
    const players = st.teams[t.id]?.players || [];
    const byOvr = [...players].sort((a, b) => overall(b) - overall(a));
    const ovrs = byOvr.map((c) => overall(c));
    const topMean = (n, fn) => mean(byOvr.slice(0, n).map(fn));
    const gp = t.w + t.l;
    const mpgW = byOvr.slice(0, 8).reduce((s, c) => s + (c.raw?.mpg || 0), 0);
    return {
      id: t.id, w: t.w, pct: t.pct, pfPg: t.pf / gp, diffPg: t.diff / gp,
      top8: teamStrength(st.teams[t.id]), top5: mean(ovrs.slice(0, 5)), top3: mean(ovrs.slice(0, 3)), best: ovrs[0],
      chem5: chem5(players),
      scoring8: topMean(8, (c) => c.scoring || 0), defense8: topMean(8, (c) => c.defense || 0),
      pass8: topMean(8, (c) => c.pass || 0), rebound8: topMean(8, (c) => c.rebound || 0),
      mpgWtdOvr8: mpgW ? byOvr.slice(0, 8).reduce((s, c) => s + overall(c) * (c.raw?.mpg || 0), 0) / mpgW : mean(ovrs.slice(0, 8)),
      realPpg8: players.map((c) => realById.get(c.id)).filter(Boolean).sort((a, b) => b.mpg - a.mpg).slice(0, 8).reduce((s, r) => s + r.ppg, 0),
    };
  });
}
function seasonMargins(st) {
  const out = [];
  for (const night of st.schedule) for (const g of night) {
    if (g.played && g.result) out.push(g.result.homeScore - g.result.awayScore);
  }
  return out;
}

console.log(`\n===== Part 2 · whole-season ablations (seed 1, mutate own st.teams copies before play) =====`);
for (const year of [1995, 1996]) {
  const runs = {};
  for (const variant of ["base", "coach-neutral", "orders-neutral", "chem-neutral"]) {
    const { st, chemBefore, chemAfter, dials } = playSeason(year, 1, variant);
    const teams = seasonTeams(st, year);
    const margins = seasonMargins(st);
    runs[variant] = { teams, margins };
    const wins = teams.map((t) => t.w);
    const regW = regress(teams.map((t) => t.top8), wins);
    const regD = regress(teams.map((t) => t.top8), teams.map((t) => t.diffPg));
    console.log(`${year} ${variant}: best ${Math.max(...wins)}W worst ${Math.min(...wins)}W · wins sd ${f2(sd(wins))} win% sd ${f3(sd(teams.map((t) => t.pct)))} · diff/g sd ${f2(sd(teams.map((t) => t.diffPg)))} range ${f1(Math.min(...teams.map((t) => t.diffPg)))}..${f1(Math.max(...teams.map((t) => t.diffPg)))} · pts/team-game ${f1(mean(teams.map((t) => t.pfPg)))}`);
    console.log(`  margins (n=${margins.length}): sd ${f2(sd(margins))} mean |margin| ${f2(mean(margins.map(Math.abs)))} 20+ ${pct(margins.filter((v) => Math.abs(v) >= 20).length / margins.length)}`);
    console.log(`  top8 (mean ${f1(mean(teams.map((t) => t.top8)))} sd ${f2(sd(teams.map((t) => t.top8)))}) -> wins: slope ${f2(regW.b)} R2 ${f2(regW.r2)} resid sd ${f2(regW.residSd)}W · top8 -> diff/g: slope ${f2(regD.b)} R2 ${f2(regD.r2)} resid sd ${f2(regD.residSd)}`);
    if (variant === "base") {
      console.log(`  chem5 (starting five = top5 OVR): mean ${f1(mean(chemBefore))} sd ${f2(sd(chemBefore))} range ${Math.min(...chemBefore)}..${Math.max(...chemBefore)} · coach profiles non-null ${dials.length}/${teams.length}` +
        (dials.length ? ` · dial sd: ` + ["coreLoad", "depth", "fatigueTolerance", "foulCaution", "rookieTrust", "garbageMargin", "tempoLean", "defenseAggression"].map((d) => `${d} ${f1(sd(dials.map((p) => p[d])))}`).join(" · ") : ""));
    }
    if (variant === "chem-neutral") {
      console.log(`  chem5 after input neutralization: mean ${f1(mean(chemAfter))} sd ${f2(sd(chemAfter))} range ${Math.min(...chemAfter)}..${Math.max(...chemAfter)} (before: sd ${f2(sd(chemBefore))})`);
    }
    if (variant !== "base") {
      const base = runs.base.teams;
      const dW = teams.map((t, i) => t.w - base[i].w);
      const dD = teams.map((t, i) => t.diffPg - base[i].diffPg);
      const regWb = regress(base.map((t) => t.top8), base.map((t) => t.w));
      console.log(`  vs base per-team: dWins mean ${f2(mean(dW))} sd ${f2(sd(dW))} range ${Math.min(...dW)}..${Math.max(...dW)} · dDiff/g sd ${f2(sd(dD))} · corr(variant top8-resid, base top8-resid) ${f2(corr(regW.resid, regWb.resid))} · biggest movers: ` +
        teams.map((t, i) => ({ id: t.id, d: dW[i] })).sort((a, b) => Math.abs(b.d) - Math.abs(a.d)).slice(0, 4).map((x) => `${x.id} ${x.d > 0 ? "+" : ""}${x.d}W`).join(" · "));
    }
  }
  // candidate COTY regressors on base
  const teams = runs.base.teams;
  console.log(`  [rule-derived] candidate strength regressors, ${year} base (n=${teams.length}):`);
  for (const [label, key] of [["top8 OVR (current COTY)", "top8"], ["top5 OVR", "top5"], ["top3 OVR", "top3"], ["best OVR", "best"],
      ["mpg-weighted OVR top8", "mpgWtdOvr8"], ["chem5", "chem5"], ["scoring8", "scoring8"], ["defense8", "defense8"],
      ["pass8", "pass8"], ["rebound8", "rebound8"], ["[proxy] real ppg sum top8-by-mpg", "realPpg8"]]) {
    const xs = teams.map((t) => t[key]);
    const rw = regress(xs, teams.map((t) => t.w));
    const rd = regress(xs, teams.map((t) => t.diffPg));
    console.log(`    ${label}: sd ${f2(sd(xs))} · wins R2 ${f2(rw.r2)} resid ${f2(rw.residSd)}W · diff/g R2 ${f2(rd.r2)} resid ${f2(rd.residSd)}`);
  }
  for (const [label, keys] of [["top8+chem5", ["top8", "chem5"]], ["top8+scoring8+defense8", ["top8", "scoring8", "defense8"]],
      ["top5+chem5+defense8", ["top5", "chem5", "defense8"]]]) {
    const X = teams.map((t) => keys.map((k) => t[k]));
    const rw = regressMulti(X, teams.map((t) => t.w));
    const rd = regressMulti(X, teams.map((t) => t.diffPg));
    console.log(`    ${label} [multi]: wins R2 ${f2(rw.r2)} resid ${f2(rw.residSd)}W · diff/g R2 ${f2(rd.r2)} resid ${f2(rd.residSd)}`);
  }
}

console.log(`\nnotes: external benchmarks (margin sd ~12, diff/g sd ~4-5, win% sd ~0.13) are general-knowledge shapes, not repo data; no real standings are asserted. Garbage variant = engine garbageTimeQuiet opt-in driven symmetrically by this script's step loop (both benches, Q4 20+ gap, exit <=14); tempo-pin pins tactic pace + realPaceFactor only (comeback/chase pace stays live). Chem-neutral neutralizes chemistry inputs (personality/intangibles/franchise) -- combined effect via ballNeed/offBall, residual chem variance remains (see chem5 sd before/after). Season variants remove a layer's between-team differences AND its noise together; read R2/residual/diff-sd jointly.`);
