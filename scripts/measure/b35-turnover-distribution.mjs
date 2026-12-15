/**
 * B35 §36 measurement (READ-ONLY): per-player turnover distribution, sim vs real.
 *
 * Usage (§32), rebound (§33), assist (§34) and steal/block (§35) channels were
 * measured; §35 gave only a team-level turnover sanity line (sim 13.7/12.9 vs
 * real 14.6/14.1 per game, 0.94/0.92x) and left the personal distribution
 * unmeasured. This script only measures and locates layers. No production
 * code/parameter is changed.
 *
 * Mechanism being measured (read-only code inspection, sim.js + skills.js +
 * ratings2k.js + players.js): EVERY turnover is charged to the current ball
 * handler (`baller.stats.tov`, three sites in sim.js, no other writer). The
 * organizer who kicked the ball out is NOT at risk -- the receiver is; a
 * re-pass after the rolls carries no turnover risk that possession. Three
 * sources, rolled in order once per possession, before the shot:
 *   1. charge: skillChargeChance(defender) (charge_taker 0.035 /
 *      stopper_3d 0.012) x (1 + defPress*0.4);
 *   2. steal: stlChance = STEAL_BASE 0.023 + defender.steal*0.00055
 *      + (100-baller.pass)*0.0005 + fatigue/chem/tactic/defPress terms
 *      + defFocus flat +0.018/+0.028 + skillStealBonus (§35);
 *   3. unforced: tovChance = max(0.012, (UNFORCED_TOV_BASE 0.042
 *      + (100-baller.pass)*0.0009 + fatigue*0.06 - chem*0.0003
 *      - (composure-50)*0.00035 + forcedHunt hunt*0.035
 *      + skillTunnelVisionTov + skillPassCareTov (clean_dime -0.028 ...)
 *      + bigHandlerTov ((100-handle)*0.0004, C/PF handling it himself,
 *      no kick-out/putback) + skillDefenderTovBonus (death_wrap +0.062 ...))
 *      x tempoTov x turnoverHabit(baller)); 12% of hits are negated by a
 *      loose-ball foul (possession kept, no tov).
 *   turnoverHabit (exported): (real TO36 / 2.2)^0.5 clipped to [0.75, 1.35],
 *   only when raw.mpg >= 12 -- the unforced roll is ALREADY anchored to the
 *   player's real per-36 turnover rate (code comment: before it, sim-vs-real
 *   TO36 correlation was 0.14). The steal roll is not habit-anchored; it
 *   prices the defender (steal/orders/skills) and the handler's pass.
 *   Exposure (who is baller at all) is pickBallHandler / kickToTeammate --
 *   the §32 touch-weight layer (scoring/pass/iq, orders, shotAppetite,
 *   BIG_INITIATION for bigs).
 *   Attribute anchoring: pass = 30 + apg*5.6 - tpg*3.4 + min(astTo,3.5)*4.5
 *   + tier bonuses, softCap 93-98, clamp [20,98] (ratings2k.js) -- real tpg
 *   enters pass directly; handle = posBase (PG72..C26) + (pass-50)*0.5
 *   + (speed-50)*0.22 +- style/height terms (players.js deriveSubAttributes).
 * So the layers are: (a) level = possessions x (charge + steal + unforced
 * rolls), (b) allocation = exposure (touch weights) x per-touch chance
 * (pass slope, habit anchor, defender pressure), (c) attribute anchoring.
 *
 * Steal vs non-steal split: the box score carries no per-player split, and
 * runFast is quiet (emit suppressed), so WHO was stripped is not observable
 * read-only. The AGGREGATE split is exact by accounting identity -- every
 * steal credits exactly one opponent tov, so steal-TOV = opponent stl total
 * and non-steal TOV = tov - stl. Charge vs unforced inside non-steal is not
 * separable from the box (charge needs a charge_taker/stopper_3d defender).
 * Real side: roster.json spg/tpg give the same aggregate split.
 *
 * Part 1 (whole seasons, same protocol as §32-§35): 1995+1996, seed 1, via
 * createSeason + simUserNextGame with Math.random seeded. Real comparison =
 * roster.json rows for the same player-season (tpg/spg/apg/fga/mpg/gp --
 * rounded per-game rates, labelled). Concentration on the SAME player pool
 * both sides (sim 12-man rosters matched to real rows, gp>=20), full-real-
 * roster reference alongside:
 *   - team tov/game level, steal/non-steal split, top-1/top-2 share, Gini
 *     of per-game and per-36 (rotation mpg>=10 both sides);
 *   - TO36 distribution (mean/sd/percentiles), sim-vs-real Spearman, named
 *     high-TOV men, inflated/starved extremes, thirds by real TO36;
 *   - Spearman vs pass/handle/iq/scoring/OVR/habit, sim vs real; position
 *     means; bins by pass rating and by real TO36;
 *   - exposure check: tov per FGA and AST/TO, sim vs real (dist pool);
 *   - minutes vs per-minute counterfactual top-1 shares + Shapley split --
 *     RULE-DERIVED arithmetic on measured inputs, labelled.
 *
 * Part 2 (mechanism ablation, 1996, paired seeds): 150 games, same matchups
 * and seeds per variant, mutating only this script's own team copies:
 *   base               untouched
 *   pass-neutral       pass = 60 for all (pass feeds pickBallHandler,
 *                      kick-out, both tov rolls -- combined, labelled)
 *   habit-off          raw.tpg reset so real TO36 = 2.2 (habit = 1 for all;
 *                      pass rating already derived, untouched -- the
 *                      cleanest single-lever variant here)
 *   habit-strong       scratch proxy for exponent 1.0 instead of 0.5: raw.tpg
 *                      reset so the engine's sqrt returns habit^2 (clip
 *                      [0.75,1.35] still applies -- labelled proxy)
 *   orders-neutral     balanced/normal/auto + manual (kills defFocus steal
 *                      bonuses and moves touch allocation -- combined)
 *   steal-neutral      defender steal = 50 for all (steal-TOV slope; also
 *                      pickDefender weight at 0.25x -- combined, labelled)
 *   def-skills-off     strips death_wrap/sticky_wrap/lockdown/stopper_3d/
 *                      thief/glove/charge_taker (wrap tov bonus + charge +
 *                      steal bonus -- combined, labelled)
 *   pass-skills-off    strips clean_dime/blind_pass/floor_commander/
 *                      dime_dropper/second_unit_engine/lone_wolf (pass-care
 *                      discount + tunnel-vision tax; kick mults too --
 *                      combined, labelled)
 *   handle-neutral     handle = 50 for all (bigHandler tax reads handle;
 *                      handle is read elsewhere too -- combined, labelled)
 * What cannot be isolated read-only: STEAL_BASE / UNFORCED_TOV_BASE, the pass
 * slopes, the habit exponent/clip, the 12% loose-ball negation and
 * pickBallHandler's weight shape live inside sim.js with no input switch
 * (pickBallHandler is not exported); formula shapes are shown analytically
 * instead (Part 3, RULE-DERIVED; turnoverHabit IS exported and evaluated
 * directly).
 *
 * Usage: node scripts/measure/b35-turnover-distribution.mjs [years=1995,1996] [seed=1]
 * Deterministic: fixed seeds everywhere, no timings in the output.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { seasonToCard, overall, PLAYERS } from "../../js/data/players.js";
import { seededStream, hashSeed } from "../../js/core/seededRandom.js";
import { createSeason, buildCpuTeamForYear, simUserNextGame } from "../../js/engine/season.js";
import { historicalSeason } from "../../js/data/historicalSeasons.js";
import { buildCareerSpanIndex } from "../../js/data/careerArc.js";
import { GameSim, turnoverHabit } from "../../js/engine/sim.js";
import { withRng } from "../../js/core/rng.js";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROWS = JSON.parse(readFileSync(join(HERE, "../../js/data/roster.json"), "utf8")).players;
buildCareerSpanIndex(ROWS);
const YEARS = (process.argv[2] || "1995,1996").split(",").map(Number);
const SEED = Number(process.argv[3] || 1);

const sum = (a, f = (x) => x) => a.reduce((s, x) => s + f(x), 0);
const mean = (a) => (a.length ? sum(a) / a.length : NaN);
const sd = (a) => { const m = mean(a); return a.length ? Math.sqrt(mean(a.map((x) => (x - m) ** 2))) : NaN; };
const f1 = (x) => (Number.isFinite(x) ? x.toFixed(1) : "-");
const f2 = (x) => (Number.isFinite(x) ? x.toFixed(2) : "-");
const pct = (x) => (Number.isFinite(x) ? (100 * x).toFixed(1) + "%" : "-");
function quantile(sorted, q) {
  if (!sorted.length) return NaN;
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos), hi = Math.ceil(pos);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}
function ranks(a) { const idx = a.map((v, i) => [v, i]).sort((x, y) => x[0] - y[0]); const r = new Array(a.length); idx.forEach(([, i], k) => { r[i] = k; }); return r; }
function pearson(x, y) { const n = x.length, mx = mean(x), my = mean(y); let sxy = 0, sxx = 0, syy = 0; for (let i = 0; i < n; i++) { sxy += (x[i] - mx) * (y[i] - my); sxx += (x[i] - mx) ** 2; syy += (y[i] - my) ** 2; } return sxy / Math.sqrt(sxx * syy); }
const spearman = (x, y) => pearson(ranks(x), ranks(y));
function gini(values) {
  const v = values.filter((x) => Number.isFinite(x) && x >= 0).sort((a, b) => a - b);
  const n = v.length, total = sum(v);
  if (!n || total <= 0) return NaN;
  let cum = 0;
  for (let i = 0; i < n; i++) cum += (i + 1) * v[i];
  return (2 * cum) / (n * total) - (n + 1) / n;
}
const topShares = (values) => {
  const v = [...values].sort((a, b) => b - a);
  const total = sum(v);
  return { top1: total ? v[0] / total : NaN, top2: total ? (v[0] + (v[1] || 0)) / total : NaN };
};

function installYear(year) {
  if (!PLAYERS.some((p) => p.season === year)) PLAYERS.push(...ROWS.filter((r) => r.season === year).map(seasonToCard));
}
function playSeason(year, seed) {
  installYear(year);
  const real = Math.random;
  Math.random = seededStream(seed * 1000 + year);
  try {
    const hist = historicalSeason(year);
    const teamMeta = hist.teams[0];
    const userTeam = buildCpuTeamForYear(year, teamMeta, new Set());
    const st = createSeason({ userTeamId: teamMeta.id, userTeamName: teamMeta.name, userTeam, mode: "historical", year, seed });
    let guard = 0;
    while (guard++ < 200 && simUserNextGame(st)) { /* whole league */ }
    return st;
  } finally {
    Math.random = real;
  }
}

