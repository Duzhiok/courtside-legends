/**
 * B35 §37 measurement (READ-ONLY): minutes / rotation distribution, sim vs real.
 *
 * §32-§36 measured six personal stat channels (usage, rebound, assist,
 * steal/block, turnover); each attributed part of its per-game gap to
 * minutes (Stockton APG §34, Rodman RPG §33, Payton SPG §35 ...), but the
 * minutes allocation itself was never measured against real mpg. This script
 * measures it. No production code/parameter is changed.
 *
 * Mechanism being measured (read-only code inspection, playerMinutes.js +
 * gameplan.js + coachBehavior.js + coachStyle.js + sim.js):
 *   1. Role target: inferPlayerRole (ppg/OVR thresholds: alpha ppg>=25 or
 *      OVR>=90, starter ppg>=16 or OVR>=82, sixth ppg>=10 or OVR>=74,
 *      role OVR>=65, else bench) -> PLAYER_ROLES wantMin 36/30/24/18/12.
 *      ensureRoles sets targetMinutes = wantMin, clamped to staminaMinuteCap
 *      only when wantMin > cap+4. NOTE stamina itself is anchored to real
 *      mpg (ratings2k.js: 40 + mpg*1.35 + min(gp,78)*0.2, softCap 94-98),
 *      so the cap almost never binds a high-mpg man.
 *   2. fitMinuteBudget: only when booked targets > 240*1.1 = 264 (superteam
 *      guard); tier caps [34x5, 24, 22, 18, 14, then 6].
 *   3. Coach personality shapeMinutes: coreLoad moves the top-2 targets
 *      (+-4 / +-2.5 at full dial, clamped 40/38), depth moves starters 3-5
 *      (-+2.5), the bench rotation (target>=8) absorbs the difference,
 *      rookieTrust moves age<=22 non-core (+-3). Season CPU coaches are
 *      generic templates (autoFillTeam), so their dials are design values,
 *      not the real 1995/96 coaches.
 *   4. In-game enforcement (quiet sims): autoRotateByMinutes every few
 *      possessions -- a man sits when he is >=4 min ahead of his paced
 *      target (target*min(1.05, qFrac+0.14)) or past hardCap target+3
 *      (aggressive +2, OT +10), unless fatigue < 72+fatigueShift and not
 *      mustSit; the fresh man is the bench player with the most target
 *      minutes left (position-compatible first); late game, a bench man
 *      >3 min under target swaps with an on-court man at/over target.
 *      cpuAutoSub separately sits the most fatigued man at fatigue >= 62
 *      (+fatigueShift; aggressive 52, protectLead 78) for the freshest
 *      bench body. protectFouls (foulCaution dial > 50 only) sits a man at
 *      the classic foul limit for the quarter until the next quarter;
 *      six fouls force a sub. Garbage time is LIVE-ONLY: isGarbageTime
 *      returns false in quiet sims unless garbageTimeQuiet (Reborn), so
 *      season sims have NO blowout benching -- starters keep their targets
 *      in decided games.
 *   So the layers are: (a) target layer (role wantMin + stamina clamp +
 *   budget fit + coach shape), (b) enforcement layer (paced rotation +
 *   fatigue subs + foul sits), (c) game-length layer (OT adds minutes;
 *   no garbage-time subtraction in quiet sims).
 *
 * Part 1 (whole seasons, same protocol as §32-§36): 1995+1996, seed 1, via
 * createSeason + simUserNextGame with Math.random seeded. Real comparison =
 * roster.json rows for the same player-season (mpg/gp -- rounded per-game
 * rates, labelled). Concentration on the SAME player pool both sides (sim
 * 12-man rosters matched to real rows, gp>=20), full-real-roster reference
 * alongside:
 *   - team minutes/game level (240 + OT), MPG distribution, top1/top5
 *     share, Gini, rotation depth (>=10/>=20/>=30 mpg), bench share;
 *   - Spearman sim vs real MPG, by card pos, by real-mpg tiers
 *     (stars >=32, starters 24-32, rotation 12-24, deep bench <12);
 *   - named extremes both ways with role/OVR/target;
 *   - Spearman vs OVR/stamina/age/ppg, sim vs real; wantMin/ensureRoles
 *     target vs realized minutes by role; booked-target sums vs the 240
 *     budget and the 264 fitMinuteBudget trigger; coach dial spread;
 *   - cross-reference §32-§36 named cases: per-game = per36 x mpg/36,
 *     counterfactual at real minutes -- RULE-DERIVED, labelled.
 *
 * Part 2 (mechanism ablation, 1996, paired seeds): 150 games, same matchups
 * and seeds per variant, mutating only this script's own team copies:
 *   base                 untouched
 *   coach-neutral        coach id/archetype stripped -> profile null (all
 *                        six dials neutral; coach tactics kept)
 *   coredepth-neutral    coreLoad/depth/rookieTrust = 50 via a registered
 *                        STYLE_ENTRIES copy (other dials + tempoLean kept)
 *   fatiguefoul-neutral  fatigueTolerance/foulCaution = 50, same technique
 *   target-real          targetMinutes = real mpg (fitMinuteBudget and the
 *                        stamina clamp still apply inside wrapTeam --
 *                        combined, labelled)
 *   target-equal         targetMinutes = 20 for all (wantMin equalized)
 *   stamina-neutral      stamina = 90 for all (cap + fatigue recovery --
 *                        combined, labelled)
 * What cannot be isolated read-only: autoRotateByMinutes' pace/hardCap
 * constants, cpuAutoSub fatigue thresholds, fitMinuteBudget tier caps and
 * the quiet-sim garbage-time absence live inside sim.js/gameplan.js with no
 * input switch; formula shapes are shown analytically instead (Part 3,
 * RULE-DERIVED; PLAYER_ROLES/inferPlayerRole/staminaMinuteCap/shapeMinutes
 * inputs are evaluated directly where exported).
 *
 * Usage: node scripts/measure/b35-minutes-distribution.mjs [years=1995,1996] [seed=1]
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
import { PLAYER_ROLES, inferPlayerRole, staminaMinuteCap, suggestTargetMinutes } from "../../js/data/playerMinutes.js";
import { coachStyleFor, STYLE_ENTRIES } from "../../js/data/coachStyle.js";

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
const topShare = (values, k) => {
  const v = [...values].sort((a, b) => b - a);
  const total = sum(v);
  return total ? sum(v.slice(0, k)) / total : NaN;
};
// ensureRoles target (gameplan.js): wantMin, clamped to cap only if wantMin > cap+4.
const ensureTarget = (card) => {
  const want = PLAYER_ROLES[inferPlayerRole(card)]?.wantMin ?? 20;
  const cap = staminaMinuteCap(card);
  return want > cap + 4 ? cap : want;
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
const ROLES = ["alpha", "starter", "sixth", "role", "bench"];
const TIERS = [["stars >=32", 32, 99], ["starters 24-32", 24, 32], ["rotation 12-24", 12, 24], ["deep bench <12", 0, 12]];
const NAMED = ["John Stockton", "Dennis Rodman", "Gary Payton", "Karl Malone", "Dikembe Mutombo", "Reggie Miller", "Michael Jordan", "Scottie Pippen", "Shaquille O'Neal", "Hakeem Olajuwon"];
const roleOf = (p) => (p.card ? inferPlayerRole(p.card) : "-");
const tagOf = (p) => `role ${roleOf(p)} OVR ${p.card ? overall(p.card) : "-"} stam ${p.card?.stamina} target ${p.card ? ensureTarget(p.card) : "-"}`;

for (const year of YEARS) {
  const st = playSeason(year, SEED);
  const realById = new Map(ROWS.filter((r) => r.season === year).map((r) => [r.id, r]));
  const cardById = new Map(PLAYERS.filter((p) => p.season === year).map((p) => [p.id, p]));
  const players = [];
  for (const row of Object.values(st.playerSeason)) {
    const real = realById.get(row.playerId);
    if (!real || row.stats.gp < 20 || real.gp < 20) continue;
    players.push({
      id: row.playerId, name: row.name, team: row.teamId, pos: cardById.get(row.playerId)?.pos || real.pos,
      card: cardById.get(row.playerId), real, stats: row.stats,
      simGp: row.stats.gp, simMpg: row.stats.min / row.stats.gp, simTotMin: row.stats.min,
      realGp: real.gp, realMpg: real.mpg, realTotMin: real.mpg * real.gp,
    });
  }
  const byTeam = new Map();
  for (const p of players) byTeam.set(p.team, [...(byTeam.get(p.team) || []), p]);
  const teams = [...byTeam.entries()].filter(([, ps]) => ps.length >= 8);
  console.log(`\n===== Part 1 · ${year} whole season, seed ${SEED} · matched pool ${players.length} players · ${teams.length} teams =====`);

  // Level + concentration + depth (matched pool; per-game mpg shares remove
  // the gp structure difference, season-total shares keep it -- both shown).
  const lvl = { sim: [], real: [] };
  const conc = { simTot1: [], realTot1: [], simTot5: [], realTot5: [], simPg1: [], realPg1: [], simPg5: [], realPg5: [], simBench: [], realBench: [] };
  const depth = { sim10: [], real10: [], sim20: [], real20: [], sim30: [], real30: [] };
  const ginis = { sim: [], real: [], simRot: [], realRot: [] };
  for (const [, ps] of teams) {
    lvl.sim.push(sum(ps, (p) => p.simTotMin) / Math.max(...ps.map((p) => p.simGp)));
    lvl.real.push(sum(ps, (p) => p.realTotMin) / Math.max(...ps.map((p) => p.realGp)));
    conc.simTot1.push(topShare(ps.map((p) => p.simTotMin), 1));
    conc.realTot1.push(topShare(ps.map((p) => p.realTotMin), 1));
    conc.simTot5.push(topShare(ps.map((p) => p.simTotMin), 5));
    conc.realTot5.push(topShare(ps.map((p) => p.realTotMin), 5));
    conc.simPg1.push(topShare(ps.map((p) => p.simMpg), 1));
    conc.realPg1.push(topShare(ps.map((p) => p.realMpg), 1));
    conc.simPg5.push(topShare(ps.map((p) => p.simMpg), 5));
    conc.realPg5.push(topShare(ps.map((p) => p.realMpg), 5));
    conc.simBench.push(1 - topShare(ps.map((p) => p.simMpg), 5));
    conc.realBench.push(1 - topShare(ps.map((p) => p.realMpg), 5));
    depth.sim10.push(ps.filter((p) => p.simMpg >= 10).length);
    depth.real10.push(ps.filter((p) => p.realMpg >= 10).length);
    depth.sim20.push(ps.filter((p) => p.simMpg >= 20).length);
    depth.real20.push(ps.filter((p) => p.realMpg >= 20).length);
    depth.sim30.push(ps.filter((p) => p.simMpg >= 30).length);
    depth.real30.push(ps.filter((p) => p.realMpg >= 30).length);
    ginis.sim.push(gini(ps.map((p) => p.simMpg)));
    ginis.real.push(gini(ps.map((p) => p.realMpg)));
    const rot = ps.filter((p) => p.simMpg >= 10 && p.realMpg >= 10);
    ginis.simRot.push(gini(rot.map((p) => p.simMpg)));
    ginis.realRot.push(gini(rot.map((p) => p.realMpg)));
  }
  const realFull = { top1: [], top5: [], d10: [], d20: [] };
  {
    const byRealTeam = new Map();
    for (const r of ROWS.filter((x) => x.season === year && x.gp >= 20)) byRealTeam.set(r.team, [...(byRealTeam.get(r.team) || []), r]);
    for (const [, rs] of byRealTeam) if (rs.length >= 8) {
      realFull.top1.push(topShare(rs.map((r) => r.mpg), 1));
      realFull.top5.push(topShare(rs.map((r) => r.mpg), 5));
      realFull.d10.push(rs.filter((r) => r.mpg >= 10).length);
      realFull.d20.push(rs.filter((r) => r.mpg >= 20).length);
    }
  }
  console.log(`team minutes/game level (matched pool): sim ${f1(mean(lvl.sim))} vs real ${f1(mean(lvl.real))} (240 = regulation; excess = OT + pool coverage)`);
  console.log(`team minute share, per-game mpg basis (matched pool): top1 sim ${pct(mean(conc.simPg1))} vs real ${pct(mean(conc.realPg1))} · top5 sim ${pct(mean(conc.simPg5))} vs real ${pct(mean(conc.realPg5))} · bench (outside top5) sim ${pct(mean(conc.simBench))} vs real ${pct(mean(conc.realBench))} · real full-roster top1 ${pct(mean(realFull.top1))} top5 ${pct(mean(realFull.top5))}`);
  console.log(`team minute share, season-total basis (matched pool): top1 sim ${pct(mean(conc.simTot1))} vs real ${pct(mean(conc.realTot1))} · top5 sim ${pct(mean(conc.simTot5))} vs real ${pct(mean(conc.realTot5))}`);
  console.log(`rotation depth per team (matched pool): >=10mpg sim ${f1(mean(depth.sim10))} vs real ${f1(mean(depth.real10))} (full ${f1(mean(realFull.d10))}) · >=20mpg sim ${f1(mean(depth.sim20))} vs real ${f1(mean(depth.real20))} (full ${f1(mean(realFull.d20))}) · >=30mpg sim ${f1(mean(depth.sim30))} vs real ${f1(mean(depth.real30))}`);
  console.log(`Gini of MPG (per team, matched pool): sim ${f2(mean(ginis.sim))} vs real ${f2(mean(ginis.real))} · rotation-only (mpg>=10 both) sim ${f2(mean(ginis.simRot))} vs real ${f2(mean(ginis.realRot))}`);

  const sM = players.map((p) => p.simMpg).sort((a, b) => a - b);
  const rM = players.map((p) => p.realMpg).sort((a, b) => a - b);
  const ratio = players.map((p) => p.simMpg / Math.max(0.1, p.realMpg)).sort((a, b) => a - b);
  console.log(`MPG distribution (matched pool n=${players.length}): mean sim ${f1(mean(sM))} (sd ${f1(sd(sM))}) vs real ${f1(mean(rM))} (sd ${f1(sd(rM))})`);
  for (const q of [0.1, 0.25, 0.5, 0.75, 0.9, 0.95, 0.99]) {
    console.log(`  p${Math.round(q * 100)}: MPG sim ${f1(quantile(sM, q))} vs real ${f1(quantile(rM, q))} · ratio p${Math.round(q * 100)} ${f2(quantile(ratio, q))}`);
  }
  console.log(`  max: MPG sim ${f1(sM[sM.length - 1])} vs real ${f1(rM[rM.length - 1])} · sim gp mean ${f1(mean(players.map((p) => p.simGp)))} vs real gp mean ${f1(mean(players.map((p) => p.realGp)))}`);
  console.log(`  Spearman sim vs real MPG ${f2(spearman(players.map((p) => p.simMpg), players.map((p) => p.realMpg)))} · Pearson ${f2(pearson(players.map((p) => p.simMpg), players.map((p) => p.realMpg)))} · mean |sim-real| ${f1(mean(players.map((p) => Math.abs(p.simMpg - p.realMpg))))} min · mean signed ${f1(mean(players.map((p) => p.simMpg - p.realMpg)))} min`);

  console.log(`by real-mpg tier (matched pool): ` + TIERS.map(([label, lo, hi]) => {
    const ps = players.filter((p) => p.realMpg >= lo && p.realMpg < hi);
    return ps.length ? `${label} n=${ps.length} real ${f1(mean(ps.map((p) => p.realMpg)))} sim ${f1(mean(ps.map((p) => p.simMpg)))} ratio ${f2(mean(ps.map((p) => p.simMpg)) / mean(ps.map((p) => p.realMpg)))}` : `${label} n=0`;
  }).join(" · "));
  console.log(`by card pos (matched pool): ` + POS.map((pos) => {
    const ps = players.filter((p) => p.pos === pos);
    return ps.length ? `${pos} n=${ps.length} real ${f1(mean(ps.map((p) => p.realMpg)))} sim ${f1(mean(ps.map((p) => p.simMpg)))} ratio ${f2(mean(ps.map((p) => p.simMpg)) / mean(ps.map((p) => p.realMpg)))}` : `${pos} n=0`;
  }).join(" · "));

  const withCard = players.filter((p) => p.card);
  const ATTRS = [["OVR", (c) => overall(c)], ["stamina", (c) => c.stamina], ["age", (c) => c.age ?? 26], ["rawPpg", (c) => c.raw?.ppg ?? 0], ["scoring", (c) => c.scoring], ["wantMin", (c) => PLAYER_ROLES[inferPlayerRole(c)].wantMin], ["ensureTarget", (c) => ensureTarget(c)]];
  console.log(`Spearman vs MPG (sim | real): ` + ATTRS.map(([k, fn]) =>
    `${k} ${f2(spearman(withCard.map((p) => fn(p.card)), withCard.map((p) => p.simMpg)))}|${f2(spearman(withCard.map((p) => fn(p.card)), withCard.map((p) => p.realMpg)))}`).join(" · "));

  console.log(`by inferred role (matched pool): ` + ROLES.map((role) => {
    const ps = withCard.filter((p) => inferPlayerRole(p.card) === role);
    if (!ps.length) return `${role} n=0`;
    return `${role} n=${ps.length} wantMin ${PLAYER_ROLES[role].wantMin} ensureTarget ${f1(mean(ps.map((p) => ensureTarget(p.card))))} suggest ${f1(mean(ps.map((p) => suggestTargetMinutes(p.card))))} realized sim ${f1(mean(ps.map((p) => p.simMpg)))} real ${f1(mean(ps.map((p) => p.realMpg)))} realized-target ${f1(mean(ps.map((p) => p.simMpg - ensureTarget(p.card))))}`;
  }).join(" · "));
  const capped = withCard.filter((p) => ensureTarget(p.card) < PLAYER_ROLES[inferPlayerRole(p.card)].wantMin);
  console.log(`stamina clamp binds (ensureTarget < wantMin): ${capped.length}/${withCard.length} players`);

  // Booked targets + coach dials from the season's own 12-man rosters.
  const booked = [], dials = { coreLoad: [], depth: [], fatigueTolerance: [], foulCaution: [], rookieTrust: [] };
  let fitTriggers = 0, profileNull = 0, teamCount = 0;
  for (const t of Object.values(st.teams)) {
    if (!t.players?.length) continue;
    teamCount += 1;
    const sumT = sum(t.players, (c) => ensureTarget(c));
    booked.push(sumT);
    if (sumT > 264) fitTriggers += 1;
    const prof = coachStyleFor(t.coach);
    if (!prof) profileNull += 1;
    else for (const d of Object.keys(dials)) dials[d].push(prof[d]);
  }
  console.log(`booked ensureTargets per 12-man roster: mean ${f1(mean(booked))} min ${f1(Math.min(...booked))} max ${f1(Math.max(...booked))} (budget 240, fitMinuteBudget trigger >264: ${fitTriggers}/${teamCount} teams)`);
  console.log(`season coach profiles: null ${profileNull}/${teamCount} · dial means ` + Object.entries(dials).map(([d, v]) => `${d} ${v.length ? f1(mean(v)) : "-"} (sd ${v.length ? f1(sd(v)) : "-"})`).join(" · "));

  console.log(`named: name · sim mpg vs real mpg`);
  for (const name of NAMED) {
    const p = players.find((x) => x.name === name);
    if (!p) { console.log(`  ${name}: not in matched pool (gp<20 one side or not rostered)`); continue; }
    console.log(`  ${name} (${p.team}, pos ${p.pos}, ${tagOf(p)}): sim ${f1(p.simMpg)} vs real ${f1(p.realMpg)} (ratio ${f2(p.simMpg / p.realMpg)})`);
  }
  const under = players.filter((p) => p.realMpg >= 28).sort((a, b) => (a.simMpg - a.realMpg) - (b.simMpg - b.realMpg)).slice(0, 8);
  console.log(`most under-played (real mpg>=28, by sim-real): ` + under.map((p) => `${p.name} ${f1(p.simMpg)} vs ${f1(p.realMpg)} (${f2(p.simMpg / p.realMpg)}x, pos ${p.pos}, ${tagOf(p)})`).join(" · "));
  const over = players.filter((p) => p.realMpg <= 15).sort((a, b) => (b.simMpg - b.realMpg) - (a.simMpg - a.realMpg)).slice(0, 8);
  console.log(`most over-played (real mpg<=15, by sim-real): ` + over.map((p) => `${p.name} ${f1(p.simMpg)} vs ${f1(p.realMpg)} (${f2(p.simMpg / p.realMpg)}x, pos ${p.pos}, ${tagOf(p)})`).join(" · "));
  const topSim = [...players].sort((a, b) => b.simMpg - a.simMpg).slice(0, 6);
  console.log(`top sim MPG: ` + topSim.map((p) => `${p.name} ${f1(p.simMpg)} (real ${f1(p.realMpg)})`).join(" · "));

  // Cross-reference §32-§36 named cases [rule-derived counterfactual].
  const CASES = [
    ["John Stockton", "ast", "apg", "APG (§34)"],
    ["Dennis Rodman", "reb", "rpg", "RPG (§33)"],
    ["Gary Payton", "stl", "spg", "SPG (§35)"],
    ["Karl Malone", "reb", "rpg", "RPG (§33)"],
    ["Dikembe Mutombo", "blk", "bpg", "BPG (§35)"],
    ["Reggie Miller", "fga", "fga", "FGA/g (§32)"],
    ["Scott Skiles", "reb", "rpg", "RPG (§33)"],
  ];
  console.log(`cross-reference named cases [counterfactual rule-derived: sim per36 x real mpg/36]:`);
  for (const [name, simKey, realKey, label] of CASES) {
    const p = players.find((x) => x.name === name);
    if (!p) { console.log(`  ${name} ${label}: not in matched pool`); continue; }
    const simPg = p.stats[simKey] / p.simGp;
    const sim36 = (simPg / p.simMpg) * 36;
    const cf = (sim36 * p.realMpg) / 36;
    const realPg = p.real[realKey];
    const gap = simPg - realPg;
    const minPart = cf - simPg;
    console.log(`  ${name} ${label}: sim ${f2(simPg)}/g (${f1(p.simMpg)} mpg, ${f2(sim36)}/36) vs real ${f2(realPg)}/g (${f1(p.realMpg)} mpg) · at real minutes ${f2(cf)}/g · gap ${f2(gap)} = minutes ${f2(-minPart)} + per-minute ${f2(cf - realPg)}`);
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
const real96 = new Map(ROWS.filter((r) => r.season === ABL_YEAR).map((r) => [r.id, r]));
// Register a dial-ablated copy of a team's coach profile under a fresh id
// (STYLE_ENTRIES is exported for exactly this); other dials and tempoLean
// are pinned to the original profile so only the named dials move.
function ablateDials(team, variant, reset) {
  const prof = coachStyleFor(team.coach);
  if (!prof || !team.coach) return;
  const id = `b35min-${variant}-${team.coach.id || team.coach.archetype || "coach"}`;
  if (!STYLE_ENTRIES.has(id)) {
    const inferred = { ...prof };
    for (const d of reset) inferred[d] = 50;
    STYLE_ENTRIES.set(id, { id, source: "template", template: "b35-ablation", inferred, tempoLean: prof.tempoLean });
  }
  team.coach = { ...team.coach, id, archetype: undefined };
}
const VARIANTS = {
  base: () => {},
  "coach-neutral": (team) => { if (team.coach) team.coach = { ...team.coach, id: "b35min-no-profile", archetype: undefined }; },
  "coredepth-neutral": (team) => ablateDials(team, "coredepth", ["coreLoad", "depth", "rookieTrust"]),
  "fatiguefoul-neutral": (team) => ablateDials(team, "fatiguefoul", ["fatigueTolerance", "foulCaution"]),
  "target-real": (team) => { for (const p of team.players) p.targetMinutes = p.raw?.mpg ?? 20; },
  "target-equal": (team) => { for (const p of team.players) p.targetMinutes = 20; },
  "stamina-neutral": (team) => { for (const p of team.players) p.stamina = 90; },
};

console.log(`\n===== Part 2 · ${ABL_YEAR} ablation, ${matchups.length} paired games per variant =====`);
for (const [variant, mutate] of Object.entries(VARIANTS)) {
  const teamAgg = new Map();
  let teamGames = 0, minTotal = 0;
  matchups.forEach(([homeMeta, awayMeta], g) => {
    withRng(seededStream(hashSeed(`b35min-build|${g}`)), () => {
      const home = buildCpuTeamForYear(ABL_YEAR, homeMeta, new Set());
      const away = buildCpuTeamForYear(ABL_YEAR, awayMeta, new Set());
      mutate(home); mutate(away);
      const sim = new GameSim({
        home, away, youSide: "home", injuries: false, speed: 3,
        rng: seededStream(hashSeed(`b35min|${g}`)),
        onEvent: () => {}, onTick: () => {}, onEnd: () => {},
      });
      sim.runFast();
      for (const side of [sim.home, sim.away]) {
        teamGames += 1;
        const tid = side.teamId || side.name;
        if (!teamAgg.has(tid)) teamAgg.set(tid, new Map());
        const agg = teamAgg.get(tid);
        for (const p of side.roster) {
          minTotal += p.stats?.min || 0;
          const a = agg.get(p.id) || { id: p.id, name: p.name, pos: p.pos, min: 0, games: 0, target: p.targetMinutes ?? null };
          a.min += p.stats?.min || 0; a.games += 1;
          agg.set(p.id, a);
        }
      }
    });
  });
  const top1s = [], top5s = [], ginisA = [], d10 = [], d20 = [], benchShare = [];
  const all = [];
  for (const [, agg] of teamAgg) {
    const ps = [...agg.values()].map((p) => ({ ...p, mpg: p.min / Math.max(1, p.games) }));
    all.push(...ps);
    top1s.push(topShare(ps.map((p) => p.mpg), 1));
    top5s.push(topShare(ps.map((p) => p.mpg), 5));
    benchShare.push(1 - topShare(ps.map((p) => p.mpg), 5));
    ginisA.push(gini(ps.map((p) => p.mpg)));
    d10.push(ps.filter((p) => p.mpg >= 10).length);
    d20.push(ps.filter((p) => p.mpg >= 20).length);
  }
  const matched = all.filter((p) => real96.has(p.id));
  const tierLine = TIERS.map(([label, lo, hi]) => {
    const ps = matched.filter((p) => real96.get(p.id).mpg >= lo && real96.get(p.id).mpg < hi);
    return ps.length ? `${label} sim ${f1(mean(ps.map((p) => p.mpg)))} (real ${f1(mean(ps.map((p) => real96.get(p.id).mpg)))})` : `${label} n=0`;
  }).join(" · ");
  const named = {};
  for (const p of all) if (NAMED.includes(p.name)) named[p.name] = p.mpg;
  console.log(`${variant}: team min/g ${f1(minTotal / teamGames)} · top1 ${pct(mean(top1s))} top5 ${pct(mean(top5s))} bench ${pct(mean(benchShare))} · Gini(MPG) ${f2(mean(ginisA))} · depth >=10 ${f1(mean(d10))} >=20 ${f1(mean(d20))} · Spearman vs real mpg ${f2(spearman(matched.map((p) => p.mpg), matched.map((p) => real96.get(p.id).mpg)))} · mean |sim-real| ${f1(mean(matched.map((p) => Math.abs(p.mpg - real96.get(p.id).mpg))))}`);
  console.log(`  tiers: ${tierLine}`);
  console.log(`  named mpg: ` + NAMED.map((n) => named[n] != null ? `${n} ${f1(named[n])}` : `${n} absent`).join(" · "));
}

// ---------- Part 3: formula shapes [rule-derived] ----------
console.log(`\n===== Part 3 · formula shapes [rule-derived, formulas from playerMinutes.js/gameplan.js/coachBehavior.js/sim.js/ratings2k.js] =====`);
{
  console.log(`PLAYER_ROLES wantMin: ` + ROLES.map((r) => `${r} ${PLAYER_ROLES[r].wantMin}`).join(" · ") + ` · inferPlayerRole: alpha ppg>=25|OVR>=90, starter ppg>=16|OVR>=82, sixth ppg>=10|OVR>=74, role OVR>=65, else bench (bargain & OVR<86 -> sixth)`);
  for (const stam of [45, 55, 65, 75, 85, 92, 96]) {
    console.log(`stamina ${stam}: staminaMinuteCap ${staminaMinuteCap({ stamina: stam, skills: [] })}`);
  }
  for (const mpg of [8, 12, 20, 28, 35, 40]) {
    const raw = 40 + mpg * 1.35 + Math.min(78, 78) * 0.2 + (mpg >= 38 ? 4 : 0);
    console.log(`stamina anchor at real mpg ${mpg} (gp>=78): raw ${f1(raw)} pre-softCap (softCap 94-98, clamp 35-98)`);
  }
  console.log(`shapeMinutes full-dial swings: core1 +-4 (clamp 14-40), core2 +-2.5 (12-38), starters 3-5 -+2.5 depth (14-38), bench absorbs the moved total (clamp 4-26), rookie age<=22 +-3 (0-24); neutral dial = no move`);
  console.log(`autoRotateByMinutes: sits the man furthest over pace when overPace>=4 (aggressive 2.5) or min>=target+3 (aggressive +2, OT +10); paced target = target*min(1.05, qFrac+0.14); fatigue gate 72+fatigueShift (aggressive 58) unless mustSit; fresh = most target-minutes left; late put-back needs bench man >3 under target and >4 min budget gap vs expendable`);
  console.log(`cpuAutoSub: most-fatigued man sits at fatigue>=62+fatigueShift (aggressive 52, protectLead 78) or perfMult<=0.90+perfFloorShift; fresh = least fatigued (same-pos preferred); skipped if fresh is <12 fatigue fresher and >10 OVR worse`);
  console.log(`protectFouls: only foulCaution>50; classic limits Q1 2 / Q2 3 / Q3 4 / Q4 5 at full caution (+1 below dial 0.75); sits until next quarter; off in last 2:00 of Q4 and in OT; 6 fouls always force a sub`);
  console.log(`garbage time: isGarbageTime is false in quiet sims (season/ablation) unless garbageTimeQuiet (Reborn only) -- no blowout benching in this protocol; live margin 20-+6 by garbageMargin dial`);
  console.log(`fitMinuteBudget: triggers only when booked targets >264; tier caps [34,34,34,34,34,24,22,18,14] then 6; bench trimmed first`);
  // A synthetic 12-man booked sum at role wantMins.
  for (const mix of [[1, 4, 2, 3, 2], [2, 3, 2, 3, 2], [0, 5, 3, 2, 2], [1, 3, 3, 3, 2]]) {
    const bookedMix = sum(mix.map((n, i) => n * PLAYER_ROLES[ROLES[i]].wantMin));
    console.log(`booked wantMin mix alpha/starter/sixth/role/bench ${mix.join("/")} = ${bookedMix} (budget 240)`);
  }
}
console.log(`\nnotes: counterfactuals + Part 3 are rule-derived (labelled); everything else measured on the current engine. Real = roster.json same player-season (mpg is a rounded per-game rate). Matched pool = sim 12-man rosters vs real rows, gp>=20 both; per-game mpg shares remove the gp-structure difference, season-total shares keep it. target-real still passes through fitMinuteBudget + stamina clamp inside wrapTeam; stamina-neutral moves cap and fatigue recovery together; coach dial variants pin tempoLean and the unreset dials. autoRotateByMinutes/cpuAutoSub constants, fitMinuteBudget caps and the quiet-sim garbage-time absence have no read-only input switch and were not ablated.`);
