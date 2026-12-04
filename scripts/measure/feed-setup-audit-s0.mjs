// Feed / setup audit S0 (AS5 drive-and-kick inventory): do the existing
// options already cover a targeted pass and a drive-and-kick move, or is
// there a real gap? DESIGN + MEASUREMENT ONLY — no production change.
//
// Four parts, all on real code, nothing re-implemented:
//
//   (A) offer rates: every our-possession of real games, hero on court,
//       buildDecisionContext (agency.js) called as the game would call it
//       (autonomy 80 so `setup` is unlocked, the hero's real moves, the
//       team's real coach) — how often feed / setup / organize / spot /
//       screen / cut / space are on the table, and when setup and the
//       coach's call name the same play. (A-low) repeats the offer-rate
//       count at autonomy 10 (below the setup unlock): the extra moves
//       (organize / cut / space / setscreen / crash) are only offered
//       when there is no audible and no feed, so at autonomy 80 they are
//       structurally suppressed and their true rate needs the low pass.
//   (B) feed effect, paired: same game, alternating possessions, both arms
//       start from a possession where feedOffer exists. Treated plays the
//       feed (the same setFocusPlay + setOffenseFocus seam season.js
//       playFeedChoice uses); control plays the possession as the engine
//       would. Per possession: the fed teammate's shots/makes/points,
//       team points, turnover. (organize.mjs pattern.)
//   (C) setup vs coach, paired: same game, alternating possessions where
//       the audible (setup) and the coach instruction name DIFFERENT plays.
//       Treated runs the setup, control runs the coach's call. Per
//       possession: team points, whether the intended man shot/scored.
//   (D) engine drive-and-kick coverage, no player decision: plain
//       GameSim, auto offense, pass events recorded (kind "kick" is the
//       kickChance path at sim.js:1065-1080 — drive_kick / pnr / low
//       appetite; kind "repass" the second kick path at sim.js:1330).
//       Per our possession: a kick-out happened, the receiver shot /
//       scored / took a three, passer type (driver paint>=70 vs
//       playmaker pass>=70). NOTE: emit() is suppressed while _quiet,
//       so D runs with events on (live behaviour); the kick seam itself
//       does not branch on _quiet (rotation/defense/timeouts do).
//
// Usage: node scripts/measure/feed-setup-audit-s0.mjs [games=20]
// Deterministic: same args print the same totals (checksum at the end).
import { GameSim } from "../../js/engine/sim.js";
import { hashSeed, seededStream } from "../../js/core/seededRandom.js";
import { realTeam } from "../../tests/helpers/realGame.js";
import { buildDecisionContext, teamCoach } from "../../js/reborn/agency.js";
import { offenseMovesFor } from "../../js/reborn/activeSkills.js";

const GAMES = Number(process.argv[2]) || 20;
const TEAMS = [["SEA", 1996], ["LAL", 2001], ["SAS", 1999], ["HOU", 1995], ["DET", 2004], ["BOS", 1986]];
const MOD = 1000000007;
const avg = (xs) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : 0);
const f1 = (v) => (Math.round(v * 10) / 10).toFixed(1);
const f2 = (v) => (Math.round(v * 100) / 100).toFixed(2);
const se = (a) => { const m = avg(a); return Math.sqrt(a.reduce((t, v) => t + (v - m) ** 2, 0) / Math.max(1, a.length - 1) / Math.max(1, a.length)); };
const diffSe = (a, b) => Math.sqrt(se(a) ** 2 + se(b) ** 2);
const sumStats = (team, key) => team.roster.reduce((t, p) => t + (p.stats?.[key] || 0), 0);

/** The engine play season.js playChoicePossession runs for a call (plan / audible / feed). */
function playCall(sim, call) {
  const youKey = sim.youSide;
  const before = sim.score[youKey];
  const saved = { auto: sim.autoOffense, focusPlay: sim.focusPlay ? { ...sim.focusPlay } : null, offenseFocusId: sim.offenseFocusId };
  sim.autoOffense = false;
  sim.setFocusPlay(call.focusId);
  sim.setOffenseFocus(call.targetId);
  sim.step();
  sim.autoOffense = saved.auto;
  sim.focusPlay = saved.focusPlay;
  sim.offenseFocusId = saved.offenseFocusId;
  const you = youKey === "home" ? sim.home : sim.away;
  if (you.gameplan) you.gameplan.offenseFocusId = saved.offenseFocusId;
  return sim.score[youKey] - before;
}

