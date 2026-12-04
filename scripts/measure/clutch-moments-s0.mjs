// Clutch Moments S0 (#4 关键时刻 / 生涯名场面): what today's one takeover
// question + big_shot already cover, and how many clutch situations never
// produce a question. Assessment only — no revival, no production change.
//
// Four parts, all on real code, nothing re-implemented:
//
//   (A) per real Reborn season: 6 full seasons (3 seeds x trust 25/80, the
//       #9/#8/#13 harness) with a recording onTakeover hook that declines
//       every ask (returns null) but logs each eligibility moment. playChoice
//       no-ops on a null decision, so the sim path is identical to the
//       no-hook harness (rivalry-s0.mjs proves the pattern). Moments are
//       eligible possessions (Q4/OT, clock <= 120, margin <= 5, our ball,
//       hero on court) — in a rivalry game the window widens to 180/8.
//   (B) the coverage gap, per possession: driveGame with a step wrapper
//       that records every possession's state (quarter/clock/margin/ball/
//       hero on court). Clutch episodes are maximal runs of in-window
//       possessions. The first eligibility moment in a game is the one
//       question today; every later eligible episode, and every episode
//       where the hero is never on court or never has the ball, is a
//       situation that never produces a question.
//   (C) big_shot / clutchOnly's actual share: paired games, same seed,
//       Billups (DET 2004 — one of only two cards with big_shot) with the
//       skill vs the same card with it stripped. The sig shot log
//       (shotLogOf) attributes big_shot firings/makes directly; the step
//       wrapper counts the hero's clutch-window (Q4, |margin| <= 8 — the
//       skill's own late && close gate) threes in each arm.
//   (D) revival-cost sketch: static counts of the dormant clutch seams
//       (no implementation) — how many clutch references each file carries,
//       and the seam inventory a preset -> real-game conversion would touch.
//
// Usage: node scripts/measure/clutch-moments-s0.mjs [seeds...]
// Deterministic: same args print the same totals (checksum at the end).
import { readFileSync } from "node:fs";
import { GameSim } from "../../js/engine/sim.js";
import { hashSeed, seededStream } from "../../js/core/seededRandom.js";
import { realTeam } from "../../tests/helpers/realGame.js";
import { buildSeason, driveGame, playGame, REBORN_GAMES_PER_WEEK } from "../../js/reborn/season.js";
import { createRebornState, buildPlayerCard } from "../../js/reborn/identity.js";
import { chooseFocus } from "../../js/reborn/training.js";
import { overall } from "../../js/data/players.js";
import { shotLogOf } from "../../js/engine/shotLog.js";
import { DEFAULT_TAKEOVER_WINDOW, RIVALRY_TAKEOVER_WINDOW } from "../../js/reborn/rivalry.js";
import { DEFAULT_CLUTCH_SCENARIO } from "../../js/engine/clutchController.js";

const ROWS = JSON.parse(readFileSync(new URL("../../js/data/roster.json", import.meta.url), "utf8")).players;
const seeds = process.argv.slice(2).length ? process.argv.slice(2) : ["cm-s1", "cm-s2", "cm-s3"];
const TRUSTS = [25, 80];
const OPPONENTS = [["SEA", 1996], ["LAL", 2001], ["SAS", 1999], ["HOU", 1995], ["DET", 2004], ["BOS", 1986], ["UTA", 1997], ["PHO", 2005], ["LAL", 1987], ["NYK", 1994]];
const avg = (xs) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : 0);
const f1 = (v) => (Math.round(v * 10) / 10).toFixed(1);
const f2 = (v) => (Math.round(v * 100) / 100).toFixed(2);
const se = (a) => { const m = avg(a); return Math.sqrt(a.reduce((t, v) => t + (v - m) ** 2, 0) / Math.max(1, a.length - 1) / Math.max(1, a.length)); };
const MOD = 1000000007;

// ---- A: real Reborn seasons, recording hook (declines every ask) ---------
function recordingHook(moments) {
  return ({ sim }) => {
    moments.push({
      quarter: sim.quarter,
      clock: Math.round(Number(sim.clock) || 0),
      margin: Math.abs((sim.score?.home || 0) - (sim.score?.away || 0)),
    });
    return null;
  };
}
const isDefaultEligible = (m) => m.clock <= DEFAULT_TAKEOVER_WINDOW.clock && m.margin <= DEFAULT_TAKEOVER_WINDOW.margin;
const isRivalryOnly = (m) => !isDefaultEligible(m) && m.clock <= RIVALRY_TAKEOVER_WINDOW.clock && m.margin <= RIVALRY_TAKEOVER_WINDOW.margin;

