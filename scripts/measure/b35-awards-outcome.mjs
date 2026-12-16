/**
 * B35 §39 measurement (READ-ONLY): awards outcome -- who actually wins.
 *
 * §32-§38 measured eight personal-stat channels (usage / rebound / assist /
 * steal-block / turnover / minutes / foul-FT) as distributions. B35's
 * original screenshot was the awards page; ROY-empty was fixed by B40, but
 * WHO wins each award was never measured. This script runs whole seasons
 * and audits every winner against the same player's real roster.json line
 * and real ranks in the same pool: is the pick a plausible real candidate,
 * or an artifact of the §32-§38 input distortions (inflated catch-shooter
 * winning MVP, center winning steal-driven DPOY, minutes-compressed star
 * losing)? No production code/parameter is changed; js/ is untouched.
 *
 * DATA HONESTY: the repo has NO honors dataset (js/data/playerBiography.js
 * says so: "No honors dataset exists in-repo"). Real historical winners are
 * therefore NOT asserted anywhere below -- plausibility is judged only from
 * roster.json real stats/ranks in-repo. A winner whose real composite rank
 * is top-10 is called plausible; that is a statement about the real stat
 * line, not about who really won.
 *
 * Award formulas (read-only inspection, js/engine/season.js computeAwards
 * ~line 1097 + js/engine/awardsTeam.js). All per-game sim stats; gp gates
 * scale with season length (scaleGames; 82-game season => gate = n):
 *   MVP   gp>=20. score = (ppg + 0.85 rpg + 1.15 apg + 2.2 spg + 2.0 bpg
 *         - 0.6 tpg) * (0.55 + 0.45 teamWinPct) * min(1, gp/65).
 *   DPOY  gp>=20. score = (3.2 spg + 3.5 bpg + 0.35 drebpg + 0.15 rpg
 *         + 0.02 ovr) * teamFactor, teamFactor 1.15 (fewest PA/g) linearly
 *         to 0.85 (most PA/g) by team-defense rank (awardsTeam).
 *   6MOY  gp>=20 and gs/gp < 0.5; ranked by sim ppg, tie-break MVP score.
 *         No minutes cap: a 36-start, starter-minutes man is eligible.
 *   MIP   gp>=25 (sim). REAL vs REAL year-over-year: gain = production
 *         (ppg + 0.85 rpg + 1.15 apg) of this card's real season minus the
 *         same player's previous real season (prev gp>=20, mpg>=12), and
 *         the sim must deliver >= 60% of the card's real production.
 *         Fallback (nobody comparable): sim ppg + 0.5 apg above an
 *         OVR-predicted expectation + age bonus. The sim stat line does
 *         NOT enter the yoy gain itself -- only the 60% delivery gate.
 *   ROY   gp>=40 and isRookieSeason (card season == player's first season
 *         in roster data; unknown players fall back to age<=22 window);
 *         ranked by MVP score. (B40 fixed the empty-ROY bug.)
 *   COTY  awardsTeam.coachOfTheYear: expected win% from a league-wide
 *         regression of win% on roster strength (mean OVR of best 8);
 *         score = pct + (pct - expected); eligible pct>=0.5 (fallback all).
 *   All-NBA 1st/2nd/3rd: MVP-score pool top 40, positionalTeams fills
 *         PG/SG/SF/PF/C per team, best still-free at each position
 *         (fallback best remaining). All-Defense 1st/2nd: same from the
 *         full DPOY-score pool. Scoring/reb/ast champs: sim per-game max
 *         over the scored pool (gp gate via mvp/dpoy >= 0).
 *
 * Protocol (same as §32-§38): whole seasons 1995+1996 seed 1 via
 * createSeason + simUserNextGame with Math.random seeded; matched pool =
 * sim 12-man rosters matched to real rows, gp>=20 both sides. Real ranks
 * are inside that matched pool unless stated. Stability: 1996 seeds 1-5
 * (seed 1 reused from Part 1). The script replicates each formula to
 * expose runner-ups/margins and cross-checks its winner against
 * computeAwards' own pick every season (printed); counterfactuals that
 * substitute real per-game stats into a formula are RULE-DERIVED
 * arithmetic on measured inputs, labelled as such.
 *
 * Usage: node scripts/measure/b35-awards-outcome.mjs
 * Deterministic: fixed seeds everywhere, no timings in the output.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { seasonToCard, overall, PLAYERS } from "../../js/data/players.js";
import { seededStream } from "../../js/core/seededRandom.js";
import { createSeason, buildCpuTeamForYear, simUserNextGame, standingsList, computeAwards } from "../../js/engine/season.js";
import { historicalSeason } from "../../js/data/historicalSeasons.js";
import { buildCareerSpanIndex, isRookieSeason, previousSeasonLine, seasonLine } from "../../js/data/careerArc.js";
import { coachOfTheYear, teamDefenseFactors, teamStrength } from "../../js/engine/awardsTeam.js";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROWS = JSON.parse(readFileSync(join(HERE, "../../js/data/roster.json"), "utf8")).players;
buildCareerSpanIndex(ROWS);

const f1 = (x) => (Number.isFinite(x) ? x.toFixed(1) : "-");
const f2 = (x) => (Number.isFinite(x) ? x.toFixed(2) : "-");
const pct = (x) => (Number.isFinite(x) ? (100 * x).toFixed(1) + "%" : "-");
const pg = (s, k) => (s.gp ? s[k] / s.gp : 0);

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

// --- formula replication (season.js mvpScore/dpoyScore, 82-game gates) ---
const mvpUsage = (ppg, rpg, apg, spg, bpg, tpg) => ppg + 0.85 * rpg + 1.15 * apg + 2.2 * spg + 2.0 * bpg - 0.6 * tpg;
function mvpScoreOf(row, teamW, teamGp) {
  const s = row.stats;
  if (s.gp < 20) return -1;
  const winPct = teamGp ? teamW / teamGp : 0;
  return mvpUsage(pg(s, "pts"), pg(s, "reb"), pg(s, "ast"), pg(s, "stl"), pg(s, "blk"), pg(s, "tov"))
    * (0.55 + winPct * 0.45) * Math.min(1, s.gp / 65);
}
function dpoyScoreOf(row, teamFactor) {
  const s = row.stats;
  if (s.gp < 20) return -1;
  return (pg(s, "stl") * 3.2 + pg(s, "blk") * 3.5 + pg(s, "dreb") * 0.35 + pg(s, "reb") * 0.15 + (row.ovr || 70) * 0.02) * teamFactor;
}
const mipProd = (ppg, rpg, apg) => (ppg || 0) + 0.85 * (rpg || 0) + 1.15 * (apg || 0);

/** Build the scored pool exactly as computeAwards does, plus real-line joins. */
function analyse(st, year) {
  const standings = standingsList(st);
  const defFactor = teamDefenseFactors(standings);
  const realById = new Map(ROWS.filter((r) => r.season === year).map((r) => [r.id, r]));
  const cardById = new Map(PLAYERS.filter((p) => p.season === year).map((p) => [p.id, p]));
  const teamRank = new Map(standings.map((t, i) => [t.id, i + 1]));
  const scored = Object.values(st.playerSeason).map((row) => {
    const rec = st.standings[row.teamId] || { w: 0, l: 0 };
    const real = realById.get(row.playerId) || null;
    return {
      row, real, card: cardById.get(row.playerId) || null,
      mvp: mvpScoreOf(row, rec.w, rec.w + rec.l),
      dpoy: dpoyScoreOf(row, defFactor.get(row.teamId) ?? 1),
      defFactor: defFactor.get(row.teamId) ?? 1,
      teamW: rec.w, teamL: rec.l, teamRank: teamRank.get(row.teamId),
    };
  }).filter((x) => x.mvp >= 0 || x.dpoy >= 0);
  // matched pool for real ranks (sim gp>=20 and real gp>=20, §32-§38 pool)
  const matched = scored.filter((x) => x.real && x.row.stats.gp >= 20 && x.real.gp >= 20);
  const rankIn = (pool, val) => (pool, id) => 1 + pool.filter((x) => val(x) > val(pool.find((y) => y.row.playerId === id))).length;
  const realRank = (key) => rankIn(matched, (x) => x.real[key]);
  const simRank = (fn) => rankIn(scored, fn);
  const realComposite = (x) => mvpUsage(x.real.ppg, x.real.rpg, x.real.apg, x.real.spg, x.real.bpg, x.real.tpg);
  return { st, standings, scored, matched, realRank, simRank, realComposite,
    byMvp: [...scored].sort((a, b) => b.mvp - a.mvp),
    byDpoy: [...scored].sort((a, b) => b.dpoy - a.dpoy) };
}