const POS = ["PG", "SG", "SF", "PF", "C"];
const NAMED = ["Jason Kidd", "John Stockton", "Gary Payton", "Michael Jordan", "Scottie Pippen", "Karl Malone", "Shaquille O'Neal", "Hakeem Olajuwon"];
const DEF_SKILLS = ["death_wrap", "sticky_wrap", "lockdown", "stopper_3d", "thief", "glove", "charge_taker"];
const PASS_SKILLS = ["clean_dime", "blind_pass", "floor_commander", "dime_dropper", "second_unit_engine", "lone_wolf"];
const attrOf = (c) => `pass ${c?.pass} handle ${c?.handle} iq ${c?.iq} habit ${f2(turnoverHabit(c))}`;

for (const year of YEARS) {
  const st = playSeason(year, SEED);
  const realById = new Map(ROWS.filter((r) => r.season === year).map((r) => [r.id, r]));
  const cardById = new Map(PLAYERS.filter((p) => p.season === year).map((p) => [p.id, p]));
  const base = [];
  for (const row of Object.values(st.playerSeason)) {
    const real = realById.get(row.playerId);
    if (!real || row.stats.gp < 20 || real.gp < 20) continue;
    base.push({
      id: row.playerId, name: row.name, team: row.teamId, pos: cardById.get(row.playerId)?.pos || real.pos,
      card: cardById.get(row.playerId), real, stats: row.stats,
      simGp: row.stats.gp, simMpg: row.stats.min / row.stats.gp,
      realGp: real.gp, realMpg: real.mpg,
    });
  }
  const players = base.map((p) => {
    const simTot = p.stats.tov;
    const simPg = simTot / p.simGp;
    const realPg = p.real.tpg;
    return {
      ...p, simTot, simPg, realPg, realTot: realPg * p.realGp,
      sim36: p.simMpg > 0 ? (simPg / p.simMpg) * 36 : 0,
      real36: p.realMpg > 0 ? (realPg / p.realMpg) * 36 : 0,
    };
  });
  const byTeam = new Map();
  for (const p of players) byTeam.set(p.team, [...(byTeam.get(p.team) || []), p]);
  const teams = [...byTeam.entries()].filter(([, ps]) => ps.length >= 8);
  console.log(`\n===== Part 1 · ${year} whole season, seed ${SEED} · matched pool ${base.length} players · ${teams.length} teams =====`);

  const conc = { sim: [], real: [] };
  const ginis = { simGame: [], realGame: [], sim36: [], real36: [] };
  const lvl = { sim: [], real: [], simStl: [], realStl: [], simFga: [], realFga: [] };
  for (const [, ps] of teams) {
    conc.sim.push(topShares(ps.map((p) => p.simTot)));
    conc.real.push(topShares(ps.map((p) => p.realTot)));
    const rot = ps.filter((p) => p.simMpg >= 10 && p.realMpg >= 10);
    ginis.simGame.push(gini(rot.map((p) => p.simPg)));
    ginis.realGame.push(gini(rot.map((p) => p.realPg)));
    ginis.sim36.push(gini(rot.map((p) => p.sim36)));
    ginis.real36.push(gini(rot.map((p) => p.real36)));
    lvl.sim.push(sum(ps, (p) => p.simTot) / Math.max(...ps.map((p) => p.simGp)));
    lvl.real.push(sum(ps, (p) => p.realTot) / Math.max(...ps.map((p) => p.realGp)));
    lvl.simStl.push(sum(ps, (p) => p.stats.stl) / Math.max(...ps.map((p) => p.simGp)));
    lvl.realStl.push(sum(ps, (p) => p.real.spg * p.realGp) / Math.max(...ps.map((p) => p.realGp)));
    lvl.simFga.push(sum(ps, (p) => p.stats.fga) / Math.max(...ps.map((p) => p.simGp)));
    lvl.realFga.push(sum(ps, (p) => p.real.fga * p.realGp) / Math.max(...ps.map((p) => p.realGp)));
  }
  const realFull = [];
  {
    const byRealTeam = new Map();
    for (const r of ROWS.filter((x) => x.season === year && x.gp >= 20)) byRealTeam.set(r.team, [...(byRealTeam.get(r.team) || []), r]);
    for (const [, rs] of byRealTeam) if (rs.length >= 8) realFull.push(topShares(rs.map((r) => r.tpg * r.gp)));
  }
  console.log(`team tov/game level (matched pool): sim ${f2(mean(lvl.sim))} vs real ${f2(mean(lvl.real))} (ratio ${f2(mean(lvl.sim) / mean(lvl.real))}) · team FGA/game pace proxy: sim ${f1(mean(lvl.simFga))} vs real ${f1(mean(lvl.realFga))} (ratio ${f2(mean(lvl.simFga) / mean(lvl.realFga))})`);
  console.log(`steal/non-steal split [aggregate, accounting identity]: steal-TOV/game sim ${f2(mean(lvl.simStl))} vs real ${f2(mean(lvl.realStl))} (ratio ${f2(mean(lvl.simStl) / mean(lvl.realStl))}) · non-steal TOV/game sim ${f2(mean(lvl.sim) - mean(lvl.simStl))} vs real ${f2(mean(lvl.real) - mean(lvl.realStl))} (ratio ${f2((mean(lvl.sim) - mean(lvl.simStl)) / (mean(lvl.real) - mean(lvl.realStl)))}) · steal share of TOV sim ${pct(mean(lvl.simStl) / mean(lvl.sim))} vs real ${pct(mean(lvl.realStl) / mean(lvl.real))}`);
  console.log(`team tov share (matched pool, season totals): top1 sim ${pct(mean(conc.sim.map((c) => c.top1)))} vs real ${pct(mean(conc.real.map((c) => c.top1)))} · top2 sim ${pct(mean(conc.sim.map((c) => c.top2)))} vs real ${pct(mean(conc.real.map((c) => c.top2)))} · real full-roster top1 ${pct(mean(realFull.map((c) => c.top1)))} top2 ${pct(mean(realFull.map((c) => c.top2)))}`);
  console.log(`Gini (rotation mpg>=10 both): TPG sim ${f2(mean(ginis.simGame))} vs real ${f2(mean(ginis.realGame))} · TO36 sim ${f2(mean(ginis.sim36))} vs real ${f2(mean(ginis.real36))}`);

  // Counterfactual layer split (rule-derived): per-game = per36 * mpg/36.
  const cf = { SS: [], SR: [], RS: [], RR: [] };
  for (const [, ps] of teams) {
    cf.SS.push(topShares(ps.map((p) => (p.sim36 * p.simMpg) / 36)).top1);
    cf.SR.push(topShares(ps.map((p) => (p.sim36 * p.realMpg) / 36)).top1);
    cf.RS.push(topShares(ps.map((p) => (p.real36 * p.simMpg) / 36)).top1);
    cf.RR.push(topShares(ps.map((p) => (p.real36 * p.realMpg) / 36)).top1);
  }
  const mSS = mean(cf.SS), mSR = mean(cf.SR), mRS = mean(cf.RS), mRR = mean(cf.RR);
  const perMinShapley = ((mSR - mRR) + (mSS - mRS)) / 2;
  const minutesShapley = ((mRS - mRR) + (mSS - mSR)) / 2;
  console.log(`counterfactual top1 share [rule-derived]: sim36xsimMin ${pct(mSS)} · sim36xrealMin ${pct(mSR)} · real36xsimMin ${pct(mRS)} · real36xrealMin ${pct(mRR)}`);
  console.log(`  gap sim-real ${f1(100 * (mSS - mRR))}pt = per-minute rate ${f1(100 * perMinShapley)}pt + minutes ${f1(100 * minutesShapley)}pt (Shapley over both paths)`);

  const dist = players.filter((p) => p.simGp >= 40 && p.realGp >= 40 && p.simMpg >= 15 && p.realMpg >= 15);
  const s36 = dist.map((p) => p.sim36).sort((a, b) => a - b);
  const r36 = dist.map((p) => p.real36).sort((a, b) => a - b);
  const ratio = dist.map((p) => p.sim36 / Math.max(0.01, p.real36)).sort((a, b) => a - b);
  const sPg = dist.map((p) => p.simPg).sort((a, b) => a - b);
  const rPg = dist.map((p) => p.realPg).sort((a, b) => a - b);
  console.log(`TO36 distribution (n=${dist.length}, gp>=40 & mpg>=15 both): mean sim ${f2(mean(s36))} (sd ${f2(sd(s36))}) vs real ${f2(mean(r36))} (sd ${f2(sd(r36))})`);
  for (const q of [0.1, 0.25, 0.5, 0.75, 0.9, 0.95, 0.99]) {
    console.log(`  p${Math.round(q * 100)}: TO36 sim ${f2(quantile(s36, q))} vs real ${f2(quantile(r36, q))} · ratio p${Math.round(q * 100)} ${f2(quantile(ratio, q))} · TPG sim ${f2(quantile(sPg, q))} vs real ${f2(quantile(rPg, q))}`);
  }
  console.log(`  max: TO36 sim ${f2(s36[s36.length - 1])} vs real ${f2(r36[r36.length - 1])} · TPG sim ${f2(sPg[sPg.length - 1])} vs real ${f2(rPg[rPg.length - 1])}`);
  console.log(`  Spearman sim vs real: TO36 ${f2(spearman(dist.map((p) => p.sim36), dist.map((p) => p.real36)))} · TPG ${f2(spearman(dist.map((p) => p.simPg), dist.map((p) => p.realPg)))} · Pearson TO36 ${f2(pearson(dist.map((p) => p.sim36), dist.map((p) => p.real36)))}`);

  {
    const sorted = [...dist].sort((a, b) => a.real36 - b.real36);
    const t = Math.floor(sorted.length / 3);
    const thirds = [sorted.slice(0, t), sorted.slice(t, 2 * t), sorted.slice(2 * t)];
    console.log(`thirds by real TO36 (dist pool): ` + thirds.map((g, i) =>
      `${["bottom", "middle", "top"][i]} n=${g.length} real36 ${f2(mean(g.map((p) => p.real36)))} sim36 ${f2(mean(g.map((p) => p.sim36)))} ratio ${f2(mean(g.map((p) => p.sim36)) / mean(g.map((p) => p.real36)))}`).join(" · "));
  }

  const withCard = dist.filter((p) => p.card);
  const ATTRS = [["pass", (c) => c.pass], ["handle", (c) => c.handle], ["iq", (c) => c.iq], ["scoring", (c) => c.scoring], ["speed", (c) => c.speed], ["habit", (c) => turnoverHabit(c)], ["OVR", (c) => overall(c)]];
  console.log(`Spearman vs TO36 (sim | real): ` + ATTRS.map(([k, fn]) =>
    `${k} ${f2(spearman(withCard.map((p) => fn(p.card)), withCard.map((p) => p.sim36)))}|${f2(spearman(withCard.map((p) => fn(p.card)), withCard.map((p) => p.real36)))}`).join(" · "));
  // Exposure proxies: sim/real FGA36 and APG36 against TO36.
  const simFga36 = (p) => (p.stats.fga / p.simGp / p.simMpg) * 36;
  const realFga36 = (p) => (p.real.fga / p.realMpg) * 36;
  const simApg36 = (p) => (p.stats.ast / p.simGp / p.simMpg) * 36;
  const realApg36 = (p) => (p.real.apg / p.realMpg) * 36;
  console.log(`Spearman exposure vs TO36: FGA36 sim ${f2(spearman(dist.map(simFga36), dist.map((p) => p.sim36)))} | real ${f2(spearman(dist.map(realFga36), dist.map((p) => p.real36)))} · AP36 sim ${f2(spearman(dist.map(simApg36), dist.map((p) => p.sim36)))} | real ${f2(spearman(dist.map(realApg36), dist.map((p) => p.real36)))}`);
  const tovPerFgaSim = dist.map((p) => p.stats.tov / Math.max(1, p.stats.fga)).sort((a, b) => a - b);
  const tovPerFgaReal = dist.map((p) => p.real.tpg / Math.max(0.1, p.real.fga)).sort((a, b) => a - b);
  const astToSim = dist.map((p) => p.stats.ast / Math.max(1, p.stats.tov)).sort((a, b) => a - b);
  const astToReal = dist.map((p) => p.real.apg / Math.max(0.1, p.real.tpg)).sort((a, b) => a - b);
  console.log(`exposure-normalised (dist pool medians): tov/FGA sim ${f2(quantile(tovPerFgaSim, 0.5))} vs real ${f2(quantile(tovPerFgaReal, 0.5))} · AST/TO sim ${f2(quantile(astToSim, 0.5))} vs real ${f2(quantile(astToReal, 0.5))} · Spearman sim-vs-real tov/FGA ${f2(spearman(dist.map((p) => p.stats.tov / Math.max(1, p.stats.fga)), dist.map((p) => p.real.tpg / Math.max(0.1, p.real.fga))))}`);

  console.log(`by card pos (dist pool): ` + POS.map((pos) => {
    const ps = dist.filter((p) => p.pos === pos);
    return ps.length ? `${pos} n=${ps.length} sim36 ${f2(mean(ps.map((p) => p.sim36)))} real36 ${f2(mean(ps.map((p) => p.real36)))} ratio ${f2(mean(ps.map((p) => p.sim36)) / mean(ps.map((p) => p.real36)))}` : `${pos} n=0`;
  }).join(" · "));

  const binReport = (label, keyFn, edges) => {
    const lines = [];
    for (let i = 0; i < edges.length - 1; i++) {
      const bin = withCard.filter((p) => keyFn(p) >= edges[i] && keyFn(p) < edges[i + 1]);
      if (!bin.length) continue;
      lines.push(`[${edges[i]},${edges[i + 1]}) n=${bin.length} real36 ${f2(mean(bin.map((p) => p.real36)))} sim36 ${f2(mean(bin.map((p) => p.sim36)))} ratio ${f2(mean(bin.map((p) => p.sim36)) / mean(bin.map((p) => p.real36)))}`);
    }
    console.log(`${label}: ` + lines.join(" · "));
  };
  binReport("by pass rating", (p) => p.card.pass, [0, 40, 55, 70, 85, 101]);
  binReport("by habit multiplier", (p) => turnoverHabit(p.card), [0, 0.85, 0.95, 1.05, 1.15, 1.36]);
  binReport("by real TO36", (p) => p.real36, [0, 1.5, 2, 2.5, 3.2, 99]);

  console.log(`named: name · sim TPG (min/g, TO36) vs real TPG (mpg, TO36)`);
  for (const name of NAMED) {
    const p = players.find((x) => x.name === name);
    if (!p) { console.log(`  ${name}: not in matched pool (gp<20 one side or not rostered)`); continue; }
    console.log(`  ${name} (${p.team}, pos ${p.pos}, ${attrOf(p.card)}): sim ${f2(p.simPg)} (${f1(p.simMpg)}, ${f2(p.sim36)}) vs real ${f2(p.realPg)} (${f1(p.realMpg)}, ${f2(p.real36)})`);
  }
  const topSim = [...players].sort((a, b) => b.simPg - a.simPg).slice(0, 6);
  console.log(`top sim TPG: ` + topSim.map((p) => `${p.name} ${f2(p.simPg)} (real ${f2(p.realPg)})`).join(" · "));
  const inflated = players.filter((p) => p.realPg >= 1.0 && p.realMpg >= 20).sort((a, b) => b.sim36 / Math.max(0.01, b.real36) - a.sim36 / Math.max(0.01, a.real36)).slice(0, 6);
  console.log(`top sim/real TO36 ratio (real TPG>=1.0, mpg>=20): ` + inflated.map((p) => `${p.name} ${f2(p.sim36 / p.real36)}x (${f2(p.sim36)} vs ${f2(p.real36)}/36, pos ${p.pos}, ${attrOf(p.card)})`).join(" · "));
  const starved = players.filter((p) => p.realPg >= 2.5 && p.realMpg >= 20).sort((a, b) => a.sim36 / a.real36 - b.sim36 / b.real36).slice(0, 6);
  console.log(`lowest sim/real TO36 ratio (real TPG>=2.5, mpg>=20): ` + starved.map((p) => `${p.name} ${f2(p.sim36 / p.real36)}x (${f2(p.sim36)} vs ${f2(p.real36)}/36, pos ${p.pos}, ${attrOf(p.card)})`).join(" · "));
  const starvedAll = players.filter((p) => p.realMpg >= 25 && p.realPg >= 1.0).sort((a, b) => a.sim36 / a.real36 - b.sim36 / b.real36).slice(0, 6);
  console.log(`lowest sim/real TO36 ratio (real mpg>=25, TPG>=1.0, all roles): ` + starvedAll.map((p) => `${p.name} ${f2(p.sim36 / p.real36)}x (${f2(p.simPg)} vs ${f2(p.realPg)} TPG, pos ${p.pos})`).join(" · "));
}