let checksumA = 0;
const seasonRows = [];
for (const startTrust of TRUSTS) {
  for (const seed of seeds) {
    let reborn = createRebornState(seed, ROWS);
    reborn.player.coachTrust = startTrust;
    const season = buildSeason(reborn, ROWS);
    const heroCard = buildPlayerCard(reborn.identity, ROWS, { season: reborn.player.seasonYear });
    const s = { seed, startTrust, hero: heroCard.name, team: reborn.player.teamId, games: 0, moments: 0, rivalryOnlyMoments: 0, gamesWithMoment: 0, gamesNoMoment: 0, rivalryGames: 0, rivalryMoments: 0 };
    for (let g = 0; g < season.games.length; g++) {
      const week = Math.floor(season.index / REBORN_GAMES_PER_WEEK) + 1;
      if (reborn.player.training?.week !== week) reborn = chooseFocus(reborn, "shooting", week);
      const moments = [];
      const out = await playGame(reborn, season, ROWS, { onTakeover: recordingHook(moments) });
      if (!out) break;
      reborn = out.reborn;
      const r = out.report;
      s.games += 1;
      if (r.takeover) throw new Error(`takeover fired under a declining hook (${seed} game ${r.game})`);
      const rivalGame = (r.rivalry?.met?.length || 0) > 0 || (r.rivalry?.missed?.length || 0) > 0;
      if (rivalGame) s.rivalryGames += 1;
      s.moments += moments.length;
      s.rivalryOnlyMoments += moments.filter(isRivalryOnly).length;
      if (rivalGame) s.rivalryMoments += moments.length;
      if (moments.length > 0) s.gamesWithMoment += 1;
      else s.gamesNoMoment += 1;
    }
    checksumA = (checksumA + s.moments * 31 + s.rivalryOnlyMoments * 17 + s.gamesWithMoment * 7 + s.games * 3) % MOD;
    seasonRows.push(s);
    console.log(`A ${seed} start=${startTrust} ${heroCard.name} (${s.team}, ${heroCard.pos} OVR ${overall(heroCard)}): ${s.games} games, ${s.moments} eligibility moments (${f1(s.moments / s.games)} per game), games with >=1 moment ${s.gamesWithMoment}/${s.games}, rivalry-only moments ${s.rivalryOnlyMoments}, rivalry games ${s.rivalryGames} (${s.rivalryMoments} moments)`);
  }
}
const totGamesA = seasonRows.reduce((t, s) => t + s.games, 0);
const totMomentsA = seasonRows.reduce((t, s) => t + s.moments, 0);
const totWithA = seasonRows.reduce((t, s) => t + s.gamesWithMoment, 0);
const totRivalryOnlyA = seasonRows.reduce((t, s) => t + s.rivalryOnlyMoments, 0);
console.log(`---- A: ${seasonRows.length} seasons, ${totGamesA} games, ${totMomentsA} eligibility moments (${f2(totMomentsA / totGamesA)} per game); games with >=1 moment ${totWithA}/${totGamesA} (${Math.round((100 * totWithA) / totGamesA)}%), games with NO moment ${totGamesA - totWithA} (${Math.round((100 * (totGamesA - totWithA)) / totGamesA)}%); rivalry-only moments ${totRivalryOnlyA} (${totMomentsA ? Math.round((100 * totRivalryOnlyA) / totMomentsA) : 0}% of all moments)`);
console.log(`checksum A ${checksumA} (same args => same checksum)`);

// ---- B: episode coverage gap, per possession -----------------------------
// One step = one possession. Record the pre-step state; an episode is a
// maximal run of consecutive in-window steps. The first eligibility moment
// in a game is today's one question; everything after it, and every episode
// with no eligible step at all, never produces a question.
function episodesOf(trace, clockMax, marginMax) {
  const eps = [];
  let cur = null;
  for (let i = 0; i < trace.length; i++) {
    const st = trace[i];
    const inside = st.q >= 4 && st.clock <= clockMax && Math.abs(st.margin) <= marginMax;
    if (inside) {
      if (!cur) cur = { start: i, end: i, steps: 0, heroOnCourt: false, ourBall: false, eligibleSteps: 0 };
      cur.end = i;
      cur.steps += 1;
      if (st.onCourt) cur.heroOnCourt = true;
      if (st.mine) cur.ourBall = true;
      if (st.mine && st.onCourt) cur.eligibleSteps += 1;
    } else if (cur) {
      eps.push(cur);
      cur = null;
    }
  }
  if (cur) eps.push(cur);
  return eps;
}