const simLine = (x) => { const s = x.row.stats; return `${f1(pg(s,"pts"))}/${f1(pg(s,"reb"))}/${f1(pg(s,"ast"))} spg ${f1(pg(s,"stl"))} bpg ${f1(pg(s,"blk"))} tpg ${f1(pg(s,"tov"))} mpg ${f1(pg(s,"min"))} gp ${s.gp} gs ${s.gs}`; };
const realLine = (x) => x.real ? `${f1(x.real.ppg)}/${f1(x.real.rpg)}/${f1(x.real.apg)} spg ${f1(x.real.spg)} bpg ${f1(x.real.bpg)} tpg ${f1(x.real.tpg)} mpg ${f1(x.real.mpg)} gp ${x.real.gp}` : "no real row";
const who = (x) => `${x.row.name} (${x.row.pos}, ${x.row.teamId} ${x.teamW}-${x.teamL} lg#${x.teamRank}, ovr ${x.row.ovr}, age ${x.row.age})`;
function realRanks(A, x) {
  if (!x.real || !A.matched.some((y) => y.row.playerId === x.row.playerId)) return "real ranks: outside matched pool";
  const id = x.row.playerId;
  const comp = 1 + A.matched.filter((y) => A.realComposite(y) > A.realComposite(x)).length;
  return `real ranks in matched pool (n=${A.matched.length}): composite#${comp} ppg#${A.realRank("ppg")(A.matched, id)} rpg#${A.realRank("rpg")(A.matched, id)} apg#${A.realRank("apg")(A.matched, id)} spg#${A.realRank("spg")(A.matched, id)} bpg#${A.realRank("bpg")(A.matched, id)} mpg#${A.realRank("mpg")(A.matched, id)}`;
}
function reportPick(A, label, x, scoreTxt, runner) {
  console.log(`${label}: ${who(x)}`);
  console.log(`  sim  ${simLine(x)}`);
  console.log(`  real ${realLine(x)}`);
  console.log(`  ${realRanks(A, x)}`);
  console.log(`  score ${scoreTxt}${runner ? ` · runner-up ${runner.row.name} (${runner.row.teamId}) ${runner.txt} · margin ${runner.margin}` : ""}`);
}

