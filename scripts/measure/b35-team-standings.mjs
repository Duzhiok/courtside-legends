/**
 * B35 §40 measurement (READ-ONLY): team standings / win distribution.
 *
 * §32-§39 measured eight personal-stat channels + awards outcome. The team
 * layer was never measured; §39 surfaced extreme records in passing
 * (SEA 76-6 in 1995, ORL 68-14 in 1996). This script measures the win
 * distribution itself: spread, margin distribution, home advantage,
 * roster-strength -> wins slope, and seed stability. No production
 * code/parameter is changed; js/ is untouched.
 *
 * DATA HONESTY: the repo has NO real standings dataset (no team W-L, no
 * honors; roster.json is player season lines only). Real historical
 * records are therefore NOT asserted anywhere below. Where a real-NBA
 * shape is mentioned (typical best record ~60-67 wins, win% sd ~0.13,
 * home win% ~0.58-0.60, Pythagorean exponent ~13.9) it is an EXTERNAL
 * general-knowledge benchmark, labelled as such, not repo data. The only
 * real-side quantities computable in-repo are player-line proxies
 * (e.g. sum of real ppg over a roster's top 8 by real mpg), labelled
 * rule-derived proxies.
 *
 * Mechanism (read-only inspection): season games are GameSim quiet sims
 * (season.js simScheduledGame). There is NO explicit home-court term
 * anywhere in js/engine (grep homeCourt/homeAdvantage/homeBonus: only a
 * 3D UI module). But CPU-vs-CPU games run with youSide="home" (the
 * user-team fallback), and sim.js applies the gameplan tempo only to the
 * "you" side (tempoId/tempoDef/openThreshold: off===you ? gameplan tempo
 * : normal) -- so the home side plays its coach's tempoLean while the
 * away side is pinned to normal tempo. Whether that asymmetry is a
 * measurable emergent home advantage is measured by ablation below.
 *
 * Protocol (same as §32-§39): whole seasons 1995+1996 seed 1 via
 * createSeason + simUserNextGame with Math.random seeded; stability
 * 1996 seeds 1-5 (seed 1 reused). Game-level margins/home splits come
 * from the played schedule results (homeScore/awayScore). Ablation:
 * 1996, 150 paired games (same matchup construction as §37/§38), own
 * team copies only: base (youSide home, as the season runs it),
 * you-away (same home/away labels, youSide flipped -- isolates the
 * youSide/tempo asymmetry), swapped (teams exchange home/away labels,
 * youSide home -- home label + youSide together, paired per matchup).
 * Playoffs are not run by this protocol: "best record" is regular
 * season; no champion is measured.
 *
 * Usage: node scripts/measure/b35-team-standings.mjs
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
import { GameSim } from "../../js/engine/sim.js";
import { withRng } from "../../js/core/rng.js";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROWS = JSON.parse(readFileSync(join(HERE, "../../js/data/roster.json"), "utf8")).players;
buildCareerSpanIndex(ROWS);

const f1 = (x) => (Number.isFinite(x) ? x.toFixed(1) : "-");
const f2 = (x) => (Number.isFinite(x) ? x.toFixed(2) : "-");
const f3 = (x) => (Number.isFinite(x) ? x.toFixed(3) : "-");
const pct = (x) => (Number.isFinite(x) ? (100 * x).toFixed(1) + "%" : "-");
const mean = (a) => a.reduce((s, v) => s + v, 0) / a.length;
const sd = (a) => { const m = mean(a); return Math.sqrt(mean(a.map((v) => (v - m) ** 2))); };
const quantile = (sorted, q) => sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))];
function corr(xs, ys) {
  const mx = mean(xs), my = mean(ys);
  const cov = mean(xs.map((x, i) => (x - mx) * (ys[i] - my)));
  return cov / (sd(xs) * sd(ys));
}
function regress(xs, ys) { // ys ~ a + b*xs
  const mx = mean(xs), my = mean(ys);
  const b = mean(xs.map((x, i) => (x - mx) * (ys[i] - my))) / mean(xs.map((x) => (x - mx) ** 2));
  const a = my - b * mx;
  const resid = ys.map((y, i) => y - (a + b * xs[i]));
  return { a, b, r: corr(xs, ys), r2: corr(xs, ys) ** 2, residSd: sd(resid) };
}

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

/** Per-team rows: record, scoring, strength variants, real-line proxies. */
function teamRows(st, year) {
  const standings = standingsList(st);
  const realById = new Map(ROWS.filter((r) => r.season === year).map((r) => [r.id, r]));
  return standings.map((t) => {
    const players = st.teams[t.id]?.players || [];
    const ovrs = players.map((c) => overall(c)).sort((a, b) => b - a);
    const topMean = (n) => mean(ovrs.slice(0, n));
    // real-line proxy: top 8 by real mpg among roster members with a real row
    const realLines = players.map((c) => realById.get(c.id)).filter(Boolean)
      .sort((a, b) => b.mpg - a.mpg).slice(0, 8);
    const gp = t.w + t.l;
    return {
      id: t.id, w: t.w, l: t.l, gp, pct: t.pct,
      pfPg: t.pf / gp, paPg: t.pa / gp, diffPg: t.diff / gp,
      top8: teamStrength(st.teams[t.id]), top3: topMean(3), top5: topMean(5),
      top12: topMean(12), best: ovrs[0], sum8: ovrs.slice(0, 8).reduce((s, v) => s + v, 0),
      realPpg8: realLines.reduce((s, r) => s + r.ppg, 0),
      realProd8: realLines.reduce((s, r) => s + r.ppg + 0.85 * r.rpg + 1.15 * r.apg, 0),
      rosterN: players.length,
    };
  });
}