// ---------- Part 2: mechanism ablation, 1996 paired games ----------
const ABL_YEAR = 1996;
installYear(ABL_YEAR);
const metas = historicalSeason(ABL_YEAR).teams;
const matchups = [];
for (let r = 0; r < 10; r++) {
  for (let i = 0; i < metas.length; i += 2) {
    matchups.push([metas[(i + r) % metas.length], metas[(i + 1 + r) % metas.length]]);
  }
}
const VARIANTS = {
  base: () => {},
  "pass-neutral": (p) => { p.pass = 60; },
  "habit-off": (p) => { if (p.raw?.mpg >= 12) p.raw = { ...p.raw, tpg: (2.2 * p.raw.mpg) / 36 }; },
  "habit-strong": (p) => {
    // Proxy for exponent 1.0: engine returns (per36/2.2)^0.5 clipped; feeding
    // per36' = 2.2*habit^4 makes it return habit^2 (clip still applies).
    if (p.raw?.mpg >= 12 && p.raw.tpg >= 0) {
      const h = turnoverHabit(p);
      p.raw = { ...p.raw, tpg: (2.2 * h ** 4 * p.raw.mpg) / 36 };
    }
  },
  "orders-neutral": (p) => { p.orders = { usage: "balanced", action: "auto", attack: "auto", hunt: "auto", aggression: "normal", defFocus: "auto" }; p.ordersManual = true; },
  "steal-neutral": (p) => { p.steal = 50; },
  "def-skills-off": (p) => { if (Array.isArray(p.skills)) p.skills = p.skills.filter((s) => !DEF_SKILLS.includes(s)); },
  "pass-skills-off": (p) => { if (Array.isArray(p.skills)) p.skills = p.skills.filter((s) => !PASS_SKILLS.includes(s)); },
  "handle-neutral": (p) => { p.handle = 50; },
};