function seasonReport(year, seed) {
  const st = playSeason(year, seed);
  const awards = st.awards || computeAwards(st);
  const A = analyse(st, year);
  console.log(`\n===== ${year} seed ${seed} · scored pool ${A.scored.length} · matched pool ${A.matched.length} · teams ${A.standings.length} =====`);
  console.log(`standings top5: ${A.standings.slice(0, 5).map((t) => `${t.id} ${t.w}-${t.l}`).join(" · ")} · bottom: ${A.standings.slice(-2).map((t) => `${t.id} ${t.w}-${t.l}`).join(" · ")}`);

  // replication cross-check vs computeAwards' own picks
  const sixthPool = A.scored.filter((x) => x.row.stats.gp >= 20 && x.row.stats.gs / x.row.stats.gp < 0.5)
    .sort((a, b) => pg(b.row.stats, "pts") - pg(a.row.stats, "pts") || b.mvp - a.mvp);
  const royPool = A.scored.filter((x) => x.row.stats.gp >= 40 && isRookieSeason({ season: x.row.season, bref: x.row.bref }) === true)
    .sort((a, b) => b.mvp - a.mvp);
  const checks = [
    ["mvp", A.byMvp[0]?.row.playerId, awards.mvp?.playerId],
    ["dpoy", A.byDpoy[0]?.row.playerId, awards.dpoy?.playerId],
    ["sixthMan", sixthPool[0]?.row.playerId, awards.sixthMan?.playerId],
    ["roy(debut-only pool)", royPool[0]?.row.playerId, awards.roy?.playerId],
  ];
  console.log(`replication check vs computeAwards: ${checks.map(([k, a, b]) => `${k} ${a === b ? "OK" : `MISMATCH ${a} vs ${b}`}`).join(" · ")}`);

  // --- MVP ---
  const [m1, m2, m3] = A.byMvp;
  reportPick(A, "MVP", m1, f2(m1.mvp), { row: m2.row, txt: f2(m2.mvp), margin: f2(m1.mvp - m2.mvp) });
  console.log(`  MVP top5 sim: ${A.byMvp.slice(0, 5).map((x) => `${x.row.name} ${f1(x.mvp)} (${x.row.teamId} ${x.teamW}W, sim ${f1(pg(x.row.stats,"pts"))}ppg, real ${x.real ? f1(x.real.ppg) : "-"}ppg)`).join(" · ")}`);
  // rule-derived: same formula, real per-game stats substituted (team win% + gp factor held)
  const realInputMvp = A.matched.map((x) => ({ x, s: mvpUsage(x.real.ppg, x.real.rpg, x.real.apg, x.real.spg, x.real.bpg, x.real.tpg)
    * (0.55 + 0.45 * (x.teamW / (x.teamW + x.teamL))) * Math.min(1, x.row.stats.gp / 65) })).sort((a, b) => b.s - a.s);
  const m1RealRank = 1 + realInputMvp.filter((y) => y.s > realInputMvp.find((y) => y.x.row.playerId === m1.row.playerId).s).length;
  console.log(`  [rule-derived] MVP formula on REAL per-game stats (win% held): winner would be ${realInputMvp[0].x.row.name} ${f2(realInputMvp[0].s)} · actual winner ranks #${m1RealRank} · top5: ${realInputMvp.slice(0, 5).map((y) => `${y.x.row.name} ${f1(y.s)}`).join(" · ")}`);
  // term decomposition of winner vs runner-up
  const terms = (x) => { const s = x.row.stats; return `ppg ${f1(pg(s,"pts"))} + reb ${f1(0.85*pg(s,"reb"))} + ast ${f1(1.15*pg(s,"ast"))} + stl ${f1(2.2*pg(s,"stl"))} + blk ${f1(2*pg(s,"blk"))} - tov ${f1(0.6*pg(s,"tov"))}, winFactor ${f2(0.55 + 0.45 * x.teamW / (x.teamW + x.teamL))}`; };
  console.log(`  MVP terms winner: ${terms(m1)} | runner-up: ${terms(m2)} | #3 ${m3.row.name}: ${terms(m3)}`);

  // --- DPOY ---
  const [d1, d2] = A.byDpoy;
  reportPick(A, "DPOY", d1, `${f2(d1.dpoy)} (teamFactor ${f2(d1.defFactor)})`, { row: d2.row, txt: f2(d2.dpoy), margin: f2(d1.dpoy - d2.dpoy) });
  console.log(`  DPOY top5 sim: ${A.byDpoy.slice(0, 5).map((x) => `${x.row.name} ${f1(x.dpoy)} (${x.row.pos}, sim spg ${f1(pg(x.row.stats,"stl"))} bpg ${f1(pg(x.row.stats,"blk"))}, real spg ${x.real ? f1(x.real.spg) : "-"} bpg ${x.real ? f1(x.real.bpg) : "-"})`).join(" · ")}`);
  const realInputDpoy = A.matched.map((x) => ({ x, s: (x.real.spg * 3.2 + x.real.bpg * 3.5 + pg(x.row.stats, "dreb") * 0.35 + x.real.rpg * 0.15 + (x.row.ovr || 70) * 0.02) * x.defFactor })).sort((a, b) => b.s - a.s);
  const d1RealRank = 1 + realInputDpoy.filter((y) => y.s > realInputDpoy.find((y) => y.x.row.playerId === d1.row.playerId).s).length;
  console.log(`  [rule-derived] DPOY formula on REAL spg/bpg/rpg (sim dreb + teamFactor held): winner would be ${realInputDpoy[0].x.row.name} ${f2(realInputDpoy[0].s)} · actual winner ranks #${d1RealRank} · top5: ${realInputDpoy.slice(0, 5).map((y) => `${y.x.row.name} ${f1(y.s)}`).join(" · ")}`);
  const dTerms = (x) => { const s = x.row.stats; return `stl ${f1(3.2*pg(s,"stl"))} + blk ${f1(3.5*pg(s,"blk"))} + dreb ${f1(0.35*pg(s,"dreb"))} + reb ${f1(0.15*pg(s,"reb"))} + ovr ${f1(0.02*(x.row.ovr||70))}`; };
  console.log(`  DPOY terms winner: ${dTerms(d1)} | runner-up: ${dTerms(d2)}`);
  const dpoyPos = {}; for (const x of A.byDpoy.slice(0, 20)) dpoyPos[x.row.pos] = (dpoyPos[x.row.pos] || 0) + 1;
  console.log(`  DPOY top20 positions: ${Object.entries(dpoyPos).map(([k, v]) => `${k} ${v}`).join(" · ")}`);

  // --- 6MOY ---
  const s1 = sixthPool[0], s2 = sixthPool[1];
  reportPick(A, "6MOY", s1, `sim ppg ${f2(pg(s1.row.stats, "pts"))} (gs ${s1.row.stats.gs}/${s1.row.stats.gp} = ${pct(s1.row.stats.gs / s1.row.stats.gp)}, sim mpg ${f1(pg(s1.row.stats, "min"))})`,
    { row: s2.row, txt: `sim ppg ${f2(pg(s2.row.stats, "pts"))} gs ${s2.row.stats.gs}/${s2.row.stats.gp}`, margin: f2(pg(s1.row.stats, "pts") - pg(s2.row.stats, "pts")) });
  console.log(`  6MOY pool ${sixthPool.length} eligible (gs<50%) · top5: ${sixthPool.slice(0, 5).map((x) => `${x.row.name} ${f1(pg(x.row.stats,"pts"))}ppg gs${x.row.stats.gs} mpg${f1(pg(x.row.stats,"min"))} real ${x.real ? f1(x.real.ppg) + "ppg/" + f1(x.real.mpg) + "mpg" : "-"}`).join(" · ")}`);
  const benchMpg = sixthPool.map((x) => pg(x.row.stats, "min")).sort((a, b) => b - a);
  console.log(`  6MOY winner sim mpg rank inside eligible pool: #${1 + benchMpg.filter((v) => v > pg(s1.row.stats, "min")).length}/${sixthPool.length} · eligible-pool mpg p90 ${f1(benchMpg[Math.floor(benchMpg.length * 0.1)])} max ${f1(benchMpg[0])}`);

  // --- MIP ---
  const mipPool = A.scored.filter((x) => x.row.stats.gp >= 25);
  const yoy = mipPool.map((x) => {
    const at = { bref: x.row.bref, season: x.row.season };
    const prev = previousSeasonLine(at), card = seasonLine(at);
    if (!prev || !card || prev.gp < 20 || prev.mpg < 12) return null;
    const cardProd = mipProd(card.ppg, card.rpg, card.apg);
    const simProd = mipProd(pg(x.row.stats, "pts"), pg(x.row.stats, "reb"), pg(x.row.stats, "ast"));
    if (simProd < 0.6 * cardProd) return null;
    const gain = cardProd - mipProd(prev.ppg, prev.rpg, prev.apg);
    return gain > 0 ? { x, gain, prev, card, cardProd, simProd } : null;
  }).filter(Boolean).sort((a, b) => b.gain - a.gain);
  const mipAward = awards.mip;
  console.log(`MIP: ${mipAward?.name} (${mipAward?.teamId}) basis rule=${mipAward?.basis?.rule} gain=${mipAward?.basis?.gain} · yoy pool ${yoy.length} of ${mipPool.length} gp>=25`);
  if (yoy.length) {
    const w = yoy[0], r = yoy[1];
    console.log(`  winner prev real (${w.prev.season}): ${f1(w.prev.ppg)}/${f1(w.prev.rpg)}/${f1(w.prev.apg)} mpg ${f1(w.prev.mpg)} gp ${w.prev.gp} -> card real: ${f1(w.card.ppg)}/${f1(w.card.rpg)}/${f1(w.card.apg)} mpg ${f1(w.card.mpg)} gp ${w.card.gp} · gain ${f2(w.gain)} (runner-up ${r.x.row.name} ${f2(r.gain)}, margin ${f2(w.gain - r.gain)})`);
    console.log(`  winner sim ${simLine(w.x)} · simProd ${f1(w.simProd)} vs cardProd ${f1(w.cardProd)} (delivery ${pct(w.simProd / w.cardProd)}, gate 60%)`);
    console.log(`  ${realRanks(A, w.x)}`);
    console.log(`  MIP yoy top5: ${yoy.slice(0, 5).map((y) => `${y.x.row.name} +${f1(y.gain)} (prev ${f1(y.prev.ppg)}ppg/${f1(y.prev.mpg)}mpg -> card ${f1(y.card.ppg)}ppg/${f1(y.card.mpg)}mpg, sim ${f1(pg(y.x.row.stats,"pts"))}ppg)`).join(" · ")}`);
    // who was excluded only by the delivery gate / prev-minutes gate among big real gains
    const gated = mipPool.map((x) => {
      const at = { bref: x.row.bref, season: x.row.season };
      const prev = previousSeasonLine(at), card = seasonLine(at);
      if (!prev || !card) return null;
      const gain = mipProd(card.ppg, card.rpg, card.apg) - mipProd(prev.ppg, prev.rpg, prev.apg);
      const simProd = mipProd(pg(x.row.stats, "pts"), pg(x.row.stats, "reb"), pg(x.row.stats, "ast"));
      return { x, gain, prev, card, delivery: simProd / mipProd(card.ppg, card.rpg, card.apg) };
    }).filter((y) => y && y.gain > w.gain).sort((a, b) => b.gain - a.gain);
    console.log(`  bigger real gains excluded by gates: ${gated.length ? gated.map((y) => `${y.x.row.name} +${f1(y.gain)} (prev gp ${y.prev.gp} mpg ${f1(y.prev.mpg)}, delivery ${pct(y.delivery)})`).join(" · ") : "none"}`);
  }

  // --- ROY ---
  const royAward = awards.roy;
  console.log(`ROY: ${royAward?.name} (${royAward?.teamId}) basis rule=${royAward?.basis?.rule} · debut-season pool gp>=40: ${royPool.length}`);
  if (royPool.length) {
    const w = royPool[0], r = royPool[1];
    reportPick(A, "  ROY winner", w, `mvpScore ${f2(w.mvp)}`, r ? { row: r.row, txt: f2(r.mvp), margin: f2(w.mvp - r.mvp) } : null);
    console.log(`  ROY pool top5: ${royPool.slice(0, 5).map((x) => `${x.row.name} age ${x.row.age} sim ${f1(pg(x.row.stats,"pts"))}/${f1(pg(x.row.stats,"reb"))}/${f1(pg(x.row.stats,"ast"))} real ${x.real ? f1(x.real.ppg) + "/" + f1(x.real.rpg) + "/" + f1(x.real.apg) + " mpg " + f1(x.real.mpg) : "-"}`).join(" · ")}`);
    const rookieReal = royPool.filter((x) => x.real);
    const wRealCompRank = 1 + rookieReal.filter((y) => A.realComposite(y) > A.realComposite(w)).length;
    console.log(`  ROY winner real-composite rank inside rookie pool: #${wRealCompRank}/${rookieReal.length} · pool ages ${Math.min(...royPool.map((x) => x.row.age))}-${Math.max(...royPool.map((x) => x.row.age))}`);
  }

  // --- COTY ---
  const coty = awards.coty;
  const cotyTeam = A.standings.find((t) => t.id === coty?.teamId);
  const strengths = A.standings.map((t) => ({ id: t.id, s: teamStrength(st.teams[t.id]), w: t.w, pct: t.pct })).sort((a, b) => b.s - a.s);
  const cotyStrength = strengths.find((t) => t.id === coty?.teamId);
  console.log(`COTY: ${coty?.name} (${coty?.teamId} ${coty?.w}-${coty?.l}, lg#${A.standings.findIndex((t) => t.id === coty?.teamId) + 1}) expectedW ${coty?.basis?.expectedW} aboveW ${coty?.basis?.aboveW} strengthRank ${coty?.basis?.strengthRank}/${coty?.basis?.teams} (best-8 mean OVR ${f1(cotyStrength?.s)})`);
  console.log(`  roster strength top5: ${strengths.slice(0, 5).map((t) => `${t.id} ${f1(t.s)} (${t.w}W)`).join(" · ")} · COTY team pa/g rank #${1 + A.standings.filter((t) => t.pa / (t.w + t.l) < cotyTeam.pa / (cotyTeam.w + cotyTeam.l)).length}`);

  // --- All-NBA / All-Defense / champs ---
  const slotPos = ["PG", "SG", "SF", "PF", "C"];
  for (const [label, teams, scoreOf] of [["All-NBA", awards.allNba, (x) => x.mvp], ["All-Defense", awards.allDefense, (x) => x.dpoy]]) {
    for (const [tier, list] of Object.entries(teams)) {
      const cells = (list || []).map((p, i) => {
        const x = A.scored.find((y) => y.row.playerId === p.playerId);
        const compRank = x?.real && A.matched.some((y) => y.row.playerId === p.playerId)
          ? 1 + A.matched.filter((y) => A.realComposite(y) > A.realComposite(x)).length : "-";
        const simRank = x ? 1 + A.scored.filter((y) => scoreOf(y) > scoreOf(x)).length : "-";
        return `${slotPos[i]}:${p.name}${p.pos !== slotPos[i] ? `(card ${p.pos}!)` : ""} sim#${simRank} realComp#${compRank}`;
      });
      console.log(`${label} ${tier}: ${cells.join(" · ")}`);
    }
  }
  for (const [label, champ, key, realKey] of [["Scoring champ", awards.scoringChamp, "pts", "ppg"], ["Reb champ", awards.rebChamp, "reb", "rpg"], ["Ast champ", awards.astChamp, "ast", "apg"]]) {
    const x = A.scored.find((y) => y.row.playerId === champ?.playerId);
    if (x) reportPick(A, label, x, `sim ${f2(pg(x.row.stats, key))}/g`, null);
  }
  return { awards, A };
}

