/**
 * B35 §33 measurement (READ-ONLY): per-player rebound distribution, sim vs real.
 *
 * The original B35 screenshot anomalies included Karl Malone 18.5 rpg and
 * Scott Skiles 0.4 rpg (1994-95 awards page). Scoring/usage channels were
 * measured in §1-§32; the rebound channel never was. This script only
 * measures and locates layers. No production code/parameter is changed.
 *
 * Part 1 (whole seasons, same protocol as §26-§32): 1995+1996, seed 1, via
 * createSeason + simUserNextGame with Math.random seeded. Real comparison =
 * roster.json rows for the same player-season (rpg/mpg/gp). NOTE: roster.json
 * carries total rpg only -- there is NO real ORB/DRB split in the data source
 * this doc uses, so the offensive/defensive split is reported sim-only and
 * labelled as having no real counterpart (not invented).
 * Concentration on the SAME player pool both sides (sim 12-man rosters matched
 * to real rows, gp>=20), full-real-roster reference alongside:
 *   - team reb/game level, top-1/top-2 share of team rebounds, Gini of RPG
 *     and of reb/36 (rotation mpg>=10 both sides);
 *   - reb/36 distribution (mean/sd/percentiles), sim-vs-real Spearman,
 *     named Malone/Skiles/Rodman, inflated/starved extremes;
 *   - Spearman of reb/36 vs rebound/offReb/defReb/strength/heightCm/OVR/
 *     defense, sim vs real; position means; bins by rebound rating and by
 *     real reb/36;
 *   - minutes vs per-minute counterfactual top-1 shares + Shapley split
 *     (RULE-DERIVED arithmetic on measured inputs, labelled);
 *   - sim-only OREB share: league oreb/(oreb+dreb), per-position oreb share.
 *
 * Part 2 (mechanism ablation, 1996, paired seeds): 150 games, same matchups
 * and seeds per variant, mutating only this script's own team copies:
 *   base              untouched
 *   rating-neutral    rebound = offReb = defReb = 55 for all (also moves the
 *                     team ORB-rate size term, which reads p.rebound; orders
 *                     were already assigned at build time and stay -- labelled)
 *   split-neutral     offReb = defReb = rebound (removes the position
 *                     multipliers + strength/height add-ons in
 *                     deriveSubAttributes, keeps the rebound rating itself)
 *   orders-neutral    balanced/normal/auto + manual (kills hustle/crash
 *                     x1.85 OREB weight and lock_d all-out DREB x1.12, but
 *                     also moves shot allocation -- combined, labelled)
 *   physique-neutral  heightCm=198, strength=50 for all (combined: strength
 *                     also feeds scoring/defense elsewhere -- labelled)
 * What cannot be isolated read-only: the in-game diminishing-returns divisor
 * (stats.reb>=8) and skillReboundMult live inside reboundContestWeight with
 * no input switch; their shape is shown analytically instead (Part 3,
 * RULE-DERIVED: the exported weight function evaluated on synthetic players).
 *
 * Usage: node scripts/measure/b35-rebound-distribution.mjs [years=1995,1996] [seed=1]
 * Deterministic: fixed seeds everywhere, no timings in the output.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { seasonToCard, overall, deriveSubAttributes, PLAYERS } from "../../js/data/players.js";
import { seededStream, hashSeed } from "../../js/core/seededRandom.js";
import { createSeason, buildCpuTeamForYear, simUserNextGame } from "../../js/engine/season.js";
import { historicalSeason } from "../../js/data/historicalSeasons.js";
import { buildCareerSpanIndex } from "../../js/data/careerArc.js";
import { GameSim, reboundContestWeight } from "../../js/engine/sim.js";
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

const NAMED = ["Karl Malone", "Scott Skiles", "Dennis Rodman"];
const POS = ["PG", "SG", "SF", "PF", "C"];

for (const year of YEARS) {
  const st = playSeason(year, SEED);
  const realById = new Map(ROWS.filter((r) => r.season === year).map((r) => [r.id, r]));
  const cardById = new Map(PLAYERS.filter((p) => p.season === year).map((p) => [p.id, p]));
  const players = [];
  for (const row of Object.values(st.playerSeason)) {
    const real = realById.get(row.playerId);
    if (!real || row.stats.gp < 20 || real.gp < 20) continue;
    const simMpg = row.stats.min / row.stats.gp;
    const simRpg = row.stats.reb / row.stats.gp;
    players.push({
      id: row.playerId, name: row.name, team: row.teamId, pos: cardById.get(row.playerId)?.pos || real.pos, card: cardById.get(row.playerId),
      simFgaTot: row.stats.fga, simFgTot: row.stats.fg, realFga: real.fga, realFgPct: real.fg,
      simGp: row.stats.gp, simMpg, simRpg, sim36: simMpg > 0 ? (simRpg / simMpg) * 36 : 0,
      simRebTot: row.stats.reb, simOreb: row.stats.oreb || 0, simDreb: row.stats.dreb || 0,
      realGp: real.gp, realMpg: real.mpg, realRpg: real.rpg,
      real36: real.mpg > 0 ? (real.rpg / real.mpg) * 36 : 0,
    });
  }
  const byTeam = new Map();
  for (const p of players) byTeam.set(p.team, [...(byTeam.get(p.team) || []), p]);
  const teams = [...byTeam.entries()].filter(([, ps]) => ps.length >= 8);

  console.log(`\n===== Part 1 · ${year} whole season, seed ${SEED} · matched pool ${players.length} players, ${teams.length} teams =====`);

  const conc = { sim: [], real: [] };
  const ginis = { simGame: [], realGame: [], sim36: [], real36: [] };
  const teamReb = { sim: [], real: [] };
  for (const [, ps] of teams) {
    conc.sim.push(topShares(ps.map((p) => p.simRebTot)));
    conc.real.push(topShares(ps.map((p) => p.realRpg * p.realGp)));
    const rot = ps.filter((p) => p.simMpg >= 10 && p.realMpg >= 10);
    ginis.simGame.push(gini(rot.map((p) => p.simRpg)));
    ginis.realGame.push(gini(rot.map((p) => p.realRpg)));
    ginis.sim36.push(gini(rot.map((p) => p.sim36)));
    ginis.real36.push(gini(rot.map((p) => p.real36)));
    teamReb.sim.push(sum(ps, (p) => p.simRebTot) / Math.max(...ps.map((p) => p.simGp)));
    teamReb.real.push(sum(ps, (p) => p.realRpg * p.realGp) / Math.max(...ps.map((p) => p.realGp)));
  }
  const realFull = [];
  {
    const byRealTeam = new Map();
    for (const r of ROWS.filter((x) => x.season === year && x.gp >= 20)) byRealTeam.set(r.team, [...(byRealTeam.get(r.team) || []), r]);
    for (const [, rs] of byRealTeam) if (rs.length >= 8) realFull.push(topShares(rs.map((r) => r.rpg * r.gp)));
  }
  console.log(`team reb/game level (matched pool): sim ${f1(mean(teamReb.sim))} vs real ${f1(mean(teamReb.real))} (ratio ${f2(mean(teamReb.sim) / mean(teamReb.real))})`);
  { // Miss-volume context for the level: rebounds need misses. Real FG% is a rate in roster.json.
    const simFgaG = mean(teams.map(([, ps]) => sum(ps, (p) => p.simFgaTot) / Math.max(...ps.map((p) => p.simGp))));
    const simFgPct = sum(players, (p) => p.simFgTot) / Math.max(1, sum(players, (p) => p.simFgaTot));
    const realFgaG = mean(teams.map(([, ps]) => sum(ps, (p) => p.realFga * p.realGp) / Math.max(...ps.map((p) => p.realGp))));
    const realFgPct = sum(players, (p) => p.realFga * p.realGp * p.realFgPct) / Math.max(1, sum(players, (p) => p.realFga * p.realGp));
    console.log(`miss volume (matched pool): team FGA/game sim ${f1(simFgaG)} vs real ${f1(realFgaG)} · FG% sim ${pct(simFgPct)} vs real ${pct(realFgPct)} · missed FGA/game sim ${f1(simFgaG * (1 - simFgPct))} vs real ${f1(realFgaG * (1 - realFgPct))}`);
  }
  console.log(`team reb share (matched pool, season totals): top1 sim ${pct(mean(conc.sim.map((c) => c.top1)))} vs real ${pct(mean(conc.real.map((c) => c.top1)))} · top2 sim ${pct(mean(conc.sim.map((c) => c.top2)))} vs real ${pct(mean(conc.real.map((c) => c.top2)))} · real full-roster top1 ${pct(mean(realFull.map((c) => c.top1)))} top2 ${pct(mean(realFull.map((c) => c.top2)))}`);
  console.log(`Gini (rotation mpg>=10 both): RPG sim ${f2(mean(ginis.simGame))} vs real ${f2(mean(ginis.realGame))} · reb/36 sim ${f2(mean(ginis.sim36))} vs real ${f2(mean(ginis.real36))}`);

  // Counterfactual layer split (rule-derived): RPG = reb/36 * mpg/36.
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
  const ratio = dist.map((p) => p.sim36 / p.real36).sort((a, b) => a - b);
  const sRpg = dist.map((p) => p.simRpg).sort((a, b) => a - b);
  const rRpg = dist.map((p) => p.realRpg).sort((a, b) => a - b);
  console.log(`reb/36 distribution (n=${dist.length}, gp>=40 & mpg>=15 both): mean sim ${f1(mean(s36))} (sd ${f1(sd(s36))}) vs real ${f1(mean(r36))} (sd ${f1(sd(r36))})`);
  for (const q of [0.1, 0.25, 0.5, 0.75, 0.9, 0.95, 0.99]) {
    console.log(`  p${Math.round(q * 100)}: reb/36 sim ${f1(quantile(s36, q))} vs real ${f1(quantile(r36, q))} · ratio p${Math.round(q * 100)} ${f2(quantile(ratio, q))} · RPG sim ${f1(quantile(sRpg, q))} vs real ${f1(quantile(rRpg, q))}`);
  }
  console.log(`  max: reb/36 sim ${f1(s36[s36.length - 1])} vs real ${f1(r36[r36.length - 1])} · RPG sim ${f1(sRpg[sRpg.length - 1])} vs real ${f1(rRpg[rRpg.length - 1])}`);
  console.log(`  Spearman sim vs real: reb/36 ${f2(spearman(dist.map((p) => p.sim36), dist.map((p) => p.real36)))} · RPG ${f2(spearman(dist.map((p) => p.simRpg), dist.map((p) => p.realRpg)))} · Pearson reb/36 ${f2(pearson(dist.map((p) => p.sim36), dist.map((p) => p.real36)))}`);

  const withCard = dist.filter((p) => p.card);
  const attrs = [
    ["rebound", (c) => c.rebound], ["offReb", (c) => c.offReb], ["defReb", (c) => c.defReb],
    ["strength", (c) => c.strength], ["heightCm", (c) => c.heightCm], ["defense", (c) => c.defense],
    ["OVR", (c) => overall(c)],
  ];
  console.log(`Spearman vs reb/36 (sim | real): ` + attrs.map(([k, fn]) =>
    `${k} ${f2(spearman(withCard.map((p) => fn(p.card)), withCard.map((p) => p.sim36)))}|${f2(spearman(withCard.map((p) => fn(p.card)), withCard.map((p) => p.real36)))}`).join(" · "));

  console.log(`by card pos (dist pool): ` + POS.map((pos) => {
    const ps = dist.filter((p) => p.pos === pos);
    return ps.length ? `${pos} n=${ps.length} sim36 ${f1(mean(ps.map((p) => p.sim36)))} real36 ${f1(mean(ps.map((p) => p.real36)))} ratio ${f2(mean(ps.map((p) => p.sim36)) / mean(ps.map((p) => p.real36)))}` : `${pos} n=0`;
  }).join(" · "));

  const binReport = (label, keyFn, edges) => {
    const lines = [];
    for (let i = 0; i < edges.length - 1; i++) {
      const bin = withCard.filter((p) => keyFn(p) >= edges[i] && keyFn(p) < edges[i + 1]);
      if (!bin.length) continue;
      lines.push(`[${edges[i]},${edges[i + 1]}) n=${bin.length} real36 ${f1(mean(bin.map((p) => p.real36)))} sim36 ${f1(mean(bin.map((p) => p.sim36)))} ratio ${f2(mean(bin.map((p) => p.sim36)) / mean(bin.map((p) => p.real36)))}`);
    }
    console.log(`${label}: ` + lines.join(" · "));
  };
  binReport("by rebound rating", (p) => p.card.rebound, [0, 40, 55, 70, 85, 101]);
  binReport("by real reb/36", (p) => p.real36, [0, 4, 6, 8, 10, 99]);

  // Sim-only OREB/DREB split (no real counterpart in roster.json).
  const totO = sum(players, (p) => p.simOreb), totD = sum(players, (p) => p.simDreb);
  console.log(`sim-only split (NO real ORB/DRB in roster.json): league oreb/(oreb+dreb) ${pct(totO / (totO + totD))} · team oreb/game ${f1(totO / teams.length / 82)} dreb/game ${f1(totD / teams.length / 82)}`);
  console.log(`  oreb share of own reb by pos (sim only): ` + POS.map((pos) => {
    const ps = dist.filter((p) => p.pos === pos);
    const o = sum(ps, (p) => p.simOreb), d = sum(ps, (p) => p.simDreb);
    return `${pos} ${o + d ? pct(o / (o + d)) : "-"}`;
  }).join(" · "));

  console.log(`named (B35 screenshot): name · sim RPG (min/g, reb/36, oreb/g) vs real RPG (mpg, reb/36)`);
  for (const name of NAMED) {
    const p = players.find((x) => x.name === name);
    if (!p) { console.log(`  ${name}: not in matched pool (gp<20 one side or not rostered)`); continue; }
    console.log(`  ${name} (${p.team}, pos ${p.pos}, rebound ${p.card?.rebound} offReb ${p.card?.offReb} defReb ${p.card?.defReb}): sim ${f1(p.simRpg)} (${f1(p.simMpg)}, ${f1(p.sim36)}, oreb ${f1(p.simOreb / p.simGp)}) vs real ${f1(p.realRpg)} (${f1(p.realMpg)}, ${f1(p.real36)})`);
  }
  const topSim = [...players].sort((a, b) => b.simRpg - a.simRpg).slice(0, 6);
  console.log(`top sim RPG: ` + topSim.map((p) => `${p.name} ${f1(p.simRpg)} (real ${f1(p.realRpg)})`).join(" · "));
  const inflated = players.filter((p) => p.realRpg >= 4 && p.realMpg >= 20).sort((a, b) => b.sim36 / b.real36 - a.sim36 / a.real36).slice(0, 6);
  console.log(`top sim/real reb/36 ratio (real RPG>=4, mpg>=20): ` + inflated.map((p) => `${p.name} ${f2(p.sim36 / p.real36)}x (${f1(p.sim36)} vs ${f1(p.real36)}/36, pos ${p.pos}, rebound ${p.card?.rebound})`).join(" · "));
  const starved = players.filter((p) => p.realRpg >= 6 && p.realMpg >= 20).sort((a, b) => a.sim36 / a.real36 - b.sim36 / b.real36).slice(0, 6);
  console.log(`lowest sim/real reb/36 ratio (real RPG>=6, mpg>=20): ` + starved.map((p) => `${p.name} ${f2(p.sim36 / p.real36)}x (${f1(p.sim36)} vs ${f1(p.real36)}/36, pos ${p.pos}, rebound ${p.card?.rebound})`).join(" · "));
  const starvedGuard = players.filter((p) => p.realMpg >= 25 && p.realRpg >= 2).sort((a, b) => a.sim36 / a.real36 - b.sim36 / b.real36).slice(0, 6);
  console.log(`lowest sim/real reb/36 ratio (real mpg>=25, RPG>=2, all roles): ` + starvedGuard.map((p) => `${p.name} ${f2(p.sim36 / p.real36)}x (${f1(p.simRpg)} vs ${f1(p.realRpg)} RPG, pos ${p.pos})`).join(" · "));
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
  "rating-neutral": (p) => { p.rebound = 55; p.offReb = 55; p.defReb = 55; },
  "split-neutral": (p) => { p.offReb = p.rebound; p.defReb = p.rebound; },
  "orders-neutral": (p) => { p.orders = { usage: "balanced", action: "auto", attack: "auto", hunt: "auto", aggression: "normal", defFocus: "auto" }; p.ordersManual = true; },
  "physique-neutral": (p) => { p.heightCm = 198; p.strength = 50; },
};

console.log(`\n===== Part 2 · ${ABL_YEAR} ablation, ${matchups.length} paired games per variant =====`);
for (const [variant, mutate] of Object.entries(VARIANTS)) {
  const teamAgg = new Map();
  let teamGames = 0, teamRebTotal = 0, teamOrebTotal = 0, hustlePlayers = 0, rosterPlayers = 0, hustleOreb = 0;
  matchups.forEach(([homeMeta, awayMeta], g) => {
    withRng(seededStream(hashSeed(`b35reb-build|${g}`)), () => {
      const home = buildCpuTeamForYear(ABL_YEAR, homeMeta, new Set());
      const away = buildCpuTeamForYear(ABL_YEAR, awayMeta, new Set());
      for (const p of [...home.players, ...away.players]) mutate(p);
      const sim = new GameSim({
        home, away, youSide: "home", injuries: false, speed: 3,
        rng: seededStream(hashSeed(`b35reb|${g}`)),
        onEvent: () => {}, onTick: () => {}, onEnd: () => {},
      });
      sim.runFast();
      for (const side of [sim.home, sim.away]) {
        teamGames += 1;
        const tid = side.teamId || side.name;
        if (!teamAgg.has(tid)) teamAgg.set(tid, new Map());
        const agg = teamAgg.get(tid);
        for (const p of side.roster) {
          teamRebTotal += p.stats?.reb || 0;
          teamOrebTotal += p.stats?.oreb || 0;
          rosterPlayers += 1;
          const hustle = p.orders?.usage === "hustle" || p.orders?.action === "crash" || p.orders?.attack === "putback";
          if (hustle) { hustlePlayers += 1; hustleOreb += p.stats?.oreb || 0; }
          const a = agg.get(p.id) || { name: p.name, pos: p.pos, min: 0, reb: 0, oreb: 0, games: 0 };
          a.min += p.stats?.min || 0; a.reb += p.stats?.reb || 0; a.oreb += p.stats?.oreb || 0; a.games += 1;
          agg.set(p.id, a);
        }
      }
    });
  });
  const top1s = [], top2s = [], ginis = [];
  const posAgg = new Map();
  const named = {};
  for (const [, agg] of teamAgg) {
    const ps = [...agg.values()];
    const shares = topShares(ps.map((p) => p.reb));
    top1s.push(shares.top1); top2s.push(shares.top2);
    ginis.push(gini(ps.filter((p) => p.min >= 50).map((p) => p.reb / Math.max(1, p.games))));
    for (const p of ps) {
      if (p.min < 50) continue;
      const a = posAgg.get(p.pos) || { min: 0, reb: 0, n: 0 };
      a.min += p.min; a.reb += p.reb; a.n += 1;
      posAgg.set(p.pos, a);
      if (NAMED.includes(p.name)) named[p.name] = { reb36: p.min > 0 ? (p.reb / p.min) * 36 : 0, rpg: p.reb / p.games, mpg: p.min / p.games };
    }
  }
  console.log(`${variant}: team reb/g ${f1(teamRebTotal / teamGames)} · oreb share ${pct(teamOrebTotal / teamRebTotal)} · top1 ${pct(mean(top1s))} · top2 ${pct(mean(top2s))} · Gini(RPG) ${f2(mean(ginis))}` +
    ` · hustle-order slots ${pct(hustlePlayers / rosterPlayers)} taking ${pct(hustleOreb / Math.max(1, teamOrebTotal))} of OREB`);
  console.log(`  reb/36 by pos: ` + POS.map((pos) => { const a = posAgg.get(pos); return a ? `${pos} ${f1((a.reb / a.min) * 36)} (n=${a.n})` : `${pos} -`; }).join(" · ") +
    ` · named: ` + NAMED.map((n) => named[n] ? `${n} ${f1(named[n].rpg)} RPG (${f1(named[n].reb36)}/36, ${f1(named[n].mpg)} mpg)` : `${n} absent`).join(" · "));
}

// ---------- Part 3: weight-function shape [rule-derived] ----------
console.log(`\n===== Part 3 · reboundContestWeight shape [rule-derived, synthetic players, no skills/orders/fatigue] =====`);
const synth = (over) => ({ rebound: 50, offReb: 50, defReb: 50, heightCm: 198, strength: 50, defense: 50, offenseStyle: "balanced", intangibles: { motor: 50 }, orders: {}, stats: { reb: 0 }, ...over });
for (const rating of [20, 35, 50, 65, 80, 95]) {
  const p = synth({ rebound: rating, offReb: rating, defReb: rating });
  console.log(`rating ${rating}: OREB weight ${f1(reboundContestWeight(p, { offensive: true }))} · DREB weight ${f1(reboundContestWeight(p, { offensive: false }))}`);
}
{
  const pg = synth({ rebound: 35, offReb: 35, defReb: 35, heightCm: 188 });
  const c = synth({ rebound: 80, offReb: 80, defReb: 80, heightCm: 213, strength: 80 });
  console.log(`archetype ratio C(80,213cm,str80) / PG(35,188cm): OREB ${f2(reboundContestWeight(c, { offensive: true }) / reboundContestWeight(pg, { offensive: true }))}x · DREB ${f2(reboundContestWeight(c, { offensive: false }) / reboundContestWeight(pg, { offensive: false }))}x`);
  const sub = (pos, rebound) => deriveSubAttributes({ pos, three: 50, mid: 50, paint: 50, defense: 50, rebound, pass: 50, speed: 50, strength: 50, block: 50, steal: 50, scoring: 50, heightCm: 198, offenseStyle: "balanced" });
  for (const pos of POS) {
    const s = sub(pos, 60);
    console.log(`deriveSubAttributes rebound=60 pos ${pos}: offReb ${s.offReb} defReb ${s.defReb}`);
  }
  const dim = [0, 8, 12, 16, 20].map((already) => {
    const p = synth({ rebound: 80, offReb: 80, defReb: 80, stats: { reb: already } });
    return `already=${already} DREB w ${f1(reboundContestWeight(p, { offensive: false }))}`;
  });
  console.log(`diminishing returns (rating 80): ` + dim.join(" · "));
}
console.log(`\nnotes: counterfactuals + Part 3 are rule-derived (labelled); everything else measured on the current engine. Real = roster.json same player-season; roster.json has no ORB/DRB split, so no real split is reported.`);
