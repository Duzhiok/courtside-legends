/**
 * B35 §35 measurement (READ-ONLY): per-player steal + block distribution, sim vs real.
 *
 * Scoring/usage (§32), rebound (§33) and assist (§34) channels were measured;
 * steals and blocks never were. This script only measures and locates layers.
 * No production code/parameter is changed.
 *
 * Mechanism being measured (read-only code inspection, sim.js + skills.js +
 * ratings2k.js): unlike assists (weighted draw among four teammates), a steal
 * or block can ONLY be credited to the on-ball defender -- there is no
 * help-defense / passing-lane / weak-side attribution at all.
 *   - Who defends: pickDefender draws the defender by weight
 *     (defense + 0.25*steal + same-pos 20) x fatigue x order multipliers
 *     (defFocus onball x1.75 / deny x1.35 / allout x1.95 / help / switch /
 *     smart, usage defend x1.55 / hustle x1.65, all-out x1.45, defend x1.2);
 *     vs a C/PF ball-handler the weight also gets position multipliers
 *     (C x2.1 ... PG x0.22) plus 0.35*block + 0.4*(heightCm-190) + 0.15*strength.
 *   - Steal roll (once per possession, before the shot): stlChance =
 *     STEAL_BASE 0.023 + steal*0.00055 + (100-baller.pass)*0.0005 + fatigue
 *     terms - chem*0.00025 + (tactic.defense-1)*0.03 + defPress*0.028
 *     + defFocus deny/onball/smart +0.018, allout +0.028
 *     + skillStealBonus (thief .022 / death_wrap .022 / sticky_wrap .018 /
 *       glove .015 / lockdown .010 / stopper_3d .008 / leader+aura .018)
 *     + signature/press boosts (player-fired only, absent in CPU seasons).
 *   - Block roll (once per shot attempt, on the shooter's defender):
 *     calcBlockChance by zone -- paint 0.0098 + block*0.00156 + openness term,
 *     mid 0.0098 + block*0.00115 + openness, three 0.0025 + block*0.00012 --
 *     + defPress*0.008 + skillBlockBonus (block_artist .04 / rim_protector
 *     .035 / high_tower .022 / positionless .018 / spring_board .018, paint)
 *     + packPaint x1.25 / coverage mult, then severe height/strength/position
 *     mismatch multipliers in the paint (guard-on-big x0.12, PG-on-C extra
 *     x0.45, height gap >=20cm x0.08), fatigue, caps paint .20 (guard-on-big
 *     .04) / mid .10 / three .04.
 *   - Attribute anchoring (ratings2k.js, formula path): steal = 26 + spg*30
 *     (+4 if spg>=2, softCap 92-97); block = 20 + bpg*34 (+5 if bpg>=2.5,
 *     non-bigs capped at 70, softCap 93-98); defense = 38 + spg*8.5 + bpg*10
 *     + ... Both anchors use REAL PER-GAME rates, not per-36 (same shape as
 *     the §33 rebound anchor).
 * So the layers are: (a) level = possessions/shots x roll base rates,
 * (b) allocation = who gets picked to defend (matchup draw) x per-possession
 * chance slope in steal/block, (c) attribute anchoring of steal/block/defense.
 *
 * Part 1 (whole seasons, same protocol as §32-§34): 1995+1996, seed 1, via
 * createSeason + simUserNextGame with Math.random seeded. Real comparison =
 * roster.json rows for the same player-season (spg/bpg/tpg/mpg/gp -- rounded
 * per-game rates, labelled). Concentration on the SAME player pool both sides
 * (sim 12-man rosters matched to real rows, gp>=20), full-real-roster
 * reference alongside. For steals AND blocks separately:
 *   - team per-game level, top-1/top-2 share of team total, Gini of per-game
 *     and per-36 (rotation mpg>=10 both sides);
 *   - per-36 distribution (mean/sd/percentiles), sim-vs-real Spearman, named
 *     elite steal/block men, inflated/starved extremes, thirds by real per-36;
 *   - Spearman vs relevant attributes, sim vs real; position means; bins by
 *     attribute and by real per-36;
 *   - minutes vs per-minute counterfactual top-1 shares + Shapley split --
 *     RULE-DERIVED arithmetic on measured inputs, labelled.
 * Turnover sanity (free from the same season runs): team tov/game level vs
 * real tpg, matched pool. Nothing else about turnovers is measured here.
 *
 * Part 2 (mechanism ablation, 1996, paired seeds): 150 games, same matchups
 * and seeds per variant, mutating only this script's own team copies:
 *   base               untouched
 *   steal-neutral      steal = 50 for all (steal also feeds pickDefender
 *                      weight at 0.25x -- combined, labelled)
 *   block-neutral      block = 40 for all (block also feeds pickDefender vs
 *                      bigs at 0.35x -- combined, labelled)
 *   steal+block-neutral both (the whole per-possession attribute slope)
 *   defense-neutral    defense = 55 for all (defense feeds pickDefender
 *                      weight AND openness/make% -- combined, labelled)
 *   height-neutral     heightCm = 198 for all (height feeds block mismatch,
 *                      rebound, openness... -- combined, labelled)
 *   orders-neutral     balanced/normal/auto + manual (kills defFocus steal
 *                      bonuses + pickDefender order multipliers, but also
 *                      moves shot allocation -- combined, labelled)
 *   steal-skills-off   strips thief/lockdown/glove/sticky_wrap/death_wrap/
 *                      stopper_3d (they also tax ball-handler fatigue and
 *                      force unforced TOVs -- combined, labelled)
 *   block-skills-off   strips rim_protector/high_tower/block_artist/
 *                      positionless/spring_board (positionless/spring_board
 *                      do much else -- combined, labelled)
 * What cannot be isolated read-only: STEAL_BASE, the steal/block slopes, the
 * order/skill flat bonuses, pickDefender's weight shape and the on-ball-only
 * attribution itself live inside sim.js with no input switch (pickDefender is
 * not exported); the formula shapes are shown analytically instead (Part 3,
 * RULE-DERIVED; calcBlockChance IS exported and is evaluated directly).
 *
 * Usage: node scripts/measure/b35-steal-block-distribution.mjs [years=1995,1996] [seed=1]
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
import { GameSim, calcBlockChance } from "../../js/engine/sim.js";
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
const CHANNELS = [
  {
    key: "stl", label: "STEALS", simField: "stl", realField: "spg", per: "SPG", per36: "STL36",
    named: ["Gary Payton", "Mookie Blaylock", "Michael Jordan", "Scottie Pippen", "Jason Kidd", "John Stockton"],
    attrOf: (c) => `steal ${c?.steal} def ${c?.defense} spd ${c?.speed}`,
    attrs: [["steal", (c) => c.steal], ["defense", (c) => c.defense], ["speed", (c) => c.speed], ["iq", (c) => c.iq], ["heightCm", (c) => c.heightCm], ["OVR", (c) => overall(c)]],
    attrBin: ["by steal rating", (p) => p.card.steal, [0, 40, 55, 70, 85, 101]],
    realBin: ["by real STL36", (p) => p.real36, [0, 0.8, 1.2, 1.7, 2.3, 99]],
    inflatedMin: 0.8, starvedMin: 1.8,
  },
  {
    key: "blk", label: "BLOCKS", simField: "blk", realField: "bpg", per: "BPG", per36: "BLK36",
    named: ["Dikembe Mutombo", "Shawn Bradley", "David Robinson", "Hakeem Olajuwon", "Alonzo Mourning", "Shaquille O'Neal"],
    attrOf: (c) => `block ${c?.block} def ${c?.defense} ht ${c?.heightCm}`,
    attrs: [["block", (c) => c.block], ["defense", (c) => c.defense], ["heightCm", (c) => c.heightCm], ["strength", (c) => c.strength], ["speed", (c) => c.speed], ["OVR", (c) => overall(c)]],
    attrBin: ["by block rating", (p) => p.card.block, [0, 40, 55, 70, 85, 101]],
    realBin: ["by real BLK36", (p) => p.real36, [0, 0.5, 1, 1.8, 2.8, 99]],
    inflatedMin: 0.8, starvedMin: 2.0,
  },
];
const STEAL_SKILLS = ["thief", "lockdown", "glove", "sticky_wrap", "death_wrap", "stopper_3d"];
const BLOCK_SKILLS = ["rim_protector", "high_tower", "block_artist", "positionless", "spring_board"];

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
  console.log(`\n===== Part 1 · ${year} whole season, seed ${SEED} · matched pool ${base.length} players =====`);

  { // Turnover sanity only (free from the same runs): team level, matched pool.
    const byTeam = new Map();
    for (const p of base) byTeam.set(p.team, [...(byTeam.get(p.team) || []), p]);
    const teams = [...byTeam.values()].filter((ps) => ps.length >= 8);
    const simTov = mean(teams.map((ps) => sum(ps, (p) => p.stats.tov) / Math.max(...ps.map((p) => p.simGp))));
    const realTov = mean(teams.map((ps) => sum(ps, (p) => p.real.tpg * p.realGp) / Math.max(...ps.map((p) => p.realGp))));
    const simFga = mean(teams.map((ps) => sum(ps, (p) => p.stats.fga) / Math.max(...ps.map((p) => p.simGp))));
    const realFga = mean(teams.map((ps) => sum(ps, (p) => p.real.fga * p.realGp) / Math.max(...ps.map((p) => p.realGp))));
    console.log(`[turnover sanity] team tov/game (matched pool): sim ${f1(simTov)} vs real ${f1(realTov)} (ratio ${f2(simTov / realTov)}) · team FGA/game pace proxy: sim ${f1(simFga)} vs real ${f1(realFga)} (ratio ${f2(simFga / realFga)})`);
  }

  for (const ch of CHANNELS) {
    const players = base.map((p) => {
      const simTot = p.stats[ch.simField];
      const simPg = simTot / p.simGp;
      const realPg = p.real[ch.realField];
      return {
        ...p, simTot, simPg, realPg, realTot: realPg * p.realGp,
        sim36: p.simMpg > 0 ? (simPg / p.simMpg) * 36 : 0,
        real36: p.realMpg > 0 ? (realPg / p.realMpg) * 36 : 0,
      };
    });
    const byTeam = new Map();
    for (const p of players) byTeam.set(p.team, [...(byTeam.get(p.team) || []), p]);
    const teams = [...byTeam.entries()].filter(([, ps]) => ps.length >= 8);
    console.log(`\n--- ${ch.label} · ${year} · ${teams.length} teams ---`);

    const conc = { sim: [], real: [] };
    const ginis = { simGame: [], realGame: [], sim36: [], real36: [] };
    const teamLvl = { sim: [], real: [] };
    for (const [, ps] of teams) {
      conc.sim.push(topShares(ps.map((p) => p.simTot)));
      conc.real.push(topShares(ps.map((p) => p.realTot)));
      const rot = ps.filter((p) => p.simMpg >= 10 && p.realMpg >= 10);
      ginis.simGame.push(gini(rot.map((p) => p.simPg)));
      ginis.realGame.push(gini(rot.map((p) => p.realPg)));
      ginis.sim36.push(gini(rot.map((p) => p.sim36)));
      ginis.real36.push(gini(rot.map((p) => p.real36)));
      teamLvl.sim.push(sum(ps, (p) => p.simTot) / Math.max(...ps.map((p) => p.simGp)));
      teamLvl.real.push(sum(ps, (p) => p.realTot) / Math.max(...ps.map((p) => p.realGp)));
    }
    const realFull = [];
    {
      const byRealTeam = new Map();
      for (const r of ROWS.filter((x) => x.season === year && x.gp >= 20)) byRealTeam.set(r.team, [...(byRealTeam.get(r.team) || []), r]);
      for (const [, rs] of byRealTeam) if (rs.length >= 8) realFull.push(topShares(rs.map((r) => r[ch.realField] * r.gp)));
    }
    console.log(`team ${ch.key}/game level (matched pool): sim ${f2(mean(teamLvl.sim))} vs real ${f2(mean(teamLvl.real))} (ratio ${f2(mean(teamLvl.sim) / mean(teamLvl.real))})`);
    console.log(`team ${ch.key} share (matched pool, season totals): top1 sim ${pct(mean(conc.sim.map((c) => c.top1)))} vs real ${pct(mean(conc.real.map((c) => c.top1)))} · top2 sim ${pct(mean(conc.sim.map((c) => c.top2)))} vs real ${pct(mean(conc.real.map((c) => c.top2)))} · real full-roster top1 ${pct(mean(realFull.map((c) => c.top1)))} top2 ${pct(mean(realFull.map((c) => c.top2)))}`);
    console.log(`Gini (rotation mpg>=10 both): ${ch.per} sim ${f2(mean(ginis.simGame))} vs real ${f2(mean(ginis.realGame))} · ${ch.per36} sim ${f2(mean(ginis.sim36))} vs real ${f2(mean(ginis.real36))}`);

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
    console.log(`${ch.per36} distribution (n=${dist.length}, gp>=40 & mpg>=15 both): mean sim ${f2(mean(s36))} (sd ${f2(sd(s36))}) vs real ${f2(mean(r36))} (sd ${f2(sd(r36))})`);
    for (const q of [0.1, 0.25, 0.5, 0.75, 0.9, 0.95, 0.99]) {
      console.log(`  p${Math.round(q * 100)}: ${ch.per36} sim ${f2(quantile(s36, q))} vs real ${f2(quantile(r36, q))} · ratio p${Math.round(q * 100)} ${f2(quantile(ratio, q))} · ${ch.per} sim ${f2(quantile(sPg, q))} vs real ${f2(quantile(rPg, q))}`);
    }
    console.log(`  max: ${ch.per36} sim ${f2(s36[s36.length - 1])} vs real ${f2(r36[r36.length - 1])} · ${ch.per} sim ${f2(sPg[sPg.length - 1])} vs real ${f2(rPg[rPg.length - 1])}`);
    console.log(`  Spearman sim vs real: ${ch.per36} ${f2(spearman(dist.map((p) => p.sim36), dist.map((p) => p.real36)))} · ${ch.per} ${f2(spearman(dist.map((p) => p.simPg), dist.map((p) => p.realPg)))} · Pearson ${ch.per36} ${f2(pearson(dist.map((p) => p.sim36), dist.map((p) => p.real36)))}`);

    {
      const sorted = [...dist].sort((a, b) => a.real36 - b.real36);
      const t = Math.floor(sorted.length / 3);
      const thirds = [sorted.slice(0, t), sorted.slice(t, 2 * t), sorted.slice(2 * t)];
      console.log(`thirds by real ${ch.per36} (dist pool): ` + thirds.map((g, i) =>
        `${["bottom", "middle", "top"][i]} n=${g.length} real36 ${f2(mean(g.map((p) => p.real36)))} sim36 ${f2(mean(g.map((p) => p.sim36)))} ratio ${f2(mean(g.map((p) => p.sim36)) / mean(g.map((p) => p.real36)))}`).join(" · "));
    }

    const withCard = dist.filter((p) => p.card);
    console.log(`Spearman vs ${ch.per36} (sim | real): ` + ch.attrs.map(([k, fn]) =>
      `${k} ${f2(spearman(withCard.map((p) => fn(p.card)), withCard.map((p) => p.sim36)))}|${f2(spearman(withCard.map((p) => fn(p.card)), withCard.map((p) => p.real36)))}`).join(" · "));

    console.log(`by card pos (dist pool): ` + POS.map((pos) => {
      const ps = dist.filter((p) => p.pos === pos);
      return ps.length ? `${pos} n=${ps.length} sim36 ${f2(mean(ps.map((p) => p.sim36)))} real36 ${f2(mean(ps.map((p) => p.real36)))} ratio ${f2(mean(ps.map((p) => p.sim36)) / mean(ps.map((p) => p.real36)))}` : `${pos} n=0`;
    }).join(" · "));

    const binReport = ([label, keyFn, edges]) => {
      const lines = [];
      for (let i = 0; i < edges.length - 1; i++) {
        const bin = withCard.filter((p) => keyFn(p) >= edges[i] && keyFn(p) < edges[i + 1]);
        if (!bin.length) continue;
        lines.push(`[${edges[i]},${edges[i + 1]}) n=${bin.length} real36 ${f2(mean(bin.map((p) => p.real36)))} sim36 ${f2(mean(bin.map((p) => p.sim36)))} ratio ${f2(mean(bin.map((p) => p.sim36)) / mean(bin.map((p) => p.real36)))}`);
      }
      console.log(`${label}: ` + lines.join(" · "));
    };
    binReport(ch.attrBin);
    binReport(ch.realBin);

    console.log(`named elite: name · sim ${ch.per} (min/g, ${ch.per36}) vs real ${ch.per} (mpg, ${ch.per36})`);
    for (const name of ch.named) {
      const p = players.find((x) => x.name === name);
      if (!p) { console.log(`  ${name}: not in matched pool (gp<20 one side or not rostered)`); continue; }
      console.log(`  ${name} (${p.team}, pos ${p.pos}, ${ch.attrOf(p.card)}): sim ${f2(p.simPg)} (${f1(p.simMpg)}, ${f2(p.sim36)}) vs real ${f2(p.realPg)} (${f1(p.realMpg)}, ${f2(p.real36)})`);
    }
    const topSim = [...players].sort((a, b) => b.simPg - a.simPg).slice(0, 6);
    console.log(`top sim ${ch.per}: ` + topSim.map((p) => `${p.name} ${f2(p.simPg)} (real ${f2(p.realPg)})`).join(" · "));
    const inflated = players.filter((p) => p.realPg >= ch.inflatedMin && p.realMpg >= 20).sort((a, b) => b.sim36 / Math.max(0.01, b.real36) - a.sim36 / Math.max(0.01, a.real36)).slice(0, 6);
    console.log(`top sim/real ${ch.per36} ratio (real ${ch.per}>=${ch.inflatedMin}, mpg>=20): ` + inflated.map((p) => `${p.name} ${f2(p.sim36 / p.real36)}x (${f2(p.sim36)} vs ${f2(p.real36)}/36, pos ${p.pos}, ${ch.attrOf(p.card)})`).join(" · "));
    const starved = players.filter((p) => p.realPg >= ch.starvedMin && p.realMpg >= 20).sort((a, b) => a.sim36 / a.real36 - b.sim36 / b.real36).slice(0, 6);
    console.log(`lowest sim/real ${ch.per36} ratio (real ${ch.per}>=${ch.starvedMin}, mpg>=20): ` + starved.map((p) => `${p.name} ${f2(p.sim36 / p.real36)}x (${f2(p.sim36)} vs ${f2(p.real36)}/36, pos ${p.pos}, ${ch.attrOf(p.card)})`).join(" · "));
    const starvedAll = players.filter((p) => p.realMpg >= 25 && p.realPg >= ch.inflatedMin).sort((a, b) => a.sim36 / a.real36 - b.sim36 / b.real36).slice(0, 6);
    console.log(`lowest sim/real ${ch.per36} ratio (real mpg>=25, ${ch.per}>=${ch.inflatedMin}, all roles): ` + starvedAll.map((p) => `${p.name} ${f2(p.sim36 / p.real36)}x (${f2(p.simPg)} vs ${f2(p.realPg)} ${ch.per}, pos ${p.pos})`).join(" · "));
  }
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
  "steal-neutral": (p) => { p.steal = 50; },
  "block-neutral": (p) => { p.block = 40; },
  "steal+block-neutral": (p) => { p.steal = 50; p.block = 40; },
  "defense-neutral": (p) => { p.defense = 55; },
  "height-neutral": (p) => { p.heightCm = 198; },
  "orders-neutral": (p) => { p.orders = { usage: "balanced", action: "auto", attack: "auto", hunt: "auto", aggression: "normal", defFocus: "auto" }; p.ordersManual = true; },
  "steal-skills-off": (p) => { if (Array.isArray(p.skills)) p.skills = p.skills.filter((s) => !STEAL_SKILLS.includes(s)); },
  "block-skills-off": (p) => { if (Array.isArray(p.skills)) p.skills = p.skills.filter((s) => !BLOCK_SKILLS.includes(s)); },
};
const NAMED_STL = CHANNELS[0].named;
const NAMED_BLK = CHANNELS[1].named;

console.log(`\n===== Part 2 · ${ABL_YEAR} ablation, ${matchups.length} paired games per variant =====`);
for (const [variant, mutate] of Object.entries(VARIANTS)) {
  const teamAgg = new Map();
  let teamGames = 0, stlTotal = 0, blkTotal = 0, tovTotal = 0, rosterPlayers = 0, defOrderPlayers = 0, defOrderStl = 0;
  matchups.forEach(([homeMeta, awayMeta], g) => {
    withRng(seededStream(hashSeed(`b35stlblk-build|${g}`)), () => {
      const home = buildCpuTeamForYear(ABL_YEAR, homeMeta, new Set());
      const away = buildCpuTeamForYear(ABL_YEAR, awayMeta, new Set());
      for (const p of [...home.players, ...away.players]) mutate(p);
      const sim = new GameSim({
        home, away, youSide: "home", injuries: false, speed: 3,
        rng: seededStream(hashSeed(`b35stlblk|${g}`)),
        onEvent: () => {}, onTick: () => {}, onEnd: () => {},
      });
      sim.runFast();
      for (const side of [sim.home, sim.away]) {
        teamGames += 1;
        const tid = side.teamId || side.name;
        if (!teamAgg.has(tid)) teamAgg.set(tid, new Map());
        const agg = teamAgg.get(tid);
        for (const p of side.roster) {
          stlTotal += p.stats?.stl || 0;
          blkTotal += p.stats?.blk || 0;
          tovTotal += p.stats?.tov || 0;
          rosterPlayers += 1;
          const defOrder = ["deny", "onball", "smart", "allout"].includes(p.orders?.defFocus) || p.orders?.usage === "defend" || p.orders?.usage === "hustle";
          if (defOrder) { defOrderPlayers += 1; defOrderStl += p.stats?.stl || 0; }
          const a = agg.get(p.id) || { name: p.name, pos: p.pos, min: 0, stl: 0, blk: 0, games: 0 };
          a.min += p.stats?.min || 0; a.stl += p.stats?.stl || 0; a.blk += p.stats?.blk || 0; a.games += 1;
          agg.set(p.id, a);
        }
      }
    });
  });
  const out = {};
  for (const key of ["stl", "blk"]) {
    const top1s = [], top2s = [], ginis = [];
    for (const [, agg] of teamAgg) {
      const ps = [...agg.values()];
      const shares = topShares(ps.map((p) => p[key]));
      top1s.push(shares.top1); top2s.push(shares.top2);
      ginis.push(gini(ps.filter((p) => p.min >= 50).map((p) => p[key] / Math.max(1, p.games))));
    }
    out[key] = { top1: mean(top1s), top2: mean(top2s), gini: mean(ginis) };
  }
  const posAgg = new Map();
  const named = {};
  for (const [, agg] of teamAgg) {
    for (const p of agg.values()) {
      if (p.min < 50) continue;
      const a = posAgg.get(p.pos) || { min: 0, stl: 0, blk: 0, n: 0 };
      a.min += p.min; a.stl += p.stl; a.blk += p.blk; a.n += 1;
      posAgg.set(p.pos, a);
      if (NAMED_STL.includes(p.name) || NAMED_BLK.includes(p.name)) {
        named[p.name] = { spg: p.stl / p.games, stl36: (p.stl / p.min) * 36, bpg: p.blk / p.games, blk36: (p.blk / p.min) * 36, mpg: p.min / p.games };
      }
    }
  }
  console.log(`${variant}: team stl/g ${f2(stlTotal / teamGames)} blk/g ${f2(blkTotal / teamGames)} tov/g ${f1(tovTotal / teamGames)}` +
    ` · stl top1 ${pct(out.stl.top1)} top2 ${pct(out.stl.top2)} Gini(SPG) ${f2(out.stl.gini)}` +
    ` · blk top1 ${pct(out.blk.top1)} top2 ${pct(out.blk.top2)} Gini(BPG) ${f2(out.blk.gini)}` +
    ` · def-order slots ${pct(defOrderPlayers / rosterPlayers)} taking ${pct(defOrderStl / Math.max(1, stlTotal))} of stl`);
  console.log(`  STL36 by pos: ` + POS.map((pos) => { const a = posAgg.get(pos); return a ? `${pos} ${f2((a.stl / a.min) * 36)} (n=${a.n})` : `${pos} -`; }).join(" · ") +
    ` · BLK36 by pos: ` + POS.map((pos) => { const a = posAgg.get(pos); return a ? `${pos} ${f2((a.blk / a.min) * 36)}` : `${pos} -`; }).join(" · "));
  console.log(`  named steal men: ` + NAMED_STL.map((n) => named[n] ? `${n} ${f2(named[n].spg)} SPG (${f2(named[n].stl36)}/36, ${f1(named[n].mpg)} mpg)` : `${n} absent`).join(" · "));
  console.log(`  named block men: ` + NAMED_BLK.map((n) => named[n] ? `${n} ${f2(named[n].bpg)} BPG (${f2(named[n].blk36)}/36, ${f1(named[n].mpg)} mpg)` : `${n} absent`).join(" · "));
}

// ---------- Part 3: formula shapes [rule-derived] ----------
console.log(`\n===== Part 3 · formula shapes [rule-derived, formulas from sim.js/skills.js/ratings2k.js] =====`);
{
  // Steal chance: attribute slope vs flat order/skill bonuses.
  const stlBase = (steal) => 0.023 + steal * 0.00055;
  for (const steal of [26, 41, 56, 71, 86, 97]) {
    console.log(`steal rating ${steal} (real spg ~${f1((steal - 26) / 30)} by the anchor): STEAL_BASE+attribute term ${f2(100 * stlBase(steal))}% per possession`);
  }
  console.log(`steal top/bottom attribute ratio (97 vs 26, base+attribute only): ${f2(stlBase(97) / stlBase(26))}x · adding a typical (100-pass)*0.0005 with pass=60 (+2.0pt): ${f2((stlBase(97) + 0.02) / (stlBase(26) + 0.02))}x`);
  console.log(`flat bonuses in steal-rating equivalents (bonus / 0.00055): defFocus deny/onball/smart +0.018 = +${Math.round(0.018 / 0.00055)} rating pts · allout +0.028 = +${Math.round(0.028 / 0.00055)} · thief/death_wrap +0.022 = +${Math.round(0.022 / 0.00055)} · glove +0.015 = +${Math.round(0.015 / 0.00055)} · defPress 0.5 x0.028 = +${Math.round(0.014 / 0.00055)}`);
  console.log(`anchor check: real spg 0.5/1.0/1.5/2.0/2.5/3.0 -> steal rating ${[0.5, 1, 1.5, 2, 2.5, 3].map((s) => Math.round(26 + s * 30 + (s >= 2 ? 4 : 0))).join("/")} (per-game anchor, minutes not divided out)`);
}
{
  // Block chance via the exported calcBlockChance on synthetic same-size pairs.
  const mk = (pos, block, heightCm, strength = 60) => ({ pos, playPos: pos, block, heightCm, strength, skills: [], paint: 60 });
  for (const zone of ["paint", "mid", "three"]) {
    const baller = mk("C", 40, 213);
    const line = [20, 40, 60, 80, 95].map((blk) => {
      const def = mk("C", blk, 213);
      return `block ${blk} ${f2(100 * calcBlockChance(baller, def, { zone }, 0.4))}%`;
    });
    console.log(`calcBlockChance ${zone}, C-on-C same height, open 0.4, no skills/press: ` + line.join(" · "));
  }
  const ballerC = mk("C", 40, 213, 75);
  console.log(`paint mismatch (block 60 defender vs C baller 213cm/str75): C def 213cm ${f2(100 * calcBlockChance(ballerC, mk("C", 60, 213, 75), { zone: "paint" }, 0.4))}% · SF def 203cm ${f2(100 * calcBlockChance(ballerC, mk("SF", 60, 203, 60), { zone: "paint" }, 0.4))}% · PG def 188cm ${f2(100 * calcBlockChance(ballerC, mk("PG", 60, 188, 45), { zone: "paint" }, 0.4))}%`);
  console.log(`skill flat bonuses in block-rating equivalents (paint slope 0.00156): block_artist +0.04 = +${Math.round(0.04 / 0.00156)} rating pts · rim_protector +0.035 = +${Math.round(0.035 / 0.00156)} · high_tower +0.022 = +${Math.round(0.022 / 0.00156)}`);
  console.log(`anchor check: real bpg 0.5/1.0/1.5/2.0/2.5/3.0/4.0 -> block rating ${[0.5, 1, 1.5, 2, 2.5, 3, 4].map((b) => Math.round(20 + b * 34 + (b >= 2.5 ? 5 : 0))).join("/")} (non-bigs capped 70; per-game anchor)`);
}
{
  // pickDefender weight shape (reimplemented from sim.js, fatigue=1, no orders/plan).
  const wDef = (p, bp) => {
    const posBonus = p.pos === bp ? 20 : 0;
    let w = p.defense + p.steal * 0.25 + posBonus;
    if (["C", "PF"].includes(bp)) {
      w *= { C: 2.1, PF: 1.7, SF: 0.85, SG: 0.45, PG: 0.22 }[p.pos];
      w += p.block * 0.35 + (p.heightCm - 190) * 0.4 + p.strength * 0.15;
    } else if (["PG", "SG"].includes(bp)) {
      if (["PG", "SG"].includes(p.pos)) w *= 1.35;
      if (p.pos === "C") w *= 0.7;
    }
    return Math.max(1, w);
  };
  const lineup = [
    { pos: "PG", defense: 70, steal: 80, block: 30, heightCm: 188, strength: 45 },
    { pos: "SG", defense: 65, steal: 65, block: 35, heightCm: 196, strength: 55 },
    { pos: "SF", defense: 65, steal: 55, block: 45, heightCm: 203, strength: 65 },
    { pos: "PF", defense: 65, steal: 45, block: 60, heightCm: 208, strength: 75 },
    { pos: "C", defense: 75, steal: 40, block: 85, heightCm: 213, strength: 85 },
  ];
  for (const bp of ["PG", "C"]) {
    const ws = lineup.map((p) => wDef(p, bp));
    console.log(`pickDefender synthetic lineup vs ${bp} ball-handler (no orders): ` + lineup.map((p, i) => `${p.pos} ${pct(ws[i] / sum(ws))}`).join(" · "));
  }
  const pgAllout = wDef(lineup[0], "PG") * 1.95 * 1.45;
  const ws = lineup.map((p) => wDef(p, "PG"));
  console.log(`same vs PG with PG defFocus=allout (x1.95, plus all-out x1.45): PG share ${pct(pgAllout / (pgAllout + sum(ws.slice(1))))} (from ${pct(ws[0] / sum(ws))})`);
}
console.log(`\nnotes: counterfactuals + Part 3 are rule-derived (labelled); everything else measured on the current engine. Real = roster.json same player-season (spg/bpg/tpg are rounded per-game rates). STEAL_BASE, the steal/block slopes, flat order/skill bonuses, pickDefender shape and on-ball-only attribution have no read-only input switch and were not ablated; calcBlockChance is exported and evaluated directly in Part 3. Turnover line is a level sanity check only.`);