// Part 1: 1995+1996 seed 1 (detail)
const main = {};
for (const year of [1995, 1996]) main[year] = seasonReport(year, 1);

// Part 2: stability, 1996 seeds 1-5 (seed 1 reused)
console.log(`\n===== Stability · 1996 seeds 1-5 =====`);
const runs = [{ seed: 1, ...main[1996] }];
for (const seed of [2, 3, 4, 5]) {
  const st = playSeason(1996, seed);
  runs.push({ seed, awards: st.awards || computeAwards(st), A: analyse(st, 1996) });
}
const awardKeys = [["MVP", "mvp"], ["DPOY", "dpoy"], ["6MOY", "sixthMan"], ["MIP", "mip"], ["ROY", "roy"], ["COTY", "coty"],
  ["Scoring", "scoringChamp"], ["Reb", "rebChamp"], ["Ast", "astChamp"]];
for (const [label, key] of awardKeys) {
  const names = runs.map((r) => r.awards[key]?.name || "NONE");
  const distinct = new Set(names).size;
  const detail = runs.map((r) => {
    const a = r.awards[key];
    if (!a?.playerId) return `${a?.name || "NONE"} (${a?.teamId} ${a?.w}W)`;
    const x = r.A.scored.find((y) => y.row.playerId === a.playerId);
    const compRank = x?.real && r.A.matched.some((y) => y.row.playerId === a.playerId)
      ? 1 + r.A.matched.filter((y) => r.A.realComposite(y) > r.A.realComposite(x)).length : "-";
    return `${a.name} (realComp#${compRank})`;
  });
  console.log(`${label}: distinct winners ${distinct}/5 · ${detail.join(" · ")}`);
}
for (const [label, key, tier] of [["All-NBA 1st", "allNba", "first"], ["All-Defense 1st", "allDefense", "first"]]) {
  const sets = runs.map((r) => (r.awards[key][tier] || []).map((p) => p.name));
  const counts = {};
  for (const s of sets) for (const n of s) counts[n] = (counts[n] || 0) + 1;
  console.log(`${label}: ${sets.map((s, i) => `seed${i + 1}[${s.join(", ")}]`).join(" ")}`);
  console.log(`  repeat counts: ${Object.entries(counts).sort((a, b) => b[1] - a[1]).map(([n, c]) => `${n} x${c}`).join(" · ")}`);
}
console.log(`\nnote: no honors dataset in-repo -- real historical winners are not asserted; plausibility = roster.json real ranks only.`);