// ---- A/B/C: one pass, quiet mode (organize.mjs pattern) ------------------
const A = { poss: 0, games: 0, feed: 0, setup: 0, organize: 0, spot: 0, screen: 0, cut: 0, space: 0, setscreen: 0, crash: 0, follow: 0, setupSamePlay: 0, setupDiffPlay: 0, feedValueGap: [], setupValueGap: [] };
const B = { treated: [], control: [] };
const C = { treated: [], control: [] };
let parityFeed = 0;
let paritySetup = 0;

for (const [abbr, year] of TEAMS) {
  const coach = teamCoach(abbr, year);
  for (let g = 0; g < GAMES; g++) {
    const sim = new GameSim({ home: realTeam(abbr, year), away: realTeam("CHI", 1996), youSide: "home", injuries: false, speed: 3, rng: seededStream(hashSeed(`fsa-${abbr}-${g}`)), onEvent() {}, onTick() {}, onEnd() {} });
    Object.assign(sim, { autoOffense: true, autoDefense: true, autoRotation: true, _quiet: true, running: true });
    const hero = [...sim.home.roster].sort((a, b) => (Number(b.ovr) || 0) - (Number(a.ovr) || 0))[0];
    const ownedOffense = offenseMovesFor(hero.skills || []);
    A.games += 1;
    let n = 0;
    for (let guard = 0; guard < 4000 && sim.running; guard++) {
      const onCourt = sim.home.onCourt?.some((p) => p.id === hero.id);
      if (sim.possession !== "home" || sim.clock < 8 || !onCourt) { sim.step(); continue; }
      const ctx = buildDecisionContext(sim, hero.id, { coach, iq: Number(hero.iq) || 50, decisionId: `fsa|${abbr}|${g}|${n}`, trust: 40, autonomy: 80, offenseMoves: ownedOffense, signatureMoves: [], signatureLeft: 0 });
      n += 1;
      A.poss += 1;
      const opts = new Set(ctx.options || []);
      if (opts.has("feed")) A.feed += 1;
      if (opts.has("setup")) A.setup += 1;
      if (opts.has("organize")) A.organize += 1;
      if (opts.has("spot")) A.spot += 1;
      if (opts.has("screen")) A.screen += 1;
      if (opts.has("cut")) A.cut += 1;
      if (opts.has("space")) A.space += 1;
      if (opts.has("setscreen")) A.setscreen += 1;
      if (opts.has("crash")) A.crash += 1;
      if (opts.has("follow")) A.follow += 1;
      if (ctx.audible && ctx.coachInstruction) {
        const same = ctx.audible.targetId === ctx.coachInstruction.targetId && ctx.audible.focusId === ctx.coachInstruction.focusId;
        if (same) A.setupSamePlay += 1;
        else {
          A.setupDiffPlay += 1;
          A.setupValueGap.push((ctx.values.setup ?? 0) - (ctx.values.follow ?? 0));
        }
      }
      if (ctx.feedOffer) A.feedValueGap.push((ctx.values.feed ?? 0) - Math.max(ctx.values.drive ?? 0, ctx.values.pullup ?? 0));

      if (ctx.feedOffer) {
        // ---- B: feed vs the engine's own possession ----------------------
        const mate = sim.home.roster.find((p) => p.id === ctx.feedOffer.teammateId);
        const treat = parityFeed++ % 2 === 0;
        const before = { pts: sim.score.home, tov: sumStats(sim.home, "tov"), fga: mate?.stats?.fga || 0, fgm: mate?.stats?.fgm || 0, mpts: mate?.stats?.pts || 0 };
        if (treat) playCall(sim, { focusId: "post_up", targetId: ctx.feedOffer.teammateId });
        else sim.step();
        B[treat ? "treated" : "control"].push({
          pts: sim.score.home - before.pts, tov: sumStats(sim.home, "tov") - before.tov > 0 ? 1 : 0,
          mateShot: (mate?.stats?.fga || 0) - before.fga, mateMade: (mate?.stats?.fgm || 0) - before.fgm, matePts: (mate?.stats?.pts || 0) - before.mpts,
        });
      } else if (ctx.audible && ctx.coachInstruction && (ctx.audible.targetId !== ctx.coachInstruction.targetId || ctx.audible.focusId !== ctx.coachInstruction.focusId)) {
        // ---- C: setup vs the coach's call --------------------------------
        const treat = paritySetup++ % 2 === 0;
        const call = treat ? ctx.audible : ctx.coachInstruction;
        const target = sim.home.roster.find((p) => p.id === call.targetId);
        const before = { pts: sim.score.home, tov: sumStats(sim.home, "tov"), fga: target?.stats?.fga || 0, fgm: target?.stats?.fgm || 0, tpts: target?.stats?.pts || 0 };
        playCall(sim, { focusId: call.focusId, targetId: call.targetId });
        C[treat ? "treated" : "control"].push({
          pts: sim.score.home - before.pts, tov: sumStats(sim.home, "tov") - before.tov > 0 ? 1 : 0,
          targetShot: (target?.stats?.fga || 0) - before.fga, targetMade: (target?.stats?.fgm || 0) - before.fgm, targetPts: (target?.stats?.pts || 0) - before.tpts,
        });
      } else {
        sim.step();
      }
    }
  }
}

