/**
 * B35 §34 measurement (READ-ONLY): per-player assist distribution, sim vs real.
 *
 * Scoring/usage (§32) and rebound (§33) channels were measured; the assist
 * channel never was. This script only measures and locates layers. No
 * production code/parameter is changed.
 *
 * Mechanism being measured (read-only code inspection, sim.js): on every made
 * FG an assist is recorded with probability 0.45 + teamChem*0.002, decided
 * independently of who actually passed/kicked out this possession; the
 * assister is then drawn by pickPasser from the other four on-court players
 * with weight (pass + 0.3*iq)^2/80, x1.45 for organize/drive_kick orders,
 * x skillPassWeight. So the layers are: (a) level = made-FG volume x assist
 * roll, (b) allocation = passer weight x minutes on court (scorer exclusion
 * is the only receiver-side term), (c) attribute anchoring of pass/iq.
 *
 * Part 1 (whole seasons, same protocol as §26-§33): 1995+1996, seed 1, via
 * createSeason + simUserNextGame with Math.random seeded. Real comparison =
 * roster.json rows for the same player-season (apg/mpg/gp; real made FG
 * derived as fga*fg% -- fg is a rounded rate in roster.json, labelled).
 * Concentration on the SAME player pool both sides (sim 12-man rosters
 * matched to real rows, gp>=20), full-real-roster reference alongside:
 *   - team ast/game level, assists per made FG, top-1/top-2 share of team
 *     assists, Gini of APG and of AP36 (rotation mpg>=10 both sides);
 *   - AP36 distribution (mean/sd/percentiles), sim-vs-real Spearman, named
 *     playmakers, inflated/starved extremes, thirds by real AP36;
 *   - Spearman of AP36 vs pass/iq/handle/scoring/three/OVR, sim vs real;
 *     position means; bins by pass rating and by real AP36;
 *   - minutes vs per-minute counterfactual top-1 shares + Shapley split,
 *     and level split (made-FG volume vs assist rate) -- RULE-DERIVED
 *     arithmetic on measured inputs, labelled.
 *
 * Part 2 (mechanism ablation, 1996, paired seeds): 150 games, same matchups
 * and seeds per variant, mutating only this script's own team copies:
 *   base              untouched
 *   pass-neutral      pass = 55 for all (pass also feeds ball-handling /
 *                     handler choice elsewhere -- combined, labelled)
 *   iq-neutral        iq = 55 for all (iq feeds much else -- combined)
 *   pass+iq-neutral   both 55 (the whole pickPasser attribute term)
 *   orders-neutral    balanced/normal/auto + manual (kills the organize/
 *                     drive_kick x1.45, but also moves shot allocation --
 *                     combined, labelled)
 *   pass-skills-off   strips the seven skillPassWeight skills (they have
 *                     other effects too, e.g. blind_pass kick bonus --
 *                     combined, labelled)
 * What cannot be isolated read-only: the assist roll itself
 * (0.45 + chem*0.002), the squared weight shape, and scorer exclusion live
 * inside sim.js with no input switch and pickPasser is not exported; the
 * weight shape is shown analytically instead (Part 3, RULE-DERIVED).
 * Receiver-choice/make-rate enter allocation only through made-FG volume,
 * scorer exclusion and who is on court -- there is no actual-pass record
 * to ablate against, stated rather than faked.
 *
 * Usage: node scripts/measure/b35-assist-distribution.mjs [years=1995,1996] [seed=1]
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
import { GameSim } from "../../js/engine/sim.js";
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

const NAMED = ["John Stockton", "Jason Kidd", "Gary Payton", "Anfernee Hardaway", "Scottie Pippen", "Mark Jackson"];
const POS = ["PG", "SG", "SF", "PF", "C"];
const PASS_SKILLS = ["dime_dropper", "soft_touch", "second_unit_engine", "qb_outlet", "floor_commander", "clean_dime", "blind_pass"];

for (const year of YEARS) {
  const st = playSeason(year, SEED);
  const realById = new Map(ROWS.filter((r) => r.season === year).map((r) => [r.id, r]));
  const cardById = new Map(PLAYERS.filter((p) => p.season === year).map((p) => [p.id, p]));
  const players = [];
  for (const row of Object.values(st.playerSeason)) {
    const real = realById.get(row.playerId);
    if (!real || row.stats.gp < 20 || real.gp < 20) continue;
    const simMpg = row.stats.min / row.stats.gp;
    const simApg = row.stats.ast / row.stats.gp;
    players.push({
      id: row.playerId, name: row.name, team: row.teamId, pos: cardById.get(row.playerId)?.pos || real.pos, card: cardById.get(row.playerId),
      simAstTot: row.stats.ast, simFgTot: row.stats.fg, simFgaTot: row.stats.fga,
      realAstTot: real.apg * real.gp, realFgTot: real.fga * real.fg * real.gp, // real FGM derived: fga x fg% (rounded rate)
      simGp: row.stats.gp, simMpg, simApg, sim36: simMpg > 0 ? (simApg / simMpg) * 36 : 0,
      realGp: real.gp, realMpg: real.mpg, realApg: real.apg,
      real36: real.mpg > 0 ? (real.apg / real.mpg) * 36 : 0,
    });
  }
  const byTeam = new Map();
  for (const p of players) byTeam.set(p.team, [...(byTeam.get(p.team) || []), p]);
  const teams = [...byTeam.entries()].filter(([, ps]) => ps.length >= 8);

  console.log(`\n===== Part 1 · ${year} whole season, seed ${SEED} · matched pool ${players.length} players, ${teams.length} teams =====`);

  const conc = { sim: [], real: [] };
  const ginis = { simGame: [], realGame: [], sim36: [], real36: [] };
  const teamAst = { sim: [], real: [] };
  for (const [, ps] of teams) {
    conc.sim.push(topShares(ps.map((p) => p.simAstTot)));
    conc.real.push(topShares(ps.map((p) => p.realAstTot)));
    const rot = ps.filter((p) => p.simMpg >= 10 && p.realMpg >= 10);
    ginis.simGame.push(gini(rot.map((p) => p.simApg)));
    ginis.realGame.push(gini(rot.map((p) => p.realApg)));
    ginis.sim36.push(gini(rot.map((p) => p.sim36)));
    ginis.real36.push(gini(rot.map((p) => p.real36)));
    teamAst.sim.push(sum(ps, (p) => p.simAstTot) / Math.max(...ps.map((p) => p.simGp)));
    teamAst.real.push(sum(ps, (p) => p.realAstTot) / Math.max(...ps.map((p) => p.realGp)));
  }
  const realFull = [];
  {
    const byRealTeam = new Map();
    for (const r of ROWS.filter((x) => x.season === year && x.gp >= 20)) byRealTeam.set(r.team, [...(byRealTeam.get(r.team) || []), r]);
    for (const [, rs] of byRealTeam) if (rs.length >= 8) realFull.push(topShares(rs.map((r) => r.apg * r.gp)));
  }
  console.log(`team ast/game level (matched pool): sim ${f1(mean(teamAst.sim))} vs real ${f1(mean(teamAst.real))} (ratio ${f2(mean(teamAst.sim) / mean(teamAst.real))})`);
  { // Level split: ast/game = made FG/game x assists per made FG.
    const simFgmG = mean(teams.map(([, ps]) => sum(ps, (p) => p.simFgTot) / Math.max(...ps.map((p) => p.simGp))));
    const realFgmG = mean(teams.map(([, ps]) => sum(ps, (p) => p.realFgTot) / Math.max(...ps.map((p) => p.realGp))));
    const simRate = sum(players, (p) => p.simAstTot) / Math.max(1, sum(players, (p) => p.simFgTot));
    const realRate = sum(players, (p) => p.realAstTot) / Math.max(1, sum(players, (p) => p.realFgTot));
    console.log(`assist rate (matched pool): made FG/game sim ${f1(simFgmG)} vs real ${f1(realFgmG)} (real FGM derived fga x fg%) · ast per made FG sim ${pct(simRate)} vs real ${pct(realRate)}`);
    console.log(`  level split [rule-derived]: sim ast/g ${f1(simFgmG * simRate)} = simFGM x realRate ${f1(simFgmG * realRate)} (volume-only) vs realFGM x simRate ${f1(realFgmG * simRate)} (rate-only) vs real ${f1(realFgmG * realRate)}`);
  }
  console.log(`team ast share (matched pool, season totals): top1 sim ${pct(mean(conc.sim.map((c) => c.top1)))} vs real ${pct(mean(conc.real.map((c) => c.top1)))} · top2 sim ${pct(mean(conc.sim.map((c) => c.top2)))} vs real ${pct(mean(conc.real.map((c) => c.top2)))} · real full-roster top1 ${pct(mean(realFull.map((c) => c.top1)))} top2 ${pct(mean(realFull.map((c) => c.top2)))}`);
  console.log(`Gini (rotation mpg>=10 both): APG sim ${f2(mean(ginis.simGame))} vs real ${f2(mean(ginis.realGame))} · AP36 sim ${f2(mean(ginis.sim36))} vs real ${f2(mean(ginis.real36))}`);

  // Counterfactual layer split (rule-derived): APG = AP36 * mpg/36.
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
  const sApg = dist.map((p) => p.simApg).sort((a, b) => a - b);
  const rApg = dist.map((p) => p.realApg).sort((a, b) => a - b);
  console.log(`AP36 distribution (n=${dist.length}, gp>=40 & mpg>=15 both): mean sim ${f1(mean(s36))} (sd ${f1(sd(s36))}) vs real ${f1(mean(r36))} (sd ${f1(sd(r36))})`);
  for (const q of [0.1, 0.25, 0.5, 0.75, 0.9, 0.95, 0.99]) {
    console.log(`  p${Math.round(q * 100)}: AP36 sim ${f1(quantile(s36, q))} vs real ${f1(quantile(r36, q))} · ratio p${Math.round(q * 100)} ${f2(quantile(ratio, q))} · APG sim ${f1(quantile(sApg, q))} vs real ${f1(quantile(rApg, q))}`);
  }
  console.log(`  max: AP36 sim ${f1(s36[s36.length - 1])} vs real ${f1(r36[r36.length - 1])} · APG sim ${f1(sApg[sApg.length - 1])} vs real ${f1(rApg[rApg.length - 1])}`);
  console.log(`  Spearman sim vs real: AP36 ${f2(spearman(dist.map((p) => p.sim36), dist.map((p) => p.real36)))} · APG ${f2(spearman(dist.map((p) => p.simApg), dist.map((p) => p.realApg)))} · Pearson AP36 ${f2(pearson(dist.map((p) => p.sim36), dist.map((p) => p.real36)))}`);

  // Thirds by real AP36 (the pickPasser comment's own yardstick).
  {
    const sorted = [...dist].sort((a, b) => a.real36 - b.real36);
    const t = Math.floor(sorted.length / 3);
    const thirds = [sorted.slice(0, t), sorted.slice(t, 2 * t), sorted.slice(2 * t)];
    console.log(`thirds by real AP36 (dist pool): ` + thirds.map((g, i) =>
      `${["bottom", "middle", "top"][i]} n=${g.length} real36 ${f1(mean(g.map((p) => p.real36)))} sim36 ${f1(mean(g.map((p) => p.sim36)))} ratio ${f2(mean(g.map((p) => p.sim36)) / mean(g.map((p) => p.real36)))}`).join(" · "));
  }

  const withCard = dist.filter((p) => p.card);
  const attrs = [
    ["pass", (c) => c.pass], ["iq", (c) => c.iq], ["handle", (c) => c.handle],
    ["scoring", (c) => c.scoring], ["three", (c) => c.three], ["OVR", (c) => overall(c)],
  ];
  console.log(`Spearman vs AP36 (sim | real): ` + attrs.map(([k, fn]) =>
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
  binReport("by pass rating", (p) => p.card.pass, [0, 40, 55, 70, 85, 101]);
  binReport("by real AP36", (p) => p.real36, [0, 2, 3.5, 5, 7, 99]);

  console.log(`named playmakers: name · sim APG (min/g, AP36) vs real APG (mpg, AP36)`);
  for (const name of NAMED) {
    const p = players.find((x) => x.name === name);
    if (!p) { console.log(`  ${name}: not in matched pool (gp<20 one side or not rostered)`); continue; }
    console.log(`  ${name} (${p.team}, pos ${p.pos}, pass ${p.card?.pass} iq ${p.card?.iq}): sim ${f1(p.simApg)} (${f1(p.simMpg)}, ${f1(p.sim36)}) vs real ${f1(p.realApg)} (${f1(p.realMpg)}, ${f1(p.real36)})`);
  }
  const topSim = [...players].sort((a, b) => b.simApg - a.simApg).slice(0, 6);
  console.log(`top sim APG: ` + topSim.map((p) => `${p.name} ${f1(p.simApg)} (real ${f1(p.realApg)})`).join(" · "));
  const inflated = players.filter((p) => p.realApg >= 2 && p.realMpg >= 20).sort((a, b) => b.sim36 / Math.max(0.01, b.real36) - a.sim36 / Math.max(0.01, a.real36)).slice(0, 6);
  console.log(`top sim/real AP36 ratio (real APG>=2, mpg>=20): ` + inflated.map((p) => `${p.name} ${f2(p.sim36 / p.real36)}x (${f1(p.sim36)} vs ${f1(p.real36)}/36, pos ${p.pos}, pass ${p.card?.pass})`).join(" · "));
  const starved = players.filter((p) => p.realApg >= 5 && p.realMpg >= 20).sort((a, b) => a.sim36 / a.real36 - b.sim36 / b.real36).slice(0, 6);
  console.log(`lowest sim/real AP36 ratio (real APG>=5, mpg>=20): ` + starved.map((p) => `${p.name} ${f2(p.sim36 / p.real36)}x (${f1(p.sim36)} vs ${f1(p.real36)}/36, pos ${p.pos}, pass ${p.card?.pass})`).join(" · "));
  const starvedAll = players.filter((p) => p.realMpg >= 25 && p.realApg >= 2).sort((a, b) => a.sim36 / a.real36 - b.sim36 / b.real36).slice(0, 6);
  console.log(`lowest sim/real AP36 ratio (real mpg>=25, APG>=2, all roles): ` + starvedAll.map((p) => `${p.name} ${f2(p.sim36 / p.real36)}x (${f1(p.simApg)} vs ${f1(p.realApg)} APG, pos ${p.pos})`).join(" · "));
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
  "pass-neutral": (p) => { p.pass = 55; },
  "iq-neutral": (p) => { p.iq = 55; },
  "pass+iq-neutral": (p) => { p.pass = 55; p.iq = 55; },
  "orders-neutral": (p) => { p.orders = { usage: "balanced", action: "auto", attack: "auto", hunt: "auto", aggression: "normal", defFocus: "auto" }; p.ordersManual = true; },
  "pass-skills-off": (p) => { if (Array.isArray(p.skills)) p.skills = p.skills.filter((s) => !PASS_SKILLS.includes(s)); },
};

console.log(`\n===== Part 2 · ${ABL_YEAR} ablation, ${matchups.length} paired games per variant =====`);
for (const [variant, mutate] of Object.entries(VARIANTS)) {
  const teamAgg = new Map();
  let teamGames = 0, teamAstTotal = 0, teamFgmTotal = 0, orgPlayers = 0, rosterPlayers = 0, orgAst = 0;
  matchups.forEach(([homeMeta, awayMeta], g) => {
    withRng(seededStream(hashSeed(`b35ast-build|${g}`)), () => {
      const home = buildCpuTeamForYear(ABL_YEAR, homeMeta, new Set());
      const away = buildCpuTeamForYear(ABL_YEAR, awayMeta, new Set());
      for (const p of [...home.players, ...away.players]) mutate(p);
      const sim = new GameSim({
        home, away, youSide: "home", injuries: false, speed: 3,
        rng: seededStream(hashSeed(`b35ast|${g}`)),
        onEvent: () => {}, onTick: () => {}, onEnd: () => {},
      });
      sim.runFast();
      for (const side of [sim.home, sim.away]) {
        teamGames += 1;
        const tid = side.teamId || side.name;
        if (!teamAgg.has(tid)) teamAgg.set(tid, new Map());
        const agg = teamAgg.get(tid);
        for (const p of side.roster) {
          teamAstTotal += p.stats?.ast || 0;
          teamFgmTotal += p.stats?.fgm || 0;
          rosterPlayers += 1;
          const org = p.orders?.usage === "organize" || p.orders?.action === "drive_kick";
          if (org) { orgPlayers += 1; orgAst += p.stats?.ast || 0; }
          const a = agg.get(p.id) || { name: p.name, pos: p.pos, min: 0, ast: 0, games: 0 };
          a.min += p.stats?.min || 0; a.ast += p.stats?.ast || 0; a.games += 1;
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
    const shares = topShares(ps.map((p) => p.ast));
    top1s.push(shares.top1); top2s.push(shares.top2);
    ginis.push(gini(ps.filter((p) => p.min >= 50).map((p) => p.ast / Math.max(1, p.games))));
    for (const p of ps) {
      if (p.min < 50) continue;
      const a = posAgg.get(p.pos) || { min: 0, ast: 0, n: 0 };
      a.min += p.min; a.ast += p.ast; a.n += 1;
      posAgg.set(p.pos, a);
      if (NAMED.includes(p.name)) named[p.name] = { ast36: p.min > 0 ? (p.ast / p.min) * 36 : 0, apg: p.ast / p.games, mpg: p.min / p.games };
    }
  }
  console.log(`${variant}: team ast/g ${f1(teamAstTotal / teamGames)} · ast/FGM ${pct(teamAstTotal / Math.max(1, teamFgmTotal))} · top1 ${pct(mean(top1s))} · top2 ${pct(mean(top2s))} · Gini(APG) ${f2(mean(ginis))}` +
    ` · organize-order slots ${pct(orgPlayers / rosterPlayers)} taking ${pct(orgAst / Math.max(1, teamAstTotal))} of ast`);
  console.log(`  AP36 by pos: ` + POS.map((pos) => { const a = posAgg.get(pos); return a ? `${pos} ${f1((a.ast / a.min) * 36)} (n=${a.n})` : `${pos} -`; }).join(" · ") +
    ` · named: ` + NAMED.map((n) => named[n] ? `${n} ${f1(named[n].apg)} APG (${f1(named[n].ast36)}/36, ${f1(named[n].mpg)} mpg)` : `${n} absent`).join(" · "));
}

// ---------- Part 3: weight-function shape [rule-derived] ----------
console.log(`\n===== Part 3 · pickPasser weight shape [rule-derived, formula from sim.js: (pass+0.3*iq)^2/80] =====`);
const weight = (pass, iq) => (pass + iq * 0.3) ** 2 / 80;
for (const [pass, iq] of [[30, 45], [45, 55], [55, 60], [70, 70], [85, 80], [95, 90]]) {
  console.log(`pass ${pass} iq ${iq}: weight ${f1(weight(pass, iq))}`);
}
{
  const pg = weight(90, 85), others = [weight(60, 65), weight(55, 60), weight(45, 55), weight(35, 50)];
  const share = pg / (pg + sum(others));
  console.log(`synthetic lineup share: PG(pass90,iq85) among SG60/SF55/PF45/C35 (iq 65/60/55/50): ${pct(share)} of assists on makes by teammates; with organize x1.45: ${pct((pg * 1.45) / (pg * 1.45 + sum(others)))}; with organize+dime_dropper x1.35: ${pct((pg * 1.45 * 1.35) / (pg * 1.45 * 1.35 + sum(others)))}`);
  const flat = weight(55, 55);
  console.log(`same lineup all pass=iq=55: each ${pct(flat / (5 * flat))} (scorer excluded, so 4 candidates -> ${pct(1 / 4)} each)`);
  console.log(`weight ratio pass95/iq90 vs pass35/iq50: ${f2(weight(95, 90) / weight(35, 50))}x · pass70/iq70 vs pass45/iq55: ${f2(weight(70, 70) / weight(45, 55))}x`);
}
console.log(`\nnotes: counterfactuals + level split + Part 3 are rule-derived (labelled); everything else measured on the current engine. Real = roster.json same player-season; real FGM derived as fga x fg% (rounded rate). Assist roll (0.45+chem*0.002), squared shape and scorer exclusion have no read-only input switch and were not ablated.`);