console.log(`\n===== Part 2 · ${ABL_YEAR} ablation, ${matchups.length} paired games per variant =====`);
for (const [variant, mutate] of Object.entries(VARIANTS)) {
  const teamAgg = new Map();
  let teamGames = 0, tovTotal = 0, stlTotal = 0, rosterPlayers = 0, organizePlayers = 0, organizeTov = 0;
  matchups.forEach(([homeMeta, awayMeta], g) => {
    withRng(seededStream(hashSeed(`b35tov-build|${g}`)), () => {
      const home = buildCpuTeamForYear(ABL_YEAR, homeMeta, new Set());
      const away = buildCpuTeamForYear(ABL_YEAR, awayMeta, new Set());
      for (const p of [...home.players, ...away.players]) mutate(p);
      const sim = new GameSim({
        home, away, youSide: "home", injuries: false, speed: 3,
        rng: seededStream(hashSeed(`b35tov|${g}`)),
        onEvent: () => {}, onTick: () => {}, onEnd: () => {},
      });
      sim.runFast();
      for (const side of [sim.home, sim.away]) {
        teamGames += 1;
        const tid = side.teamId || side.name;
        if (!teamAgg.has(tid)) teamAgg.set(tid, new Map());
        const agg = teamAgg.get(tid);
        for (const p of side.roster) {
          tovTotal += p.stats?.tov || 0;
          stlTotal += p.stats?.stl || 0;
          rosterPlayers += 1;
          if (p.orders?.usage === "organize") { organizePlayers += 1; organizeTov += p.stats?.tov || 0; }
          const a = agg.get(p.id) || { name: p.name, pos: p.pos, min: 0, tov: 0, games: 0 };
          a.min += p.stats?.min || 0; a.tov += p.stats?.tov || 0; a.games += 1;
          agg.set(p.id, a);
        }
      }
    });
  });
  const top1s = [], top2s = [], ginis = [];
  for (const [, agg] of teamAgg) {
    const ps = [...agg.values()];
    const shares = topShares(ps.map((p) => p.tov));
    top1s.push(shares.top1); top2s.push(shares.top2);
    ginis.push(gini(ps.filter((p) => p.min >= 50).map((p) => p.tov / Math.max(1, p.games))));
  }
  const posAgg = new Map();
  const named = {};
  for (const [, agg] of teamAgg) {
    for (const p of agg.values()) {
      if (p.min < 50) continue;
      const a = posAgg.get(p.pos) || { min: 0, tov: 0, n: 0 };
      a.min += p.min; a.tov += p.tov; a.n += 1;
      posAgg.set(p.pos, a);
      if (NAMED.includes(p.name)) named[p.name] = { tpg: p.tov / p.games, to36: (p.tov / p.min) * 36, mpg: p.min / p.games };
    }
  }
  console.log(`${variant}: team tov/g ${f2(tovTotal / teamGames)} (steal-TOV ${f2(stlTotal / teamGames)} + non-steal ${f2((tovTotal - stlTotal) / teamGames)})` +
    ` · top1 ${pct(mean(top1s))} top2 ${pct(mean(top2s))} Gini(TPG) ${f2(mean(ginis))}` +
    ` · organize slots ${pct(organizePlayers / rosterPlayers)} taking ${pct(organizeTov / Math.max(1, tovTotal))} of tov`);
  console.log(`  TO36 by pos: ` + POS.map((pos) => { const a = posAgg.get(pos); return a ? `${pos} ${f2((a.tov / a.min) * 36)} (n=${a.n})` : `${pos} -`; }).join(" · "));
  console.log(`  named: ` + NAMED.map((n) => named[n] ? `${n} ${f2(named[n].tpg)} TPG (${f2(named[n].to36)}/36, ${f1(named[n].mpg)} mpg)` : `${n} absent`).join(" · "));
}

