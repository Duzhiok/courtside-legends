/**
 * B35 §32 measurement (READ-ONLY): where does shot-usage concentration come from?
 *
 * §31 left one unresolved item: Miller takes 24.3 FGA/game in sim vs 14.0 real
 * (2026-11-24 numbers; the engine has moved since, this script re-measures the
 * current baseline) -- "the engine concentrates shots on stars". The make-rate
 * round is done; this script only measures and locates the usage layer. No
 * production code is modified and no balance change is proposed as implemented.
 *
 * Part 1 (whole seasons, same protocol as §26-§31): 1995+1996, seed 1, via
 * scripts/sim/b35-season-stats.mjs's harness (createSeason + simUserNextGame,
 * Math.random seeded). Real comparison = roster.json rows for the same
 * player-season (fga/mpg/gp per game). Concentration is computed on the SAME
 * player pool both sides (the sim's 12-man team rosters, matched to real rows),
 * so roster truncation cannot manufacture a gap; a full-real-roster reference
 * is printed alongside.
 *   - team top-1 / top-2 share of team FGA (season totals), Gini of FGA/game
 *     and of FGA/36 over rotation players (mpg >= 10 both sides);
 *   - individual FGA/36 percentiles sim vs real, named extremes from §30/§31;
 *   - Spearman of FGA/36 vs OVR / scoring / three / shotTend / appetite ratio,
 *     sim vs real, plus binned means by appetite ratio and by scoring;
 *   - layer split minutes vs per-minute usage: counterfactual team shares
 *     (sim FGA/36 x real mpg, real FGA/36 x sim mpg) with a Shapley split of
 *     the top-1-share gap. Counterfactuals are RULE-DERIVED (arithmetic on
 *     measured inputs), labelled as such in the output.
 *
 * Part 2 (mechanism ablation, 1996, paired seeds): 150 games, same matchups
 * and seeds for every variant. Variants mutate only the measure script's own
 * team copies (orders / raw volume / scoring / threeTend inputs) -- the engine
 * code and parameters are untouched:
 *   base              untouched copies; also driven step-by-step for the event
 *                     stream (received vs self-created FGA, re-pass gate count)
 *   orders-neutral    every player's orders = balanced/normal/auto (manual)
 *   appetite-neutral  raw fga/tpa/ppg rescaled so shotAppetiteRatio = 1 for all
 *                     (also moves the pace anchor and the orders volume guard;
 *                     labelled combined, shares are the metric, not levels)
 *   appetite-proportional  raw volume x0.45 for all: every ratio drops below
 *                     the shotAppetite cap of 1, so touch weights become
 *                     (shrunk-)proportional to real FGA/36 -- a read-only
 *                     proxy for removing the cap, NOT the cap removal itself
 *   scoring-neutral   scoring = 72 for all (orders recompute on top: combined)
 *   threeTend-neutral threeTend = 40 for all (kick-out shooter term + zone mix)
 *   gate-forced       recommended orders kept but aggression=low + ordersManual,
 *                     so the B76 gate lift is off and the re-pass gate can fire
 *                     for everyone equally
 * What cannot be isolated read-only is said in the doc (§32), not guessed here:
 * pickBallHandler vs kickToTeammate weights share inputs and neither is
 * exported, so their split is bounded by the event stream + ablations only.
 *
 * Usage: node scripts/measure/b35-usage-concentration.mjs [years=1995,1996] [seed=1]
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
import { shotAppetiteRatio } from "../../js/engine/shotAppetite.js";
import { recommendPlayerOrders } from "../../js/engine/gameplan.js";
import { GameSim } from "../../js/engine/sim.js";
import { withRng } from "../../js/core/rng.js";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROWS = JSON.parse(readFileSync(join(HERE, "../../js/data/roster.json"), "utf8")).players;
buildCareerSpanIndex(ROWS);
const YEARS = (process.argv[2] || "1995,1996").split(",").map(Number);
const SEED = Number(process.argv[3] || 1);

const sum = (a, f = (x) => x) => a.reduce((s, x) => s + f(x), 0);
const mean = (a) => (a.length ? sum(a) / a.length : NaN);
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

const NAMED = ["Reggie Miller", "Dale Ellis", "Byron Scott", "Tracy Murray", "Wesley Person", "Dennis Scott", "Lamond Murray"];

for (const year of YEARS) {
  const st = playSeason(year, SEED);
  const realById = new Map(ROWS.filter((r) => r.season === year).map((r) => [r.id, r]));
  const cardById = new Map(PLAYERS.filter((p) => p.season === year).map((p) => [p.id, p]));
  // Matched pool: sim season row + real row, both gp >= 20.
  const players = [];
  for (const row of Object.values(st.playerSeason)) {
    const real = realById.get(row.playerId);
    if (!real || row.stats.gp < 20 || real.gp < 20) continue;
    const simMpg = row.stats.min / row.stats.gp;
    const simFga = row.stats.fga / row.stats.gp;
    players.push({
      id: row.playerId, name: row.name, team: row.teamId, card: cardById.get(row.playerId),
      simGp: row.stats.gp, simMpg, simFga, sim36: simMpg > 0 ? (simFga / simMpg) * 36 : 0,
      simPts: row.stats.pts / row.stats.gp, simFgaTot: row.stats.fga,
      realGp: real.gp, realMpg: real.mpg, realFga: real.fga,
      real36: real.mpg > 0 ? (real.fga / real.mpg) * 36 : 0, realPts: real.ppg,
    });
  }
  const byTeam = new Map();
  for (const p of players) byTeam.set(p.team, [...(byTeam.get(p.team) || []), p]);
  const teams = [...byTeam.entries()].filter(([, ps]) => ps.length >= 8);

  console.log(`\n===== Part 1 · ${year} whole season, seed ${SEED} · matched pool ${players.length} players, ${teams.length} teams =====`);

  // Team concentration: season-total shares on the matched pool.
  const conc = { sim: [], real: [] };
  const ginis = { simGame: [], realGame: [], sim36: [], real36: [] };
  const teamFga = { sim: [], real: [] };
  for (const [, ps] of teams) {
    conc.sim.push(topShares(ps.map((p) => p.simFgaTot)));
    conc.real.push(topShares(ps.map((p) => p.realFga * p.realGp)));
    const rot = ps.filter((p) => p.simMpg >= 10 && p.realMpg >= 10);
    ginis.simGame.push(gini(rot.map((p) => p.simFga)));
    ginis.realGame.push(gini(rot.map((p) => p.realFga)));
    ginis.sim36.push(gini(rot.map((p) => p.sim36)));
    ginis.real36.push(gini(rot.map((p) => p.real36)));
    teamFga.sim.push(sum(ps, (p) => p.simFgaTot) / Math.max(...ps.map((p) => p.simGp)));
    teamFga.real.push(sum(ps, (p) => p.realFga * p.realGp) / Math.max(...ps.map((p) => p.realGp)));
  }
  // Full real roster reference (all roster.json rows of the team, gp >= 20).
  const realFull = [];
  {
    const byRealTeam = new Map();
    for (const r of ROWS.filter((x) => x.season === year && x.gp >= 20)) byRealTeam.set(r.team, [...(byRealTeam.get(r.team) || []), r]);
    for (const [, rs] of byRealTeam) if (rs.length >= 8) realFull.push(topShares(rs.map((r) => r.fga * r.gp)));
  }
  console.log(`team FGA share (matched pool, season totals): top1 sim ${pct(mean(conc.sim.map((c) => c.top1)))} vs real ${pct(mean(conc.real.map((c) => c.top1)))} · top2 sim ${pct(mean(conc.sim.map((c) => c.top2)))} vs real ${pct(mean(conc.real.map((c) => c.top2)))} · real full-roster top1 ${pct(mean(realFull.map((c) => c.top1)))} top2 ${pct(mean(realFull.map((c) => c.top2)))}`);
  console.log(`Gini (rotation mpg>=10 both): FGA/game sim ${f2(mean(ginis.simGame))} vs real ${f2(mean(ginis.realGame))} · FGA/36 sim ${f2(mean(ginis.sim36))} vs real ${f2(mean(ginis.real36))}`);
  console.log(`team FGA/game level (matched pool): sim ${f1(mean(teamFga.sim))} vs real ${f1(mean(teamFga.real))}`);

  // Counterfactual layer split (rule-derived): per-game FGA = FGA/36 * mpg/36.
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
  console.log(`  gap sim-real ${f1(100 * (mSS - mRR))}pt = per-minute usage ${f1(100 * perMinShapley)}pt + minutes ${f1(100 * minutesShapley)}pt (Shapley over both paths)`);

  // Minutes layer on its own.
  const rotAll = players.filter((p) => p.simMpg >= 10 && p.realMpg >= 10);
  console.log(`minutes: Spearman sim mpg vs real mpg ${f2(spearman(players.map((p) => p.simMpg), players.map((p) => p.realMpg)))} · mean |sim-real| mpg (rotation) ${f1(mean(rotAll.map((p) => Math.abs(p.simMpg - p.realMpg))))} · rotation mean mpg sim ${f1(mean(rotAll.map((p) => p.simMpg)))} vs real ${f1(mean(rotAll.map((p) => p.realMpg)))}`);

  // FGA/36 distribution.
  const dist = players.filter((p) => p.simGp >= 40 && p.realGp >= 40 && p.simMpg >= 15 && p.realMpg >= 15);
  const s36 = dist.map((p) => p.sim36).sort((a, b) => a - b);
  const r36 = dist.map((p) => p.real36).sort((a, b) => a - b);
  const ratio = dist.map((p) => p.sim36 / p.real36).sort((a, b) => a - b);
  console.log(`FGA/36 distribution (n=${dist.length}, gp>=40 & mpg>=15 both):`);
  for (const q of [0.1, 0.25, 0.5, 0.75, 0.9, 0.95, 0.99]) {
    console.log(`  p${Math.round(q * 100)}: sim ${f1(quantile(s36, q))} vs real ${f1(quantile(r36, q))} · sim/real ratio p${Math.round(q * 100)} ${f2(quantile(ratio, q))}`);
  }
  console.log(`  max: sim ${f1(s36[s36.length - 1])} vs real ${f1(r36[r36.length - 1])} · Spearman sim36 vs real36 ${f2(spearman(dist.map((p) => p.sim36), dist.map((p) => p.real36)))}`);

  // What usage tracks: attributes vs FGA/36, sim vs real.
  const withCard = dist.filter((p) => p.card);
  const attrs = [
    ["OVR", (c) => overall(c)], ["scoring", (c) => c.scoring], ["three", (c) => c.three],
    ["shotTend", (c) => c.shotTend], ["appetiteRatio", (c) => shotAppetiteRatio(c)], ["pass", (c) => c.pass],
  ];
  console.log(`Spearman vs FGA/36 (sim | real): ` + attrs.map(([k, fn]) =>
    `${k} ${f2(spearman(withCard.map((p) => fn(p.card)), withCard.map((p) => p.sim36)))}|${f2(spearman(withCard.map((p) => fn(p.card)), withCard.map((p) => p.real36)))}`).join(" · "));

  const binReport = (label, keyFn, edges) => {
    const lines = [];
    for (let i = 0; i < edges.length - 1; i++) {
      const bin = withCard.filter((p) => keyFn(p) >= edges[i] && keyFn(p) < edges[i + 1]);
      if (!bin.length) continue;
      lines.push(`[${edges[i]},${edges[i + 1]}) n=${bin.length} real36 ${f1(mean(bin.map((p) => p.real36)))} sim36 ${f1(mean(bin.map((p) => p.sim36)))} ratio ${f2(mean(bin.map((p) => p.sim36)) / mean(bin.map((p) => p.real36)))}`);
    }
    console.log(`${label}: ` + lines.join(" · "));
  };
  binReport("by appetiteRatio", (p) => shotAppetiteRatio(p.card), [0, 0.6, 0.8, 1.0, 1.2, 99]);
  binReport("by scoring", (p) => p.card.scoring, [0, 70, 80, 88, 99]);

  // Named extremes (§30/§31) + current extremes.
  console.log(`named (§30/§31): name · sim FGA/g (min/g, FGA/36, pts) vs real FGA/g (mpg, FGA/36, ppg)`);
  for (const name of NAMED) {
    const p = players.find((x) => x.name === name);
    if (!p) { console.log(`  ${name}: not in matched pool`); continue; }
    console.log(`  ${name} (${p.team}): sim ${f1(p.simFga)} (${f1(p.simMpg)}, ${f1(p.sim36)}, ${f1(p.simPts)}) vs real ${f1(p.realFga)} (${f1(p.realMpg)}, ${f1(p.real36)}, ${f1(p.realPts)})`);
  }
  const topSim = [...players].sort((a, b) => b.simFga - a.simFga).slice(0, 6);
  console.log(`top sim FGA/g: ` + topSim.map((p) => `${p.name} ${f1(p.simFga)} (real ${f1(p.realFga)})`).join(" · "));
  const inflated = players.filter((p) => p.realFga >= 8).sort((a, b) => b.simFga / b.realFga - a.simFga / a.realFga).slice(0, 6);
  console.log(`top sim/real FGA/g ratio (real>=8): ` + inflated.map((p) => `${p.name} ${f2(p.simFga / p.realFga)}x (${f1(p.simFga)} vs ${f1(p.realFga)})`).join(" · "));
  const starved = players.filter((p) => p.realFga >= 12).sort((a, b) => a.simFga / a.realFga - b.simFga / b.realFga).slice(0, 6);
  console.log(`lowest sim/real FGA/g ratio (real>=12): ` + starved.map((p) => `${p.name} ${f2(p.simFga / p.realFga)}x (${f1(p.simFga)} vs ${f1(p.realFga)})`).join(" · "));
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
const scaleRaw = (p, k) => { if (p.raw) p.raw = { ...p.raw, fga: p.raw.fga * k, tpa: (p.raw.tpa || 0) * k, ppg: (p.raw.ppg || 0) * k }; };
const VARIANTS = {
  base: () => {},
  "orders-neutral": (p) => { p.orders = { usage: "balanced", action: "auto", attack: "auto", hunt: "auto", aggression: "normal", defFocus: "auto" }; p.ordersManual = true; },
  "appetite-neutral": (p) => { if (p.raw?.mpg > 0 && p.raw?.fga > 0) scaleRaw(p, (13 * p.raw.mpg) / 36 / p.raw.fga); },
  "appetite-proportional": (p) => scaleRaw(p, 0.45),
  "scoring-neutral": (p) => { p.scoring = 72; },
  "threeTend-neutral": (p) => { p.threeTend = 40; },
  "gate-forced": (p) => { p.orders = { ...recommendPlayerOrders(p), aggression: "low" }; p.ordersManual = true; },
};

console.log(`\n===== Part 2 · ${ABL_YEAR} ablation, ${matchups.length} paired games per variant =====`);
for (const [variant, mutate] of Object.entries(VARIANTS)) {
  const teamAgg = new Map(); // teamId -> Map playerId -> {name,min,fga,games}
  let teamGames = 0, teamFgaTotal = 0;
  // Event instrumentation on the base variant only (step-driven; runFast is quiet).
  const ev = { fga: 0, received: 0, repass: 0, kick: 0, millerFga: 0, millerReceived: 0, topScoringFga: 0, topScoringReceived: 0 };
  matchups.forEach(([homeMeta, awayMeta], g) => {
    // Team building (coach fill) rolls Math.random outside GameSim's rng, so the
    // whole game -- build + sim -- runs under one seeded source, paired across variants.
    withRng(seededStream(hashSeed(`b35usage-build|${g}`)), () => {
    const home = buildCpuTeamForYear(ABL_YEAR, homeMeta, new Set());
    const away = buildCpuTeamForYear(ABL_YEAR, awayMeta, new Set());
    for (const p of [...home.players, ...away.players]) mutate(p);
    const events = variant === "base" ? [] : null;
    const sim = new GameSim({
      home, away, youSide: "home", injuries: false, speed: 3,
      rng: seededStream(hashSeed(`b35usage|${g}`)),
      onEvent: events ? (e) => events.push(e) : () => {}, onTick: () => {}, onEnd: () => {},
    });
    if (events) {
      let steps = 0;
      sim.running = true;
      while (sim.running && steps < 4000) { sim.step(); steps += 1; if (sim.paused) sim.setPaused(false); }
      const byId = new Map([...sim.home.roster, ...sim.away.roster].map((p) => [p.id, p]));
      const scoringSorted = [...byId.values()].map((p) => p.scoring || 0).sort((a, b) => a - b);
      const topScoringCut = quantile(scoringSorted, 0.75);
      let segReceiver = null, lastPossession = null;
      for (const e of events) {
        if (lastPossession !== null && e.possession !== lastPossession) segReceiver = null;
        lastPossession = e.possession;
        if (e.meta?.pass?.receiverId && e.meta.pass.kind !== "assist") {
          segReceiver = e.meta.pass.receiverId;
          if (e.meta.pass.kind === "repass") ev.repass += 1;
          if (e.meta.pass.kind === "kick") ev.kick += 1;
        } else if (e.type === "reb") {
          segReceiver = null;
        } else if (e.meta?.shot) {
          const shooter = byId.get(e.meta.shot.shooterId);
          ev.fga += 1;
          const received = segReceiver === e.meta.shot.shooterId;
          if (received) ev.received += 1;
          if (shooter?.name === "Reggie Miller") { ev.millerFga += 1; if (received) ev.millerReceived += 1; }
          if ((shooter?.scoring || 0) >= topScoringCut) { ev.topScoringFga += 1; if (received) ev.topScoringReceived += 1; }
          segReceiver = null;
        }
      }
    } else {
      sim.runFast();
    }
    for (const side of [sim.home, sim.away]) {
      teamGames += 1;
      const tid = side.teamId || side.name;
      if (!teamAgg.has(tid)) teamAgg.set(tid, new Map());
      const agg = teamAgg.get(tid);
      for (const p of side.roster) {
        teamFgaTotal += p.stats?.fga || 0;
        const a = agg.get(p.id) || { name: p.name, min: 0, fga: 0, games: 0 };
        a.min += p.stats?.min || 0; a.fga += p.stats?.fga || 0; a.games += 1;
        agg.set(p.id, a);
      }
    }
    });
  });
  const top1s = [], top2s = [], ginis = [];
  let miller = null;
  for (const [tid, agg] of teamAgg) {
    const ps = [...agg.values()];
    const shares = topShares(ps.map((p) => p.fga));
    top1s.push(shares.top1); top2s.push(shares.top2);
    ginis.push(gini(ps.filter((p) => p.min >= 50).map((p) => p.fga / Math.max(1, p.games))));
    const m = ps.find((p) => p.name === "Reggie Miller");
    if (m) miller = { team: tid, fga36: m.min > 0 ? (m.fga / m.min) * 36 : 0, share: m.fga / sum(ps, (p) => p.fga), mpg: m.min / m.games };
  }
  console.log(`${variant}: team FGA/g ${f1(teamFgaTotal / teamGames)} · top1 ${pct(mean(top1s))} · top2 ${pct(mean(top2s))} · Gini(FGA/g) ${f2(mean(ginis))}` +
    (miller ? ` · Miller FGA/36 ${f1(miller.fga36)} share ${pct(miller.share)} mpg ${f1(miller.mpg)}` : " · Miller not found"));
  if (variant === "base") {
    console.log(`  events (base): event FGA ${ev.fga} · received (kick/repass/handoff) ${pct(ev.received / ev.fga)} · self-created ${pct(1 - ev.received / ev.fga)} · kick passes ${ev.kick} · repass (gate) passes ${ev.repass} (${pct(ev.repass / ev.fga)} of FGA)`);
    console.log(`  events (base): Miller received ${pct(ev.millerReceived / Math.max(1, ev.millerFga))} of his ${ev.millerFga} event FGA · top-quartile-scoring shooters received ${pct(ev.topScoringReceived / Math.max(1, ev.topScoringFga))}`);
  }
}
console.log(`\nnotes: counterfactuals and appetite-proportional are rule-derived proxies (labelled); everything else is measured on the current engine. Real = roster.json same player-season.`);