/** Played games from the schedule: margins, home splits. */
function gameRows(st) {
  const games = [];
  for (const night of st.schedule) for (const g of night) {
    if (!g.played || !g.result) continue;
    games.push({
      homeId: g.homeId, awayId: g.awayId,
      hs: g.result.homeScore, as: g.result.awayScore,
      margin: g.result.homeScore - g.result.awayScore,
    });
  }
  return games;
}

function seasonReport(year, seed) {
  const st = playSeason(year, seed);
  const teams = teamRows(st, year);
  const games = gameRows(st);
  const wins = teams.map((t) => t.w);
  const pcts = teams.map((t) => t.pct);
  const sortedW = [...wins].sort((a, b) => b - a);
  console.log(`\n===== ${year} seed ${seed} · ${teams.length} teams · ${games.length} games · gp/team ${teams[0].gp} =====`);
  console.log(`standings: ${teams.map((t) => `${t.id} ${t.w}-${t.l}`).join(" · ")}`);
  console.log(`win distribution: best ${sortedW[0]} · worst ${sortedW[sortedW.length - 1]} · mean ${f1(mean(wins))} · sd wins ${f2(sd(wins))} · sd win% ${f3(sd(pcts))} · IQR wins ${quantile([...wins].sort((a, b) => a - b), 0.25)}-${quantile([...wins].sort((a, b) => a - b), 0.75)}`);
  console.log(`  counts: 70+W ${wins.filter((w) => w >= 70).length} · 60+W ${wins.filter((w) => w >= 60).length} · 50+W ${wins.filter((w) => w >= 50).length} · <30W ${wins.filter((w) => w < 30).length} · <20W ${wins.filter((w) => w < 20).length} · .500+-5W ${wins.filter((w) => Math.abs(w - 41) <= 5).length}`);
  console.log(`  [external benchmark, not repo data] typical real NBA: best ~60-67W, worst ~15-25W, sd win% ~0.13, 60+W teams 0-3, <20W teams 0-2`);
  // variance decomposition (rule-derived): binomial luck floor for 82 games
  const binomVar = mean(pcts.map((p) => (p * (1 - p)) / 82));
  console.log(`  [rule-derived] win% variance ${f3(sd(pcts) ** 2)} = binomial luck var ${f3(binomVar)} (sd ${f3(Math.sqrt(binomVar))}) + talent/schedule var ${f3(sd(pcts) ** 2 - binomVar)} (sd ${f3(Math.sqrt(Math.max(0, sd(pcts) ** 2 - binomVar)))})`);

  // scoring level + diff
  console.log(`scoring: pts/team-game ${f2(mean(teams.map((t) => t.pfPg)))} (team sd ${f2(sd(teams.map((t) => t.pfPg)))}) · pa/team-game ${f2(mean(teams.map((t) => t.paPg)))} · diff/g sd ${f2(sd(teams.map((t) => t.diffPg)))} · diff/g range ${f1(Math.min(...teams.map((t) => t.diffPg)))}..${f1(Math.max(...teams.map((t) => t.diffPg)))}`);
  const diffReg = regress(teams.map((t) => t.diffPg), wins);
  console.log(`  wins ~ diff/g: slope ${f2(diffReg.b)} wins per +1 diff/g · R2 ${f2(diffReg.r2)} · resid sd ${f2(diffReg.residSd)}W`);
  // Pythagorean expected wins (external exponent, rule-derived)
  const pyth = teams.map((t) => { const k = 13.91; return 82 * (t.pfPg ** k) / (t.pfPg ** k + t.paPg ** k); });
  const pythResid = teams.map((t, i) => t.w - pyth[i]);
  console.log(`  [rule-derived, external k=13.91] Pythagorean resid sd ${f2(sd(pythResid))}W · max over ${f1(Math.max(...pythResid))}W (${teams[pythResid.indexOf(Math.max(...pythResid))].id}) · max under ${f1(Math.min(...pythResid))}W (${teams[pythResid.indexOf(Math.min(...pythResid))].id})`);

  // margins + home
  const absM = games.map((g) => Math.abs(g.margin));
  const homeWins = games.filter((g) => g.margin > 0).length;
  console.log(`margins (n=${games.length}): mean |margin| ${f2(mean(absM))} · sd margin ${f2(sd(games.map((g) => g.margin)))} · <=3 ${pct(absM.filter((m) => m <= 3).length / games.length)} · <=5 ${pct(absM.filter((m) => m <= 5).length / games.length)} · 10+ ${pct(absM.filter((m) => m >= 10).length / games.length)} · 20+ ${pct(absM.filter((m) => m >= 20).length / games.length)} · 30+ ${pct(absM.filter((m) => m >= 30).length / games.length)}`);
  console.log(`  total pts/game ${f1(mean(games.map((g) => g.hs + g.as)))} · home score ${f2(mean(games.map((g) => g.hs)))} vs away ${f2(mean(games.map((g) => g.as)))} · mean home margin ${f2(mean(games.map((g) => g.margin)))}`);
  console.log(`home advantage: home win% ${pct(homeWins / games.length)} (${homeWins}/${games.length}) · [external benchmark] real NBA ~58-60%`);
  const homeRec = new Map(), awayRec = new Map();
  for (const g of games) {
    const h = homeRec.get(g.homeId) || { w: 0, n: 0 }; h.n++; if (g.margin > 0) h.w++; homeRec.set(g.homeId, h);
    const a = awayRec.get(g.awayId) || { w: 0, n: 0 }; a.n++; if (g.margin < 0) a.w++; awayRec.set(g.awayId, a);
  }
  const splits = teams.map((t) => ({
    id: t.id,
    homePct: (homeRec.get(t.id)?.w || 0) / (homeRec.get(t.id)?.n || 1),
    awayPct: (awayRec.get(t.id)?.w || 0) / (awayRec.get(t.id)?.n || 1),
    homeN: homeRec.get(t.id)?.n || 0,
  }));
  console.log(`  home games/team range ${Math.min(...splits.map((s) => s.homeN))}-${Math.max(...splits.map((s) => s.homeN))} · team home%-away% mean ${pct(mean(splits.map((s) => s.homePct - s.awayPct)))} · corr(home%, away%) ${f2(corr(splits.map((s) => s.homePct), splits.map((s) => s.awayPct)))}`);
  console.log(`  best home ${splits.reduce((a, b) => (b.homePct > a.homePct ? b : a)).id} ${pct(Math.max(...splits.map((s) => s.homePct)))} · worst away ${splits.reduce((a, b) => (b.awayPct < a.awayPct ? b : a)).id} ${pct(Math.min(...splits.map((s) => s.awayPct)))}`);

  // strength -> wins
  console.log(`roster strength -> wins (n=${teams.length} teams):`);
  for (const [label, key] of [["top8 mean OVR (COTY strength)", "top8"], ["top3 mean OVR", "top3"], ["top5 mean OVR", "top5"], ["top12 mean OVR", "top12"], ["best player OVR", "best"], ["[proxy] real ppg sum top8-by-mpg", "realPpg8"], ["[proxy] real prod sum top8-by-mpg", "realProd8"]]) {
    const xs = teams.map((t) => t[key]);
    const reg = regress(xs, wins);
    console.log(`  ${label}: mean ${f1(mean(xs))} sd ${f2(sd(xs))} range ${f1(Math.min(...xs))}..${f1(Math.max(...xs))} · r ${f2(reg.r)} R2 ${f2(reg.r2)} · slope ${f2(reg.b)}W per +1 · resid sd ${f2(reg.residSd)}W`);
  }
  const byStrength = [...teams].sort((a, b) => b.top8 - a.top8);
  console.log(`  strength top5: ${byStrength.slice(0, 5).map((t) => `${t.id} ${f1(t.top8)} (${t.w}W)`).join(" · ")} · bottom5: ${byStrength.slice(-5).map((t) => `${t.id} ${f1(t.top8)} (${t.w}W)`).join(" · ")}`);
  const diffStr = regress(teams.map((t) => t.top8), teams.map((t) => t.diffPg));
  console.log(`  diff/g ~ top8: slope ${f2(diffStr.b)} diff/g per +1 OVR · R2 ${f2(diffStr.r2)} · resid sd ${f2(diffStr.residSd)} diff/g (team quality OVR does not capture)`);
  const reg8 = regress(teams.map((t) => t.top8), wins);
  const resid8 = teams.map((t) => ({ id: t.id, w: t.w, s: t.top8, resid: t.w - (reg8.a + reg8.b * t.top8) }))
    .sort((a, b) => b.resid - a.resid);
  console.log(`  top8-regression residuals: most over ${resid8.slice(0, 3).map((t) => `${t.id} +${f1(t.resid)}W (${t.w}W, str ${f1(t.s)})`).join(" · ")} · most under ${resid8.slice(-3).map((t) => `${t.id} ${f1(t.resid)}W (${t.w}W, str ${f1(t.s)})`).join(" · ")}`);
  // game-level: favorite win% by strength gap
  const strById = new Map(teams.map((t) => [t.id, t.top8]));
  const buckets = [[0, 0.5], [0.5, 1], [1, 1.5], [1.5, 2.5], [2.5, 99]];
  const bucketTxt = buckets.map(([lo, hi]) => {
    const gs = games.filter((g) => { const d = Math.abs(strById.get(g.homeId) - strById.get(g.awayId)); return d >= lo && d < hi; });
    if (!gs.length) return `gap ${lo}-${hi}: n=0`;
    const favWin = gs.filter((g) => (strById.get(g.homeId) - strById.get(g.awayId)) * g.margin > 0).length;
    const favMargin = mean(gs.map((g) => Math.sign(strById.get(g.homeId) - strById.get(g.awayId)) * g.margin));
    return `gap ${lo}-${hi === 99 ? "+" : hi}: n=${gs.length} favWin ${pct(favWin / gs.length)} favMargin ${f2(favMargin)}`;
  });
  console.log(`  game-level favorite (higher top8) by strength gap: ${bucketTxt.join(" · ")}`);
  const gapReg = regress(games.map((g) => strById.get(g.homeId) - strById.get(g.awayId)), games.map((g) => g.margin));
  console.log(`  game margin ~ strength gap (home-away): slope ${f2(gapReg.b)} pts per +1 top8 OVR · intercept (home term) ${f2(gapReg.a)} pts · R2 ${f3(gapReg.r2)} · resid sd ${f2(gapReg.residSd)} pts`);
  return { st, teams, games };
}