async function driveObserved(team, heroName, seed, opp) {
  const home = realTeam(team[0], team[1]);
  const away = realTeam(opp[0], opp[1]);
  const sim = new GameSim({ home, away, youSide: "home", injuries: false, speed: 3, rng: seededStream(hashSeed(seed)), onEvent() {}, onTick() {}, onEnd() {} });
  Object.assign(sim, { autoOffense: true, autoDefense: true, autoRotation: true });
  const id = sim.home.roster.find((p) => p.name.includes(heroName))?.id;
  if (!id) return null;
  const trace = [];
  const hookSteps = [];
  let stepIdx = 0;
  // Record the POST-step state: the hook's eligibility check reads the
  // state after the step, so an episode must start at the step whose
  // post-state first enters the window (a pre-step record would miss the
  // step that ticks the clock under the limit or moves the margin inside).
  const rawStep = sim.step.bind(sim);
  sim.step = () => {
    rawStep();
    const mine = sim.possession === sim.youSide;
    const you = sim.youSide === "home" ? sim.home : sim.away;
    trace.push({ q: sim.quarter, clock: Math.round(Number(sim.clock) || 0), margin: (sim.score?.[sim.youSide] || 0) - (sim.score?.[sim.youSide === "home" ? "away" : "home"] || 0), mine, onCourt: !!you.onCourt?.some((p) => p.id === id), idx: stepIdx });
    stepIdx += 1;
  };
  const out = await driveGame(sim, id, { onTakeover: () => { hookSteps.push(stepIdx); return null; } });
  if (out.takeover) throw new Error(`takeover fired under a declining hook (${seed})`);
  const hero = sim.home.roster.find((p) => p.id === id);
  return { trace, hookSteps, heroMin: Number(hero.stats?.min) || 0, heroPts: Number(hero.stats?.pts) || 0 };
}

const HEROES_B = [["CHI", 1996, "Jordan"], ["CHI", 1996, "Kukoc"]];
const GAMES_B = 82;
let checksumB = 0;
for (const [abbr, year, heroName] of HEROES_B) {
  const perGame = [];
  for (let g = 0; g < GAMES_B; g++) {
    const opp = OPPONENTS[g % OPPONENTS.length];
    const r = await driveObserved([abbr, year], heroName, `cm-s0-b-${heroName}-${g}`, opp);
    if (!r) continue;
    const epsD = episodesOf(r.trace, DEFAULT_TAKEOVER_WINDOW.clock, DEFAULT_TAKEOVER_WINDOW.margin);
    // The first hook call is today's one question. The hook fires after the
    // step whose post-state entered eligibility, so the call's step index
    // is the trace index of that step (stepIdx was already incremented when
    // the hook ran, hence -1).
    const firstStep = r.hookSteps.length ? r.hookSteps[0] - 1 : -1;
    const askedEp = firstStep >= 0
      ? epsD.findIndex((e) => firstStep >= e.start && firstStep <= e.end)
      : -1;
    if (r.hookSteps.length > 0 && askedEp < 0) throw new Error(`hook fired but no episode holds step ${firstStep} (${heroName})`);
    const gapBench = epsD.filter((e) => !e.heroOnCourt).length;
    const gapTheirBall = epsD.filter((e) => e.heroOnCourt && !e.ourBall).length;
    // Hero and ball both appear in the episode, but never on the same
    // possession (on court for their possessions, benched for ours).
    const gapSplit = epsD.filter((e) => e.heroOnCourt && e.ourBall && e.eligibleSteps === 0).length;
    const gapSpent = epsD.filter((e, i) => e.eligibleSteps > 0 && askedEp >= 0 && i > askedEp).length;
    const gapTotal = gapBench + gapTheirBall + gapSplit + gapSpent;
    const askedCount = askedEp >= 0 ? 1 : 0;
    if (askedCount + gapTotal !== epsD.length) throw new Error(`episode accounting does not reconcile (${heroName}): asked ${askedCount} + gap ${gapTotal} != episodes ${epsD.length}`);
    // Widened-only episodes: in the 180/8 window but with no default-window step. Recompute directly from the trace.
    const inW = (st) => st.q >= 4 && st.clock <= RIVALRY_TAKEOVER_WINDOW.clock && Math.abs(st.margin) <= RIVALRY_TAKEOVER_WINDOW.margin;
    const inD = (st) => st.q >= 4 && st.clock <= DEFAULT_TAKEOVER_WINDOW.clock && Math.abs(st.margin) <= DEFAULT_TAKEOVER_WINDOW.margin;
    let widenedOnlyCount = 0;
    let curW = null;
    for (const st of r.trace) {
      if (inW(st)) { if (!curW) curW = { hasDefault: false }; if (inD(st)) curW.hasDefault = true; }
      else if (curW) { if (!curW.hasDefault) widenedOnlyCount += 1; curW = null; }
    }
    if (curW && !curW.hasDefault) widenedOnlyCount += 1;
    const clutchSteps = r.trace.filter((st) => st.q >= 4 && st.clock <= 120 && Math.abs(st.margin) <= 5);
    perGame.push({
      eps: epsD.length, asked: askedEp >= 0 ? 1 : 0, gapBench, gapTheirBall, gapSplit, gapSpent,
      gapTotal, widenedOnly: widenedOnlyCount,
      heroOnCourtSteps: clutchSteps.filter((st) => st.onCourt).length, clutchSteps: clutchSteps.length,
      hookCalls: r.hookSteps.length, min: r.heroMin,
    });
  }
  const sum = (k) => perGame.reduce((t, r) => t + r[k], 0);
  const n = perGame.length;
  checksumB = (checksumB + sum("eps") * 31 + sum("gapTotal") * 17 + sum("asked") * 7 + sum("hookCalls") * 3) % MOD;
  console.log(`---- B ${heroName} (${abbr} ${year}, ${n} games, ${f1(avg(perGame.map((r) => r.min)))} min/game): clutch episodes ${sum("eps")} (${f2(sum("eps") / n)} per game); questions asked today ${sum("asked")} (${Math.round((100 * sum("asked")) / n)}% of games); hook calls (eligible possessions) ${sum("hookCalls")} (${f2(sum("hookCalls") / n)} per game)`);
  console.log(`  gap: never asked ${sum("gapTotal")} episodes (${f2(sum("gapTotal") / n)} per game) = hero benched ${sum("gapBench")} + their ball only ${sum("gapTheirBall")} + hero/ball never coincide ${sum("gapSplit")} + question already spent ${sum("gapSpent")}; of ${sum("eps")} episodes, ${Math.round((100 * sum("gapTotal")) / Math.max(1, sum("eps")))}% never produce a question`);
  console.log(`  hero on court for ${sum("heroOnCourtSteps")}/${sum("clutchSteps")} clutch possessions (${sum("clutchSteps") ? Math.round((100 * sum("heroOnCourtSteps")) / sum("clutchSteps")) : 0}%); widened-window-only episodes (rivalry games only) ${sum("widenedOnly")} (${f2(sum("widenedOnly") / n)} per game)`);
}
console.log(`checksum B ${checksumB} (same args => same checksum)`);