const pct = (x) => (A.poss ? (100 * x) / A.poss : 0);
console.log(`---- A offer rates (${A.games} games, ${A.poss} our possessions, hero on court, clock>=8, autonomy 80):`);
for (const [k, label] of [["feed", "feed (teammate asks for the ball)"], ["setup", "setup (call your own play)"], ["organize", "organize (run the offence)"], ["spot", "spot (ask for the catch)"], ["screen", "screen (teammate screens for you)"], ["cut", "cut (to the rim)"], ["space", "space (relocate)"], ["setscreen", "setscreen (screen for a mate)"], ["crash", "crash (offensive glass)"], ["follow", "follow (a coach instruction exists)"]]) {
  console.log(`  ${label.padEnd(38)} ${A[k]} (${f1(pct(A[k]))}% of possessions)`);
}
console.log(`  setup vs coach: same play ${A.setupSamePlay} (${A.setupSamePlay + A.setupDiffPlay ? Math.round((100 * A.setupSamePlay) / (A.setupSamePlay + A.setupDiffPlay)) : 0}% of the ${A.setupSamePlay + A.setupDiffPlay} where both exist), different play ${A.setupDiffPlay}; setup EV minus coach EV on different plays ${A.setupValueGap.length ? f2(avg(A.setupValueGap)) : "n/a"} pts/poss (mean of ${A.setupValueGap.length})`);
console.log(`  feed EV minus hero's own best look ${A.feedValueGap.length ? f2(avg(A.feedValueGap)) : "n/a"} pts/poss (mean of ${A.feedValueGap.length} feed offers)`);