const main = {};
for (const year of [1995, 1996]) main[year] = seasonReport(year, 1);

// ---- stability: 1996 seeds 1-5 ----
console.log(`\n===== Stability · 1996 seeds 1-5 (seed 1 reused) =====`);
const runs = [{ seed: 1, ...main[1996] }];
for (const seed of [2, 3, 4, 5]) {
  const st = playSeason(1996, seed);
  runs.push({ seed, st, teams: teamRows(st, 1996), games: gameRows(st) });
}
for (const r of runs) {
  const wins = r.teams.map((t) => t.w);
  const best = r.teams.reduce((a, b) => (b.w > a.w ? b : a));
  const worst = r.teams.reduce((a, b) => (b.w < a.w ? b : a));
  const homePct = r.games.filter((g) => g.margin > 0).length / r.games.length;
  console.log(`seed ${r.seed}: best ${best.id} ${best.w}W · worst ${worst.id} ${worst.w}W · sd win% ${f3(sd(r.teams.map((t) => t.pct)))} · 60+W ${wins.filter((w) => w >= 60).length} · <20W ${wins.filter((w) => w < 20).length} · home win% ${pct(homePct)} · mean |margin| ${f2(mean(r.games.map((g) => Math.abs(g.margin))))} · pts/team-game ${f2(mean(r.teams.map((t) => t.pfPg)))}`);
}
const ids = runs[0].teams.map((t) => t.id);
const perTeam = ids.map((id) => {
  const ws = runs.map((r) => r.teams.find((t) => t.id === id).w);
  return { id, ws, mean: mean(ws), sd: sd(ws), range: Math.max(...ws) - Math.min(...ws) };
}).sort((a, b) => b.mean - a.mean);
console.log(`per-team wins across 5 seeds (mean sd ${f2(mean(perTeam.map((t) => t.sd)))}W · mean range ${f1(mean(perTeam.map((t) => t.range)))}W):`);
for (const t of perTeam) console.log(`  ${t.id}: ${t.ws.join("/")} mean ${f1(t.mean)} sd ${f2(t.sd)} range ${t.range}`);
const seedVar = mean(perTeam.map((t) => t.sd ** 2));
console.log(`[rule-derived] per-team across-seed win variance ${f1(seedVar)} (sd ${f2(Math.sqrt(seedVar))}W) vs binomial-only ~${f1(82 * 0.25)} (sd ${f2(Math.sqrt(82 * 0.25))}W at p=.5): excess season-level sd ~${f2(Math.sqrt(Math.max(0, seedVar - 82 * 0.25)))}W`);
const bestIds = runs.map((r) => r.teams.reduce((a, b) => (b.w > a.w ? b : a)).id);
console.log(`best-record identity: ${bestIds.join(" · ")} (distinct ${new Set(bestIds).size}/5) · note: playoffs not run in this protocol, no champion measured`);
// pooled home/margin over 5 seeds
const pooled = runs.flatMap((r) => r.games);
console.log(`pooled 5 seeds (n=${pooled.length}): home win% ${pct(pooled.filter((g) => g.margin > 0).length / pooled.length)} · mean home margin ${f2(mean(pooled.map((g) => g.margin)))} · mean |margin| ${f2(mean(pooled.map((g) => Math.abs(g.margin))))} · <=5 ${pct(pooled.filter((g) => Math.abs(g.margin) <= 5).length / pooled.length)} · 20+ ${pct(pooled.filter((g) => Math.abs(g.margin) >= 20).length / pooled.length)}`);