// ---------- Part 3: formula shapes [rule-derived] ----------
console.log(`\n===== Part 3 · formula shapes [rule-derived, formulas from sim.js/skills.js/ratings2k.js; turnoverHabit exported, evaluated directly] =====`);
{
  // Unforced chance by pass rating (no fatigue/chem/composure/skill/habit terms).
  const unf = (pass) => Math.max(0.012, 0.042 + (100 - pass) * 0.0009);
  for (const pass of [30, 45, 60, 75, 90, 98]) {
    console.log(`pass ${pass}: unforced base term ${f2(100 * unf(pass))}% per possession (before habit x0.75-1.35 and the 12% loose-ball negation)`);
  }
  console.log(`unforced pass-slope top/bottom ratio (98 vs 30): ${f2(unf(98) / unf(30))}x · steal-roll pass term adds (100-pass)*0.0005: pass 30 +3.5pt, pass 60 +2.0pt, pass 90 +0.5pt on top of STEAL_BASE+defender terms`);
  console.log(`flat terms in pass-rating equivalents (unforced slope 0.0009): death_wrap +0.062 = -${Math.round(0.062 / 0.0009)} pass pts · sticky_wrap +0.02 = -${Math.round(0.02 / 0.0009)} · clean_dime -0.028 = +${Math.round(0.028 / 0.0009)} · blind_pass -0.015 = +${Math.round(0.015 / 0.0009)} · forcedHunt hunt=1 +0.035 = -${Math.round(0.035 / 0.0009)} · bigHandler handle 26 vs 50: +${f2(100 * 24 * 0.0004)}pt`);
  for (const to36 of [1.0, 1.5, 2.2, 3.0, 4.0, 5.0]) {
    const p = { raw: { mpg: 30, tpg: (to36 * 30) / 36 } };
    console.log(`turnoverHabit at real TO36 ${f1(to36)}: x${f2(turnoverHabit(p))} (unclipped sqrt ${f2(Math.sqrt(to36 / 2.2))})`);
  }
  console.log(`habit clip binds at real TO36 <= ${f2(2.2 * 0.75 ** 2)} (floor 0.75) and >= ${f2(2.2 * 1.35 ** 2)} (cap 1.35); raw.mpg < 12 gets exactly 1`);
  console.log(`pass anchor check: apg/tpg/astTo 10/3.5/2.9 -> pass ~${Math.round(30 + 10 * 5.6 - 3.5 * 3.4 + 2.9 * 4.5 + 4 + 3)} pre-softCap (PG) · 2/1.2/1.7 -> ~${Math.round(30 + 2 * 5.6 - 1.2 * 3.4 + 1.7 * 4.5)} · 1/2.2/0.45 -> ~${Math.round(30 + 1 * 5.6 - 2.2 * 3.4 + 0.45 * 4.5)} (tpg enters pass at -3.4/pt, so real carelessness is priced twice: pass slope + habit)`);
}
console.log(`\nnotes: counterfactuals + Part 3 are rule-derived (labelled); everything else measured on the current engine. Real = roster.json same player-season (tpg/spg/apg/fga are rounded per-game rates). Steal/non-steal split is aggregate-only (accounting identity); per-player split and charge-vs-unforced are not observable in the box score / quiet runFast. STEAL_BASE, UNFORCED_TOV_BASE, pass slopes, habit exponent/clip, loose-ball negation and pickBallHandler shape have no read-only input switch and were not ablated; habit-strong is a labelled scratch proxy.`);