// ---- A-low: offer rates at autonomy 10 (no setup to suppress the moves) --
const AL = { poss: 0, games: 0, feed: 0, setup: 0, organize: 0, spot: 0, screen: 0, cut: 0, space: 0, setscreen: 0, crash: 0, follow: 0 };
for (const [abbr, year] of TEAMS) {
  const coach = teamCoach(abbr, year);
  for (let g = 0; g < GAMES; g++) {
    const sim = new GameSim({ home: realTeam(abbr, year), away: realTeam("CHI", 1996), youSide: "home", injuries: false, speed: 3, rng: seededStream(hashSeed(`fsa-low-${abbr}-${g}`)), onEvent() {}, onTick() {}, onEnd() {} });
    Object.assign(sim, { autoOffense: true, autoDefense: true, autoRotation: true, _quiet: true, running: true });
    const hero = [...sim.home.roster].sort((a, b) => (Number(b.ovr) || 0) - (Number(a.ovr) || 0))[0];
    const ownedOffense = offenseMovesFor(hero.skills || []);
    AL.games += 1;
    let n = 0;
    for (let guard = 0; guard < 4000 && sim.running; guard++) {
      const onCourt = sim.home.onCourt?.some((p) => p.id === hero.id);
      if (sim.possession !== "home" || sim.clock < 8 || !onCourt) { sim.step(); continue; }
      const ctx = buildDecisionContext(sim, hero.id, { coach, iq: Number(hero.iq) || 50, decisionId: `fsa-low|${abbr}|${g}|${n}`, trust: 40, autonomy: 10, offenseMoves: ownedOffense, signatureMoves: [], signatureLeft: 0 });
      n += 1;
      AL.poss += 1;
      const opts = new Set(ctx.options || []);
      for (const k of ["feed", "setup", "organize", "spot", "screen", "cut", "space", "setscreen", "crash", "follow"]) if (opts.has(k)) AL[k] += 1;
      sim.step();
    }
  }
}
const pctL = (x) => (AL.poss ? (100 * x) / AL.poss : 0);
console.log(`---- A-low offer rates at autonomy 10, setup locked (${AL.games} games, ${AL.poss} possessions):`);
for (const [k, label] of [["feed", "feed"], ["setup", "setup"], ["organize", "organize"], ["spot", "spot"], ["screen", "screen"], ["cut", "cut"], ["space", "space"], ["setscreen", "setscreen"], ["crash", "crash"], ["follow", "follow"]]) {
  console.log(`  ${label.padEnd(10)} ${AL[k]} (${f1(pctL(AL[k]))}%)`);
}

const mean = (l, k) => avg(l.map((r) => r[k]));
console.log(`---- B feed effect (${B.treated.length} treated / ${B.control.length} control possessions, feed offered in both arms):`);
for (const k of ["pts", "tov", "mateShot", "mateMade", "matePts"]) {
  const t = mean(B.treated, k), c = mean(B.control, k), e = diffSe(B.treated.map((r) => r[k]), B.control.map((r) => r[k]));
  console.log(`  ${k.padEnd(9)} treated ${t.toFixed(3)}  control ${c.toFixed(3)}  diff ${(t - c) >= 0 ? "+" : ""}${(t - c).toFixed(3)} (± ${e.toFixed(3)})${Math.abs(t - c) > 2 * e ? "  <- real" : ""}`);
}
console.log(`---- C setup vs coach (${C.treated.length} treated / ${C.control.length} control possessions, setup and coach name different plays):`);
for (const k of ["pts", "tov", "targetShot", "targetMade", "targetPts"]) {
  const t = mean(C.treated, k), c = mean(C.control, k), e = diffSe(C.treated.map((r) => r[k]), C.control.map((r) => r[k]));
  console.log(`  ${k.padEnd(11)} setup ${t.toFixed(3)}  coach ${c.toFixed(3)}  diff ${(t - c) >= 0 ? "+" : ""}${(t - c).toFixed(3)} (± ${e.toFixed(3)})${Math.abs(t - c) > 2 * e ? "  <- real" : ""}`);
}