// ---- ablation: home label vs youSide asymmetry, 150 paired games ----
const ABL_YEAR = 1996;
installYear(ABL_YEAR);
const metas = historicalSeason(ABL_YEAR).teams;
const matchups = [];
for (let r = 0; r < 10; r++) {
  for (let i = 0; i < metas.length; i += 2) {
    matchups.push([metas[(i + r) % metas.length], metas[(i + 1 + r) % metas.length]]);
  }
}
console.log(`\n===== Ablation · ${ABL_YEAR} ${matchups.length} paired games per variant (own copies only) =====`);
function playAblation(variant) {
  // returns per-game margin from the FIRST-listed team's perspective
  const margins = [];
  let homeWins = 0, totalPts = 0;
  matchups.forEach(([metaA, metaB], g) => {
    withRng(seededStream(hashSeed(`b35team-build|${g}`)), () => {
      const teamA = buildCpuTeamForYear(ABL_YEAR, metaA, new Set());
      const teamB = buildCpuTeamForYear(ABL_YEAR, metaB, new Set());
      const [home, away, youSide] =
        variant === "swapped" ? [teamB, teamA, "home"]
        : variant === "you-away" ? [teamA, teamB, "away"]
        : [teamA, teamB, "home"];
      const sim = new GameSim({
        home, away, youSide, injuries: false, speed: 3,
        rng: seededStream(hashSeed(`b35team|${g}`)),
        onEvent: () => {}, onTick: () => {}, onEnd: () => {},
      });
      const snap = sim.runFast();
      const hs = snap.score.home, as = snap.score.away;
      if (hs > as) homeWins++;
      totalPts += hs + as;
      margins.push(variant === "swapped" ? as - hs : hs - as); // teamA perspective
    });
  });
  return { margins, homeWins, totalPts };
}
const abl = {};
for (const variant of ["base", "you-away", "swapped"]) {
  abl[variant] = playAblation(variant);
  const m = abl[variant].margins;
  console.log(`${variant}: designated-team (A) win% ${pct(m.filter((v) => v > 0).length / m.length)} · mean margin A ${f2(mean(m))} · home win% ${pct(abl[variant].homeWins / m.length)} · total pts/game ${f1(abl[variant].totalPts / m.length)} · mean |margin| ${f2(mean(m.map(Math.abs)))}`);
}
const paired = (x, y) => x.map((v, i) => v - y[i]);
for (const [label, d] of [["base - you-away (youSide/tempo asymmetry alone)", paired(abl.base.margins, abl["you-away"].margins)],
    ["base - swapped (home label + youSide; half = per-game home edge if symmetric)", paired(abl.base.margins, abl.swapped.margins)]]) {
  console.log(`paired diff ${label}: mean ${f2(mean(d))} pts · sd ${f2(sd(d))} · SE ${f2(sd(d) / Math.sqrt(d.length))} (n=${d.length})`);
}

console.log(`\nnote: no real standings dataset in-repo -- real records are not asserted; external benchmarks are labelled where used.`);