// ---- C: big_shot's share, paired games ------------------------------------
async function playBillups(seed, strip, opp) {
  const home = realTeam("DET", 2004);
  const away = realTeam(opp[0], opp[1]);
  const idx = home.players.findIndex((p) => p.name.includes("Billups"));
  if (idx < 0) return null;
  if (strip) home.players[idx] = { ...home.players[idx], skills: (home.players[idx].skills || []).filter((s) => s !== "big_shot") };
  const sim = new GameSim({ home, away, youSide: "home", injuries: false, speed: 3, rng: seededStream(hashSeed(seed)), onEvent() {}, onTick() {}, onEnd() {} });
  Object.assign(sim, { autoOffense: true, autoDefense: true, autoRotation: true });
  const id = home.players[idx].id;
  // Clutch-window hero threes: the skill's own gate is late (Q4+) and close (|margin| <= 8).
  let cTpm = 0, cTpa = 0, cPts = 0;
  const rawStep = sim.step.bind(sim);
  sim.step = () => {
    const you = sim.home;
    const me = you.onCourt?.find((p) => p.id === id) || you.roster.find((p) => p.id === id);
    const before = { tpm: Number(me.stats?.tpm) || 0, tpa: Number(me.stats?.tpa) || 0, pts: Number(me.stats?.pts) || 0 };
    const q = sim.quarter;
    const margin = Math.abs((sim.score?.home || 0) - (sim.score?.away || 0));
    const inGate = q >= 4 && margin <= 8;
    rawStep();
    if (inGate) { const after = me.stats || {}; cTpm += (Number(after.tpm) || 0) - before.tpm; cTpa += (Number(after.tpa) || 0) - before.tpa; cPts += (Number(after.pts) || 0) - before.pts; }
  };
  await driveGame(sim, id, { onTakeover: () => null });
  const me = sim.home.roster.find((p) => p.id === id);
  const sig = shotLogOf(me)?.sig?.big_shot || { u: 0, m: 0 };
  return { tpm: Number(me.stats?.tpm) || 0, tpa: Number(me.stats?.tpa) || 0, pts: Number(me.stats?.pts) || 0, cTpm, cTpa, cPts, sigU: sig.u || 0, sigM: sig.m || 0 };
}
const GAMES_C = 40;
const withArm = [], withoutArm = [];
for (let g = 0; g < GAMES_C; g++) {
  const opp = OPPONENTS[g % OPPONENTS.length];
  const seed = `cm-s0-c-${g}`;
  const w = await playBillups(seed, false, opp);
  const wo = await playBillups(seed, true, opp);
  if (w) withArm.push(w);
  if (wo) withoutArm.push(wo);
}
let checksumC = 0;
{
  const n = withArm.length;
  const dPts = withArm.map((r, i) => r.cPts - (withoutArm[i]?.cPts || 0));
  const dTpm = withArm.map((r, i) => r.cTpm - (withoutArm[i]?.cTpm || 0));
  const sigU = withArm.reduce((t, r) => t + r.sigU, 0);
  const sigM = withArm.reduce((t, r) => t + r.sigM, 0);
  const totCTpm = withArm.reduce((t, r) => t + r.cTpm, 0);
  const totCTpa = withArm.reduce((t, r) => t + r.cTpa, 0);
  checksumC = (checksumC + sigU * 101 + sigM * 17 + totCTpm * 7 + withArm.reduce((t, r) => t + r.pts, 0)) % MOD;
  console.log(`---- C big_shot (Billups DET 2004, ${n} paired games, same seed both arms): skill fired ${sigU} times (${f2(sigU / n)} per game), ${sigM} of those shots went in; hero clutch-window (Q4, |margin| <= 8) threes ${totCTpm}/${totCTpa} with the skill`);
  console.log(`  big_shot makes are ${totCTpm ? Math.round((100 * sigM) / totCTpm) : 0}% of the hero's clutch-window three makes (${sigM}/${totCTpm}); paired diff with-minus-without: clutch pts/game ${f2(avg(dPts))} (±${f2(se(dPts))}), clutch 3PM/game ${f2(avg(dTpm))} (±${f2(se(dTpm))})`);
  console.log(`  hero totals with skill: ${f2(avg(withArm.map((r) => r.pts)))} pts, ${f2(avg(withArm.map((r) => r.tpm)))} 3PM per game; without: ${f2(avg(withoutArm.map((r) => r.pts)))} pts, ${f2(avg(withoutArm.map((r) => r.tpm)))} 3PM per game`);
}
console.log(`checksum C ${checksumC} (same args => same checksum)`);

