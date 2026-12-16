/**
 * B35 §38 measurement (READ-ONLY): personal-foul + free-throw distribution.
 *
 * §32-§37 measured usage, rebound, assist, steal/block, turnover and minutes.
 * Fouls and free throws were never measured as a personal distribution (§22
 * checked the league FTA/FGA level on a fixed set: 0.307 vs 0.313). This
 * script only measures and locates layers. No production code/parameter is
 * changed.
 *
 * Real side honesty: roster.json has NO personal-foul field, so real PF is
 * NOT comparable -- the foul half is sim-internal only (PF36 distribution,
 * position/attribute correlations, foul-out / 5-foul rates, who fouls).
 * `ft` in roster.json is FT% (a rate, not attempts). Real FTM/FTA are
 * DERIVED from the scoring identity the engine itself uses (sim.js
 * foulDrawHabit): FTM = ppg - 2*fg*fga - tp*tpa, FTA = FTM/ft. Every real
 * FTA/FTM number below is that derived value from rounded per-game inputs,
 * labelled [derived] -- it is exact up to input rounding, not a box score.
 *
 * Mechanism being measured (read-only code inspection, sim.js + skills.js):
 * Six pf writers, one fta writer (shootFts):
 *   1. shooting foul (the main channel): rolled once per shot attempt that
 *      reaches the make roll (blocked shots never roll it),
 *      foulChance = (0.08 + paint 0.06 - open*0.04
 *        + foulHunt 0.07 + attack=foul_hunt extra 0.05)
 *        x FOUL_RATE_SCALE 1.64 x foulDrawHabit(baller)
 *        + skillFoulRisk(defender)   [enforcer +0.04, sticky_wrap +0.012]
 *      foulHunt = orders.attack foul_hunt OR orders.action pnr. The pf is
 *      charged to `defender` -- the single pickDefender man (defense-led
 *      weights, §35); there is no help-defender foul attribution. Made shot
 *      -> and-one (1 FT), missed -> 2 FT (3 on a three); a fouled miss is
 *      not an FGA. Defender attributes (defense/block/steal/strength) do
 *      NOT enter foulChance except through pickDefender exposure and the
 *      two skill terms.
 *      foulDrawHabit (exported): clip(derived real FTA/FGA / 0.33, 0.4, 2.6),
 *      only when raw.fga>=3, raw.ft>0.3, raw.gp>=10 -- the shooting-foul
 *      roll is ALREADY anchored to the player's own derived real foul-
 *      drawing rate, linearly (no sqrt softening, unlike turnoverHabit).
 *   2. charge: baller pf (+tov) when skillChargeChance(defender) hits
 *      (charge_taker 0.035 / stopper_3d 0.012, x(1+defPress*0.4)) -- §36.
 *   3. loose-ball: 12% of unforced-tov hits become defender pf, possession
 *      kept, NO free throws (engine has no bonus) -- §36.
 *   4. intentional/endgame: trailing defense fouls the pickBallHandler
 *      victim (2 FT), fouler = pickDefender -- late Q4 only.
 *   5. technical: hothead/enforcer/personality chance per possession,
 *      offender pf, best-FT% opponent shoots 1 (dead ball).
 *   6. (and-one is case 1's made branch, same writer.)
 *   shootFts: each FT made w.p. baller.ft (card ft = raw ft clamped
 *   [0.4,0.95], players.js) -- FT% is anchored by construction.
 *   Foul trouble: protectFouls (coach foulCaution>50 only) sits a man at the
 *   quarter limit (Q1 2/Q2 3/Q3 4) until the next quarter; 6 fouls force a
 *   sub (forceOutFouled); fouledOut men cannot return. §37 showed the
 *   foul-sit layer is ~zero for minutes in aggregate.
 *   orders.attack=foul_hunt is never auto-recommended (gameplan.js
 *   recommendPlayerOrders never assigns it; manual/UI only), so in CPU
 *   season sims the +0.07/+0.05 terms fire only via action=pnr if at all.
 * So the layers are: (a) level = shot volume x foulChance (+ small
 * charge/loose/tech/intentional pf, tech/intentional FT), (b) FTA
 * allocation = shot exposure (§32) x zone/open mix x habit anchor x orders,
 * (c) PF allocation = pickDefender exposure (§35) x opponent foul-drawing,
 * with NO defender-attribute slope in the foul roll itself.
 *
 * Part 1 (whole seasons, same protocol as §32-§37): 1995+1996, seed 1, via
 * createSeason + simUserNextGame with Math.random seeded. Matched pool =
 * sim 12-man rosters matched to real rows, gp>=20 both sides.
 *   FT: team FTA/FTM per game + FTA/FGA + FT% vs derived real, top1/top2
 *     share + Gini (per-game and per-36), FTA36 distribution + Spearman vs
 *     derived real, thirds, position means, attribute Spearman
 *     (scoring/paint/strength/OVR/habit/ft) sim|real, FT% distribution
 *     sim vs real ft, named + inflated/starved extremes.
 *   PF [sim-internal, no real side]: team pf/game, PF36 distribution,
 *     position means, top1/Gini, Spearman vs defense/block/steal/strength/
 *     height/OVR/minutes and vs own FTA36 drawn, PF36 leaders.
 *
 * Part 2 (mechanism ablation, 1996, paired seeds): 150 games, same matchups
 * and seeds per variant, mutating only this script's own team copies:
 *   base               untouched (also reports orders mix + foul-out rates)
 *   habit-off          raw.ppg reset so derived FTA/FGA = 0.33 (habit = 1
 *                      for all; card attrs already derived, untouched --
 *                      the cleanest single-lever variant here)
 *   habit-strong       scratch proxy for habit^2: raw.ppg reset so the
 *                      engine's linear habit returns habit^2 (clip
 *                      [0.4,2.6] still applies -- labelled proxy)
 *   orders-neutral     balanced/normal/auto + manual (kills pnr foulHunt
 *                      term and moves touch/defender allocation --
 *                      combined, labelled)
 *   foulhunt-all       orders.attack = foul_hunt for all (sizes the manual
 *                      order lever that CPU sims never use; attack also
 *                      moves zone mix -- combined, labelled)
 *   paint-neutral      paint = 60 for all (zone mix + make prob move --
 *                      combined, labelled)
 *   defense-neutral    defense = 50 for all (pickDefender exposure only;
 *                      foulChance has no defense term -- who-fouls lever)
 *   strength-neutral   strength = 50 for all (pickDefender big weight +
 *                      make prob -- combined, labelled)
 *   foul-skills-off    strips enforcer/sticky_wrap/hothead/charge_taker/
 *                      stopper_3d (foul risk + tech + charge -- combined)
 *   ft-neutral         ft = 0.75 for all (FT% sanity: should move FTM/FT%
 *                      only, not FTA/PF allocation)
 * Per variant: team FTA/FGA/FT%/pf per game, FTA top1/Gini, FTA36 + PF36 by
 * pos, foul-out (pf>=6) / 5-foul / 4+-foul rates per player-game (min>0),
 * minutes in pf>=5 games (descriptive, endogenous -- labelled), named rows.
 * What cannot be isolated read-only: FOUL_RATE_SCALE, the 0.08/0.06/open
 * terms, habit clip bounds, loose-ball 12%, charge/tech/intentional rates
 * and pickDefender's weight shape live inside sim.js with no input switch;
 * formula shapes are shown analytically instead (Part 3, RULE-DERIVED;
 * foulDrawHabit IS exported and evaluated directly). The pf split by kind
 * (shooting/charge/loose/tech/intentional) is not in the box score and
 * runFast is quiet, so per-kind pf is not observable read-only; only the
 * accounting totals (pf vs FTA) are.
 *
 * Usage: node scripts/measure/b35-foul-ft-distribution.mjs [years=1995,1996] [seed=1]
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
import { GameSim, foulDrawHabit } from "../../js/engine/sim.js";
import { withRng } from "../../js/core/rng.js";
import { recommendPlayerOrders } from "../../js/engine/gameplan.js";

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
const f3 = (x) => (Number.isFinite(x) ? x.toFixed(3) : "-");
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
// Derived real free throws [derived]: identity from sim.js foulDrawHabit.
const realFtm = (r) => r.ppg - 2 * r.fg * r.fga - (r.tp || 0) * (r.tpa || 0);
const realFta = (r) => (r.ft > 0 ? realFtm(r) / r.ft : NaN);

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
const NAMED = ["Michael Jordan", "Shaquille O'Neal", "Karl Malone", "David Robinson", "John Stockton", "Reggie Miller", "Dikembe Mutombo", "Alonzo Mourning"];
const FOUL_SKILLS = ["enforcer", "sticky_wrap", "hothead", "charge_taker", "stopper_3d"];
const attrOf = (c) => `scoring ${c?.scoring} paint ${c?.paint} strength ${c?.strength} defense ${c?.defense} habit ${f2(foulDrawHabit(c))} ft ${f3(c?.ft)}`;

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
    const simPg = p.stats.fta / p.simGp;
    const realPg = realFta(p.real); // [derived]
    return {
      ...p, simTot: p.stats.fta, simPg, realPg, realTot: realPg * p.realGp,
      sim36: p.simMpg > 0 ? (simPg / p.simMpg) * 36 : 0,
      real36: p.realMpg > 0 ? (realPg / p.realMpg) * 36 : 0,
      pfPg: p.stats.pf / p.simGp,
      pf36: p.simMpg > 0 ? (p.stats.pf / p.simGp / p.simMpg) * 36 : 0,
    };
  });
  const byTeam = new Map();
  for (const p of players) byTeam.set(p.team, [...(byTeam.get(p.team) || []), p]);
  const teams = [...byTeam.entries()].filter(([, ps]) => ps.length >= 8);
  console.log(`\n===== Part 1 · ${year} whole season, seed ${SEED} · matched pool ${base.length} players · ${teams.length} teams =====`);
  console.log(`real FTA/FTM below are [derived] from ppg-2*fg*fga-tp*tpa over ft (rounded inputs); real PF does not exist in roster.json -- PF lines are sim-internal only`);

  const conc = { sim: [], real: [], pf: [] };
  const ginis = { simGame: [], realGame: [], sim36: [], real36: [], pfGame: [], pf36: [] };
  const lvl = { simFta: [], realFta: [], simFtm: [], realFtm: [], simFga: [], realFga: [], pf: [] };
  for (const [, ps] of teams) {
    conc.sim.push(topShares(ps.map((p) => p.simTot)));
    conc.real.push(topShares(ps.map((p) => p.realTot)));
    conc.pf.push(topShares(ps.map((p) => p.stats.pf)));
    const rot = ps.filter((p) => p.simMpg >= 10 && p.realMpg >= 10);
    ginis.simGame.push(gini(rot.map((p) => p.simPg)));
    ginis.realGame.push(gini(rot.map((p) => p.realPg)));
    ginis.sim36.push(gini(rot.map((p) => p.sim36)));
    ginis.real36.push(gini(rot.map((p) => p.real36)));
    ginis.pfGame.push(gini(rot.map((p) => p.pfPg)));
    ginis.pf36.push(gini(rot.map((p) => p.pf36)));
    const simG = Math.max(...ps.map((p) => p.simGp));
    const realG = Math.max(...ps.map((p) => p.realGp));
    lvl.simFta.push(sum(ps, (p) => p.simTot) / simG);
    lvl.realFta.push(sum(ps, (p) => p.realTot) / realG);
    lvl.simFtm.push(sum(ps, (p) => p.stats.ft) / simG); // season aggregate FTM field is stats.ft
    lvl.realFtm.push(sum(ps, (p) => realFtm(p.real) * p.realGp) / realG);
    lvl.simFga.push(sum(ps, (p) => p.stats.fga) / simG);
    lvl.realFga.push(sum(ps, (p) => p.real.fga * p.realGp) / realG);
    lvl.pf.push(sum(ps, (p) => p.stats.pf) / simG);
  }
  const realFull = [];
  {
    const byRealTeam = new Map();
    for (const r of ROWS.filter((x) => x.season === year && x.gp >= 20)) byRealTeam.set(r.team, [...(byRealTeam.get(r.team) || []), r]);
    for (const [, rs] of byRealTeam) if (rs.length >= 8) realFull.push(topShares(rs.map((r) => realFta(r) * r.gp)));
  }
  console.log(`team FTA/game level (matched pool): sim ${f2(mean(lvl.simFta))} vs real[derived] ${f2(mean(lvl.realFta))} (ratio ${f2(mean(lvl.simFta) / mean(lvl.realFta))}) · FTM/game sim ${f2(mean(lvl.simFtm))} vs real[derived] ${f2(mean(lvl.realFtm))} (ratio ${f2(mean(lvl.simFtm) / mean(lvl.realFtm))}) · FT% sim ${f3(mean(lvl.simFtm) / mean(lvl.simFta))} vs real[derived] ${f3(mean(lvl.realFtm) / mean(lvl.realFta))}`);
  console.log(`FTA/FGA: sim ${f3(mean(lvl.simFta) / mean(lvl.simFga))} vs real[derived] ${f3(mean(lvl.realFta) / mean(lvl.realFga))} (ratio ${f2((mean(lvl.simFta) / mean(lvl.simFga)) / (mean(lvl.realFta) / mean(lvl.realFga)))}) · team FGA/game pace proxy: sim ${f1(mean(lvl.simFga))} vs real ${f1(mean(lvl.realFga))} (ratio ${f2(mean(lvl.simFga) / mean(lvl.realFga))})`);
  console.log(`team FTA share (matched pool, season totals): top1 sim ${pct(mean(conc.sim.map((c) => c.top1)))} vs real[derived] ${pct(mean(conc.real.map((c) => c.top1)))} · top2 sim ${pct(mean(conc.sim.map((c) => c.top2)))} vs real[derived] ${pct(mean(conc.real.map((c) => c.top2)))} · real full-roster top1 ${pct(mean(realFull.map((c) => c.top1)))} top2 ${pct(mean(realFull.map((c) => c.top2)))}`);
  console.log(`Gini (rotation mpg>=10 both): FTA/g sim ${f2(mean(ginis.simGame))} vs real[derived] ${f2(mean(ginis.realGame))} · FTA36 sim ${f2(mean(ginis.sim36))} vs real[derived] ${f2(mean(ginis.real36))}`);
  console.log(`PF [sim-internal]: team pf/game ${f2(mean(lvl.pf))} · pf top1 share ${pct(mean(conc.pf.map((c) => c.top1)))} top2 ${pct(mean(conc.pf.map((c) => c.top2)))} · Gini pf/g ${f2(mean(ginis.pfGame))} PF36 ${f2(mean(ginis.pf36))} · pf per opponent FTA (accounting, same pool both sides approx) ${f2(mean(lvl.pf) / mean(lvl.simFta))}`);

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
  console.log(`counterfactual FTA top1 share [rule-derived]: sim36xsimMin ${pct(mSS)} · sim36xrealMin ${pct(mSR)} · real36xsimMin ${pct(mRS)} · real36xrealMin ${pct(mRR)}`);
  console.log(`  gap sim-real ${f1(100 * (mSS - mRR))}pt = per-minute rate ${f1(100 * perMinShapley)}pt + minutes ${f1(100 * minutesShapley)}pt (Shapley over both paths)`);

  const dist = players.filter((p) => p.simGp >= 40 && p.realGp >= 40 && p.simMpg >= 15 && p.realMpg >= 15);
  const s36 = dist.map((p) => p.sim36).sort((a, b) => a - b);
  const r36 = dist.map((p) => p.real36).sort((a, b) => a - b);
  const ratio = dist.map((p) => p.sim36 / Math.max(0.01, p.real36)).sort((a, b) => a - b);
  const sPg = dist.map((p) => p.simPg).sort((a, b) => a - b);
  const rPg = dist.map((p) => p.realPg).sort((a, b) => a - b);
  console.log(`FTA36 distribution (n=${dist.length}, gp>=40 & mpg>=15 both): mean sim ${f2(mean(s36))} (sd ${f2(sd(s36))}) vs real[derived] ${f2(mean(r36))} (sd ${f2(sd(r36))})`);
  for (const q of [0.1, 0.25, 0.5, 0.75, 0.9, 0.95, 0.99]) {
    console.log(`  p${Math.round(q * 100)}: FTA36 sim ${f2(quantile(s36, q))} vs real[derived] ${f2(quantile(r36, q))} · ratio p${Math.round(q * 100)} ${f2(quantile(ratio, q))} · FTA/g sim ${f2(quantile(sPg, q))} vs real[derived] ${f2(quantile(rPg, q))}`);
  }
  console.log(`  max: FTA36 sim ${f2(s36[s36.length - 1])} vs real[derived] ${f2(r36[r36.length - 1])} · FTA/g sim ${f2(sPg[sPg.length - 1])} vs real[derived] ${f2(rPg[rPg.length - 1])}`);
  console.log(`  Spearman sim vs real[derived]: FTA36 ${f2(spearman(dist.map((p) => p.sim36), dist.map((p) => p.real36)))} · FTA/g ${f2(spearman(dist.map((p) => p.simPg), dist.map((p) => p.realPg)))} · Pearson FTA36 ${f2(pearson(dist.map((p) => p.sim36), dist.map((p) => p.real36)))}`);
  const simRate = (p) => p.stats.fta / Math.max(1, p.stats.fga);
  const realRate = (p) => realFta(p.real) / Math.max(0.1, p.real.fga);
  console.log(`  FTA/FGA per player (dist pool medians): sim ${f3(quantile(dist.map(simRate).sort((a, b) => a - b), 0.5))} vs real[derived] ${f3(quantile(dist.map(realRate).sort((a, b) => a - b), 0.5))} · Spearman sim-vs-real FTA/FGA ${f2(spearman(dist.map(simRate), dist.map(realRate)))}`);

  {
    const sorted = [...dist].sort((a, b) => a.real36 - b.real36);
    const t = Math.floor(sorted.length / 3);
    const thirds = [sorted.slice(0, t), sorted.slice(t, 2 * t), sorted.slice(2 * t)];
    console.log(`thirds by real[derived] FTA36 (dist pool): ` + thirds.map((g, i) =>
      `${["bottom", "middle", "top"][i]} n=${g.length} real36 ${f2(mean(g.map((p) => p.real36)))} sim36 ${f2(mean(g.map((p) => p.sim36)))} ratio ${f2(mean(g.map((p) => p.sim36)) / mean(g.map((p) => p.real36)))}`).join(" · "));
  }

  const withCard = dist.filter((p) => p.card);
  const ATTRS = [["scoring", (c) => c.scoring], ["paint", (c) => c.paint], ["strength", (c) => c.strength], ["speed", (c) => c.speed], ["habit", (c) => foulDrawHabit(c)], ["ft", (c) => c.ft], ["OVR", (c) => overall(c)]];
  console.log(`Spearman vs FTA36 (sim | real[derived]): ` + ATTRS.map(([k, fn]) =>
    `${k} ${f2(spearman(withCard.map((p) => fn(p.card)), withCard.map((p) => p.sim36)))}|${f2(spearman(withCard.map((p) => fn(p.card)), withCard.map((p) => p.real36)))}`).join(" · "));
  const simFga36 = (p) => (p.stats.fga / p.simGp / p.simMpg) * 36;
  const realFga36 = (p) => (p.real.fga / p.realMpg) * 36;
  console.log(`Spearman exposure vs FTA36: FGA36 sim ${f2(spearman(dist.map(simFga36), dist.map((p) => p.sim36)))} | real[derived] ${f2(spearman(dist.map(realFga36), dist.map((p) => p.real36)))}`);

  console.log(`by card pos (dist pool): ` + POS.map((pos) => {
    const ps = dist.filter((p) => p.pos === pos);
    return ps.length ? `${pos} n=${ps.length} sim36 ${f2(mean(ps.map((p) => p.sim36)))} real36[derived] ${f2(mean(ps.map((p) => p.real36)))} ratio ${f2(mean(ps.map((p) => p.sim36)) / mean(ps.map((p) => p.real36)))} simFTA/FGA ${f3(mean(ps.map(simRate)))} realFTA/FGA[derived] ${f3(mean(ps.map(realRate)))}` : `${pos} n=0`;
  }).join(" · "));

  const binReport = (label, keyFn, edges) => {
    const lines = [];
    for (let i = 0; i < edges.length - 1; i++) {
      const bin = withCard.filter((p) => keyFn(p) >= edges[i] && keyFn(p) < edges[i + 1]);
      if (!bin.length) continue;
      lines.push(`[${edges[i]},${edges[i + 1]}) n=${bin.length} real36[derived] ${f2(mean(bin.map((p) => p.real36)))} sim36 ${f2(mean(bin.map((p) => p.sim36)))} ratio ${f2(mean(bin.map((p) => p.sim36)) / mean(bin.map((p) => p.real36)))}`);
    }
    console.log(`${label}: ` + lines.join(" · "));
  };
  binReport("by habit multiplier", (p) => foulDrawHabit(p.card), [0, 0.6, 0.85, 1.1, 1.5, 2.61]);
  binReport("by paint rating", (p) => p.card.paint, [0, 50, 65, 80, 101]);
  binReport("by real[derived] FTA/FGA", (p) => realRate(p), [0, 0.15, 0.25, 0.35, 0.5, 99]);

  // FT% distribution: sim season ftm/fta (fta>=80) vs real ft.
  const ftPool = players.filter((p) => p.stats.fta >= 80 && p.real.ft > 0);
  const simFt = ftPool.map((p) => p.stats.ft / p.stats.fta).sort((a, b) => a - b);
  const realFt = ftPool.map((p) => p.real.ft).sort((a, b) => a - b);
  console.log(`FT% distribution (n=${ftPool.length}, sim season FTA>=80): mean sim ${f3(mean(simFt))} (sd ${f3(sd(simFt))}) vs real ft ${f3(mean(realFt))} (sd ${f3(sd(realFt))}) · p10 sim ${f3(quantile(simFt, 0.1))} vs real ${f3(quantile(realFt, 0.1))} · p50 sim ${f3(quantile(simFt, 0.5))} vs real ${f3(quantile(realFt, 0.5))} · p90 sim ${f3(quantile(simFt, 0.9))} vs real ${f3(quantile(realFt, 0.9))} · Spearman sim FT% vs real ft ${f2(spearman(ftPool.map((p) => p.stats.ft / p.stats.fta), ftPool.map((p) => p.real.ft)))} · mean |sim-real| ${f3(mean(ftPool.map((p) => Math.abs(p.stats.ft / p.stats.fta - p.real.ft))))}`);

  // PF sim-internal distribution + correlations (dist pool).
  const pf36s = dist.map((p) => p.pf36).sort((a, b) => a - b);
  const pfPgs = dist.map((p) => p.pfPg).sort((a, b) => a - b);
  console.log(`PF36 distribution [sim-internal] (dist pool n=${dist.length}): mean ${f2(mean(pf36s))} (sd ${f2(sd(pf36s))}) · p10 ${f2(quantile(pf36s, 0.1))} p50 ${f2(quantile(pf36s, 0.5))} p90 ${f2(quantile(pf36s, 0.9))} p99 ${f2(quantile(pf36s, 0.99))} max ${f2(pf36s[pf36s.length - 1])} · pf/g mean ${f2(mean(pfPgs))} p90 ${f2(quantile(pfPgs, 0.9))} max ${f2(pfPgs[pfPgs.length - 1])}`);
  console.log(`PF by card pos [sim-internal] (dist pool): ` + POS.map((pos) => {
    const ps = dist.filter((p) => p.pos === pos);
    return ps.length ? `${pos} n=${ps.length} PF36 ${f2(mean(ps.map((p) => p.pf36)))} pf/g ${f2(mean(ps.map((p) => p.pfPg)))}` : `${pos} n=0`;
  }).join(" · "));
  const PF_ATTRS = [["defense", (c) => c.defense], ["block", (c) => c.block], ["steal", (c) => c.steal], ["strength", (c) => c.strength], ["heightCm", (c) => c.heightCm], ["speed", (c) => c.speed], ["OVR", (c) => overall(c)]];
  console.log(`Spearman vs PF36 [sim-internal]: ` + PF_ATTRS.map(([k, fn]) =>
    `${k} ${f2(spearman(withCard.map((p) => fn(p.card)), withCard.map((p) => p.pf36)))}`).join(" · ") +
    ` · own FTA36 ${f2(spearman(dist.map((p) => p.sim36), dist.map((p) => p.pf36)))} · simMpg vs pf/g ${f2(spearman(dist.map((p) => p.simMpg), dist.map((p) => p.pfPg)))}`);
  const pfLeaders = [...players].filter((p) => p.simMpg >= 15).sort((a, b) => b.pf36 - a.pf36).slice(0, 6);
  console.log(`PF36 leaders [sim-internal] (sim mpg>=15): ` + pfLeaders.map((p) => `${p.name} ${f2(p.pf36)}/36 (${f2(p.pfPg)} pf/g, pos ${p.pos}, defense ${p.card?.defense} block ${p.card?.block})`).join(" · "));
  const pfLow = [...players].filter((p) => p.simMpg >= 25).sort((a, b) => a.pf36 - b.pf36).slice(0, 6);
  console.log(`PF36 lowest [sim-internal] (sim mpg>=25): ` + pfLow.map((p) => `${p.name} ${f2(p.pf36)}/36 (${f2(p.pfPg)} pf/g, pos ${p.pos}, defense ${p.card?.defense})`).join(" · "));

  console.log(`named: name · sim FTA/g (min/g, FTA36, pf/g) vs real[derived] FTA/g (mpg, FTA36) · sim FT% vs real ft`);
  for (const name of NAMED) {
    const p = players.find((x) => x.name === name);
    if (!p) { console.log(`  ${name}: not in matched pool (gp<20 one side or not rostered)`); continue; }
    console.log(`  ${name} (${p.team}, pos ${p.pos}, ${attrOf(p.card)}): sim ${f2(p.simPg)} (${f1(p.simMpg)}, ${f2(p.sim36)}, pf ${f2(p.pfPg)}/g ${f2(p.pf36)}/36) vs real[derived] ${f2(p.realPg)} (${f1(p.realMpg)}, ${f2(p.real36)}) · FT% sim ${f3(p.stats.ft / Math.max(1, p.stats.fta))} vs real ${f3(p.real.ft)}`);
  }
  const topSim = [...players].sort((a, b) => b.simPg - a.simPg).slice(0, 6);
  console.log(`top sim FTA/g: ` + topSim.map((p) => `${p.name} ${f2(p.simPg)} (real[derived] ${f2(p.realPg)})`).join(" · "));
  const inflated = players.filter((p) => p.realPg >= 2.0 && p.realMpg >= 20).sort((a, b) => b.sim36 / Math.max(0.01, b.real36) - a.sim36 / Math.max(0.01, a.real36)).slice(0, 6);
  console.log(`top sim/real[derived] FTA36 ratio (real FTA/g>=2.0, mpg>=20): ` + inflated.map((p) => `${p.name} ${f2(p.sim36 / p.real36)}x (${f2(p.sim36)} vs ${f2(p.real36)}/36, pos ${p.pos}, ${attrOf(p.card)})`).join(" · "));
  const starved = players.filter((p) => p.realPg >= 4.0 && p.realMpg >= 20).sort((a, b) => a.sim36 / a.real36 - b.sim36 / b.real36).slice(0, 6);
  console.log(`lowest sim/real[derived] FTA36 ratio (real FTA/g>=4.0, mpg>=20): ` + starved.map((p) => `${p.name} ${f2(p.sim36 / p.real36)}x (${f2(p.sim36)} vs ${f2(p.real36)}/36, pos ${p.pos}, ${attrOf(p.card)})`).join(" · "));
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
// Reset raw.ppg so the derived FTA/FGA hits a target rate (habit lever).
const setDerivedRate = (p, rate) => {
  const raw = p.raw;
  if (!(raw?.fga >= 3) || !(raw.ft > 0.3) || !(raw.gp >= 10)) return;
  const ftm = rate * raw.fga * raw.ft;
  p.raw = { ...raw, ppg: 2 * raw.fg * raw.fga + (raw.tp || 0) * (raw.tpa || 0) + ftm };
};
const VARIANTS = {
  base: () => {},
  "habit-off": (p) => setDerivedRate(p, 0.33),
  "habit-strong": (p) => { const h = foulDrawHabit(p); setDerivedRate(p, 0.33 * h * h); },
  "orders-neutral": (p) => { p.orders = { usage: "balanced", action: "auto", attack: "auto", hunt: "auto", aggression: "normal", defFocus: "auto" }; p.ordersManual = true; },
  "foulhunt-all": (p) => { p.orders = { ...recommendPlayerOrders(p), attack: "foul_hunt" }; p.ordersManual = true; },
  "paint-neutral": (p) => { p.paint = 60; },
  "defense-neutral": (p) => { p.defense = 50; },
  "strength-neutral": (p) => { p.strength = 50; },
  "foul-skills-off": (p) => { if (Array.isArray(p.skills)) p.skills = p.skills.filter((s) => !FOUL_SKILLS.includes(s)); },
  "ft-neutral": (p) => { p.ft = 0.75; },
};

console.log(`\n===== Part 2 · ${ABL_YEAR} ablation, ${matchups.length} paired games per variant =====`);
for (const [variant, mutate] of Object.entries(VARIANTS)) {
  const teamAgg = new Map();
  let teamGames = 0, ftaTotal = 0, ftmTotal = 0, fgaTotal = 0, pfTotal = 0;
  let playerGames = 0, foulOuts = 0, fiveFoul = 0, fourPlus = 0, minPf5 = 0, nPf5 = 0, minAll = 0;
  const ordersMix = { attack: {}, action: {}, defFocus: {} };
  matchups.forEach(([homeMeta, awayMeta], g) => {
    withRng(seededStream(hashSeed(`b35foul-build|${g}`)), () => {
      const home = buildCpuTeamForYear(ABL_YEAR, homeMeta, new Set());
      const away = buildCpuTeamForYear(ABL_YEAR, awayMeta, new Set());
      for (const p of [...home.players, ...away.players]) {
        if (variant === "base") {
          for (const k of Object.keys(ordersMix)) {
            const v = recommendPlayerOrders(p)?.[k] || "(none)";
            ordersMix[k][v] = (ordersMix[k][v] || 0) + 1;
          }
        }
        mutate(p);
      }
      const sim = new GameSim({
        home, away, youSide: "home", injuries: false, speed: 3,
        rng: seededStream(hashSeed(`b35foul|${g}`)),
        onEvent: () => {}, onTick: () => {}, onEnd: () => {},
      });
      sim.runFast();
      for (const side of [sim.home, sim.away]) {
        teamGames += 1;
        const tid = side.teamId || side.name;
        if (!teamAgg.has(tid)) teamAgg.set(tid, new Map());
        const agg = teamAgg.get(tid);
        for (const p of side.roster) {
          const s = p.stats || {};
          ftaTotal += s.fta || 0; ftmTotal += s.ftm || 0; fgaTotal += s.fga || 0; pfTotal += s.pf || 0;
          if ((s.min || 0) > 0) {
            playerGames += 1; minAll += s.min;
            if ((s.pf || 0) >= 6) foulOuts += 1;
            if ((s.pf || 0) === 5) fiveFoul += 1;
            if ((s.pf || 0) >= 4) fourPlus += 1;
            if ((s.pf || 0) >= 5) { minPf5 += s.min; nPf5 += 1; }
          }
          const a = agg.get(p.id) || { name: p.name, pos: p.pos, min: 0, fta: 0, pf: 0, games: 0 };
          a.min += s.min || 0; a.fta += s.fta || 0; a.pf += s.pf || 0; a.games += 1;
          agg.set(p.id, a);
        }
      }
    });
  });
  const top1s = [], top2s = [], ginis = [], pfTop1s = [];
  for (const [, agg] of teamAgg) {
    const ps = [...agg.values()];
    const shares = topShares(ps.map((p) => p.fta));
    top1s.push(shares.top1); top2s.push(shares.top2);
    pfTop1s.push(topShares(ps.map((p) => p.pf)).top1);
    ginis.push(gini(ps.filter((p) => p.min >= 50).map((p) => p.fta / Math.max(1, p.games))));
  }
  const posAgg = new Map();
  const named = {};
  for (const [, agg] of teamAgg) {
    for (const p of agg.values()) {
      if (p.min < 50) continue;
      const a = posAgg.get(p.pos) || { min: 0, fta: 0, pf: 0, n: 0 };
      a.min += p.min; a.fta += p.fta; a.pf += p.pf; a.n += 1;
      posAgg.set(p.pos, a);
      if (NAMED.includes(p.name)) named[p.name] = { ftaPg: p.fta / p.games, fta36: (p.fta / p.min) * 36, pfPg: p.pf / p.games, pf36: (p.pf / p.min) * 36, mpg: p.min / p.games };
    }
  }
  console.log(`${variant}: team FTA/g ${f2(ftaTotal / teamGames)} FTA/FGA ${f3(ftaTotal / Math.max(1, fgaTotal))} FT% ${f3(ftmTotal / Math.max(1, ftaTotal))} pf/g ${f2(pfTotal / teamGames)}` +
    ` · FTA top1 ${pct(mean(top1s))} top2 ${pct(mean(top2s))} Gini(FTA/g) ${f2(mean(ginis))} · pf top1 ${pct(mean(pfTop1s))}`);
  console.log(`  foul trouble [sim-internal]: per player-game (min>0, n=${playerGames}) pf>=6 ${pct(foulOuts / playerGames)} · pf=5 ${pct(fiveFoul / playerGames)} · pf>=4 ${pct(fourPlus / playerGames)} · minutes in pf>=5 games ${nPf5 ? f1(minPf5 / nPf5) : "-"} vs all player-games ${f1(minAll / playerGames)} [descriptive, endogenous]`);
  console.log(`  FTA36 by pos: ` + POS.map((pos) => { const a = posAgg.get(pos); return a ? `${pos} ${f2((a.fta / a.min) * 36)} (n=${a.n})` : `${pos} -`; }).join(" · ") +
    ` · PF36 by pos: ` + POS.map((pos) => { const a = posAgg.get(pos); return a ? `${pos} ${f2((a.pf / a.min) * 36)}` : `${pos} -`; }).join(" · "));
  console.log(`  named: ` + NAMED.map((n) => named[n] ? `${n} ${f2(named[n].ftaPg)} FTA/g (${f2(named[n].fta36)}/36, pf ${f2(named[n].pfPg)}/g, ${f1(named[n].mpg)} mpg)` : `${n} absent`).join(" · "));
  if (variant === "base") {
    for (const k of Object.keys(ordersMix)) {
      const tot = sum(Object.values(ordersMix[k]));
      console.log(`  base recommended orders.${k} mix (roster slots, what wrapTeam assigns): ` + Object.entries(ordersMix[k]).sort((a, b) => b[1] - a[1]).map(([v, n]) => `${v} ${pct(n / tot)}`).join(" · "));
    }
  }
}

// ---------- Part 3: formula shapes [rule-derived] ----------
console.log(`\n===== Part 3 · formula shapes [rule-derived, formulas from sim.js/skills.js; foulDrawHabit exported, evaluated directly] =====`);
{
  const fc = (zone, open, habit, foulHunt = 0, attackFh = 0, skillRisk = 0) =>
    (0.08 + (zone === "paint" ? 0.06 : 0) - open * 0.04 + foulHunt * 0.07 + attackFh * 0.05) * 1.64 * habit + skillRisk;
  for (const habit of [0.4, 0.7, 1.0, 1.5, 2.6]) {
    console.log(`habit ${f1(habit)}: foulChance paint/open0.3 ${pct(fc("paint", 0.3, habit))} · mid/open0.5 ${pct(fc("mid", 0.5, habit))} · three/open0.6 ${pct(fc("three", 0.6, habit))} per shot reaching the make roll`);
  }
  console.log(`term sizes at habit 1: paint-vs-three zone gap ${f1(100 * (fc("paint", 0.5, 1) - fc("three", 0.5, 1)))}pt · open 0.2->0.8 ${f1(100 * (fc("mid", 0.2, 1) - fc("mid", 0.8, 1)))}pt · action=pnr foulHunt +${f1(100 * (fc("mid", 0.5, 1, 1) - fc("mid", 0.5, 1)))}pt · attack=foul_hunt total +${f1(100 * (fc("mid", 0.5, 1, 1, 1) - fc("mid", 0.5, 1)))}pt (manual order only, CPU never assigns it)`);
  console.log(`skillFoulRisk flat terms (NOT scaled by habit): enforcer +4.0pt, sticky_wrap +1.2pt per shot -- vs habit-1 mid/open0.5 base ${pct(fc("mid", 0.5, 1))}, so an enforcer defender roughly x${f2(fc("mid", 0.5, 1, 0, 0, 0.04) / fc("mid", 0.5, 1))} the shooting-foul chance on his man`);
  for (const rate of [0.1, 0.15, 0.2, 0.33, 0.45, 0.6, 0.858, 1.0]) {
    const p = { raw: { fga: 10, ft: 0.75, gp: 60, fg: 0.45, tp: 0.35, tpa: 2, ppg: 2 * 0.45 * 10 + 0.35 * 2 + rate * 10 * 0.75 } };
    console.log(`foulDrawHabit at derived FTA/FGA ${f3(rate)}: x${f2(foulDrawHabit(p))} (unclipped ${f2(rate / 0.33)})`);
  }
  console.log(`habit clip binds at derived FTA/FGA <= ${f3(0.33 * 0.4)} (floor 0.4) and >= ${f3(0.33 * 2.6)} (cap 2.6); raw.fga<3 or raw.ft<=0.3 or raw.gp<10 gets exactly 1`);
  console.log(`non-shooting pf chances per possession [rule-derived]: charge 0/1.2%/3.5% by defender skill x(1+defPress*0.4) · loose-ball 12% of unforced-tov hits (tovChance ~4-8% -> ~0.5-1.0% of possessions, defender pf, no FT) · technical ~0.55x skillTechChance (hothead 0.028 -> ~1.5%/possession before engagement weight, offender pf, 1 FT to best FT% opponent) · intentional late-Q4 only (2 FT to pickBallHandler victim)`);
  console.log(`FT% anchor: card ft = raw ft clamped [0.4,0.95]; shootFts makes each FT w.p. card ft -- no form/fatigue/clutch term in the FT roll itself`);
}
console.log(`\nnotes: counterfactuals + Part 3 are rule-derived (labelled); everything else measured on the current engine. Real FTA/FTM are [derived] from rounded ppg/fg/fga/tp/tpa/ft via the scoring identity (exact up to rounding); real PF does not exist in roster.json, so every PF number is sim-internal with no real comparison. Per-kind pf split (shooting/charge/loose/tech/intentional) is not in the box score / quiet runFast and was not measured. FOUL_RATE_SCALE, zone/open terms, habit clip, loose-ball 12% and pickDefender shape have no read-only input switch and were not ablated; habit-strong is a labelled scratch proxy; foulhunt-all/paint/strength/orders variants are combined effects (labelled).`);