// ---- D: engine drive-and-kick coverage, events on -------------------------
// Live mode steps are ticks, not possessions: a home possession is a
// maximal run of home-possession steps (an offensive rebound extends it).
// Snapshot the roster stats when a home possession starts, accumulate
// its kick events, finalize when the ball flips away.
const D = { poss: 0, games: 0, kick: 0, repass: 0, kickShot: 0, kickScore: 0, kickThree: 0, kickToShooter: 0, driverKick: 0, driverKickShot: 0, playmakerKick: 0, kickPts: [] };
function finalizePossession(cur) {
  if (!cur) return;
  D.poss += 1;
  const pts = cur.sim.score.home - cur.ptsBefore;
  if (cur.repasses.length) D.repass += 1;
  if (!cur.kicks.length) return;
  D.kick += 1;
  D.kickPts.push(pts);
  const k = cur.kicks[0];
  const passer = cur.sim.home.roster.find((p) => p.id === k.passerId);
  const receiver = cur.sim.home.roster.find((p) => p.id === k.receiverId);
  const rb = cur.statsBefore.get(k.receiverId) || { fga: 0, pts: 0, tpa: 0 };
  const shot = (receiver?.stats?.fga || 0) - rb.fga > 0;
  const scored = (receiver?.stats?.pts || 0) - rb.pts > 0;
  const three = (receiver?.stats?.tpa || 0) - rb.tpa > 0;
  if (shot) D.kickShot += 1;
  if (scored) D.kickScore += 1;
  if (three) D.kickThree += 1;
  if ((Number(receiver?.three) || 0) >= 70) D.kickToShooter += 1;
  if ((Number(passer?.paint) || 0) >= 70) { D.driverKick += 1; if (shot) D.driverKickShot += 1; }
  if ((Number(passer?.pass) || 0) >= 70) D.playmakerKick += 1;
}
for (const [abbr, year] of TEAMS) {
  for (let g = 0; g < GAMES; g++) {
    let pending = [];
    const sim = new GameSim({ home: realTeam(abbr, year), away: realTeam("CHI", 1996), youSide: "home", injuries: false, speed: 3, rng: seededStream(hashSeed(`fsa-d-${abbr}-${g}`)), onEvent: (p) => { const k = p?.meta?.pass; if (k) pending.push(k); }, onTick() {}, onEnd() {} });
    Object.assign(sim, { autoOffense: true, autoDefense: true, autoRotation: true, running: true });
    D.games += 1;
    let cur = null;
    for (let guard = 0; guard < 20000 && sim.running; guard++) {
      const isHome = sim.possession === "home";
      if (isHome && !cur) {
        cur = { sim, statsBefore: new Map(sim.home.roster.map((p) => [p.id, { fga: p.stats?.fga || 0, pts: p.stats?.pts || 0, tpa: p.stats?.tpa || 0 }])), ptsBefore: sim.score.home, kicks: [], repasses: [] };
        pending = [];
      }
      sim.step();
      if (cur) {
        for (const k of pending) (k.kind === "kick" ? cur.kicks : k.kind === "repass" ? cur.repasses : []).push(k);
        pending = [];
      }
      if (cur && sim.possession !== "home") { finalizePossession(cur); cur = null; }
    }
    if (cur) finalizePossession(cur);
  }
}
console.log(`---- D engine kick-out coverage, no player decision (${D.games} games, ${D.poss} our possessions, events on):`);
console.log(`  possessions ending in a kick-out ${D.kick} (${f1((100 * D.kick) / D.poss)}%); a second swing (repass) ${D.repass} (${f1((100 * D.repass) / D.poss)}%)`);
console.log(`  of kick-out possessions: receiver shoots ${D.kickShot} (${D.kick ? Math.round((100 * D.kickShot) / D.kick) : 0}%), scores ${D.kickScore} (${D.kick ? Math.round((100 * D.kickScore) / D.kick) : 0}%), takes a three ${D.kickThree} (${D.kick ? Math.round((100 * D.kickThree) / D.kick) : 0}%), to a shooter (three>=70) ${D.kickToShooter} (${D.kick ? Math.round((100 * D.kickToShooter) / D.kick) : 0}%)`);
console.log(`  passer is a driver (paint>=70) on ${D.driverKick} kick-outs (${D.kick ? Math.round((100 * D.driverKick) / D.kick) : 0}%, receiver shoots on ${D.driverKickShot} of those); passer is a playmaker (pass>=70) on ${D.playmakerKick} (${D.kick ? Math.round((100 * D.playmakerKick) / D.kick) : 0}%)`);
console.log(`  team points on kick-out possessions ${f2(avg(D.kickPts))} per possession`);

const checksum = (A.feed * 101 + A.setup * 37 + A.organize * 17 + A.setupSamePlay * 7 + AL.organize * 101 + AL.cut * 37 + AL.space * 17 + AL.setscreen * 7 + B.treated.reduce((t, r) => t + r.mateShot, 0) * 13 + B.control.reduce((t, r) => t + r.mateShot, 0) * 5 + C.treated.reduce((t, r) => t + r.pts, 0) * 3 + D.kick * 101 + D.kickShot * 7 + D.driverKick * 3 + D.poss) % MOD;
console.log(`CHECKSUM ${checksum} (run twice: must match)`);