// ---- D: revival-cost sketch (static; no implementation) --------------------
const FILES_D = ["js/app.js", "js/engine/clutchController.js", "js/engine/sim.js", "js/engine/criticalMoments.js", "js/engine/matchEvents.js", "js/engine/clutchRole.js", "js/data/modeCatalog.js", "index.html"];
const countsD = {};
for (const f of FILES_D) {
  try {
    const text = readFileSync(new URL(`../../${f}`, import.meta.url), "utf8");
    countsD[f] = (text.match(/clutch/gi) || []).length;
  } catch { countsD[f] = -1; }
}
let checksumD = 0;
for (const f of FILES_D) checksumD = (checksumD + Math.max(0, countsD[f]) * 7) % MOD;
console.log(`---- D revival-cost sketch: dormant preset scenario = ${JSON.stringify(DEFAULT_CLUTCH_SCENARIO.homeTeam)} vs ${JSON.stringify(DEFAULT_CLUTCH_SCENARIO.awayTeam)} ${DEFAULT_CLUTCH_SCENARIO.season}, Q${DEFAULT_CLUTCH_SCENARIO.quarter} ${DEFAULT_CLUTCH_SCENARIO.clock}s, ${DEFAULT_CLUTCH_SCENARIO.score.home}-${DEFAULT_CLUTCH_SCENARIO.score.away} (the ONLY scenario; no entry in modeCatalog: ${countsD["js/data/modeCatalog.js"]} clutch refs)`);
console.log(`  "clutch" mentions per file: ${FILES_D.map((f) => `${f.split("/").pop()} ${countsD[f]}`).join(", ")}`);
console.log(`  seams a preset -> real-game conversion would touch (see design doc §5): 1 scenario builder, 2 state-machine adapter, 3 entry + 3 screens, 4 save/modeCatalog, 5 engine contract (already exists — no change), 6 Critical Moments overlap (already live — no change), 7 timeline/honors recording (new) = 7 seams across 6 files, of which 2 already exist as live code`);
console.log(`checksum D ${checksumD} (same args => same checksum)`);

const total = (checksumA + checksumB + checksumC + checksumD) % MOD;
console.log(`CHECKSUM ${total} (run twice: must match)`);
