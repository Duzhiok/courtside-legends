// Rivalry S0: how often rivalries form and pay off, what the widened
// takeover window actually buys, and whether a "win the duel" objective
// would be a fair fight (rivalry-deepening-design.md §6).
// Four parts, all on real code, nothing re-implemented:
//
//   (A) formation & frequency: 6 real full seasons (3 seeds x trust 25/80,
//       the #9/#8/#13 harness) — rivals formed by origin/reason, rivalry
//       games per season, meetings per rival, missed (DNP) meetings.
//   (B) the widened takeover window, priced: a recording onTakeover hook
//       that declines every ask (returns null) but logs each eligibility
//       moment (quarter/clock/margin) it is called at. playChoice no-ops
//       on a null decision, so the sim path is identical to the no-hook
//       harness. Every moment is classified default-eligible
//       (clock <= 120, margin <= 5) vs rivalry-only (clock in (120, 180]
//       or margin in (5, 8]) — the widened window can only add moments,
//       never remove them, so the split is exact.
//   (C) duel fairness: over every recorded rivalry meeting, hero pts/gs
//       vs rival pts/gs — how often the hero "wins the duel", by role,
//       and how often the duel is won while the team loses (a duel reward
//       that fires independent of the team result).
//   (D) the existing exclusive content, as the player actually sees it:
//       enforcer-egg firings, jersey-exchange offers, and rivalry-win
//       fragments per season.
//
// Usage: node scripts/measure/rivalry-s0.mjs [seeds...]
// Deterministic: same args print the same totals (checksums at the end).
import { readFileSync } from "node:fs";
import { buildSeason, playGame, REBORN_GAMES_PER_WEEK } from "../../js/reborn/season.js";
import { createRebornState, buildPlayerCard } from "../../js/reborn/identity.js";
import { chooseFocus } from "../../js/reborn/training.js";
import { overall } from "../../js/data/players.js";
import { DEFAULT_TAKEOVER_WINDOW, RIVALRY_TAKEOVER_WINDOW, rivalryLedger } from "../../js/reborn/rivalry.js";

const ROWS = JSON.parse(readFileSync(new URL("../../js/data/roster.json", import.meta.url), "utf8")).players;
const seeds = process.argv.slice(2).length ? process.argv.slice(2) : ["rv-s1", "rv-s2", "rv-s3"];
const TRUSTS = [25, 80];
const avg = (xs) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : 0);
const f1 = (v) => (Math.round(v * 10) / 10).toFixed(1);

// A recording hook: log the moment, decline the ask. The sim never sees it.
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
let checksumB = 0;
let checksumC = 0;
let checksumD = 0;

const seasonRows = [];
const allMeetings = [];
const rivalryGameMoments = [];
const normalGameMoments = [];

for (const startTrust of TRUSTS) {
  for (const seed of seeds) {
    let reborn = createRebornState(seed, ROWS);
    reborn.player.coachTrust = startTrust;
    const season = buildSeason(reborn, ROWS);
    const heroCard = buildPlayerCard(reborn.identity, ROWS, { season: reborn.player.seasonYear });
    const s = {
      seed, startTrust, hero: heroCard.name, team: reborn.player.teamId,
      games: 0, formed: [], met: 0, missed: 0, eggs: 0, jerseys: 0,
      rivalryWinFrags: 0, rivalryGames: 0, moments: 0, rivalryOnlyMoments: 0,
      rivalryGamesWithMoment: 0, rivalryGamesFirstOnly: 0, rivalryGamesNoMoment: 0,
    };
    for (let g = 0; g < season.games.length; g++) {
      const week = Math.floor(season.index / REBORN_GAMES_PER_WEEK) + 1;
      if (reborn.player.training?.week !== week) reborn = chooseFocus(reborn, "shooting", week);
      const moments = [];
      const out = await playGame(reborn, season, ROWS, { onTakeover: recordingHook(moments) });
      if (!out) break;
      reborn = out.reborn;
      const r = out.report;
      s.games += 1;
      const rivalGame = (r.rivalry?.met?.length || 0) > 0 || (r.rivalry?.missed?.length || 0) > 0;
      s.formed.push(...(r.rivalry?.formed || []));
      s.met += r.rivalry?.met?.length || 0;
      s.missed += r.rivalry?.missed?.length || 0;
      if (rivalGame) s.rivalryGames += 1;
      if (r.enforcerEgg?.fired) s.eggs += 1;
      s.jerseys += r.jersey?.offers?.length || 0;
      if ((r.fragments?.reasons || []).includes("rivalry-win")) s.rivalryWinFrags += 1;
      for (const m of r.rivalry?.met || []) {
        allMeetings.push({ ...m, role: r.roleBefore, seed, startTrust });
      }
      // Part B: the window, as this game actually saw it.
      const bucket = rivalGame ? rivalryGameMoments : normalGameMoments;
      bucket.push({ moments, firstOnly: moments.length > 0 && isRivalryOnly(moments[0]) });
      if (rivalGame) {
        s.moments += moments.length;
        s.rivalryOnlyMoments += moments.filter(isRivalryOnly).length;
        if (moments.length > 0) s.rivalryGamesWithMoment += 1;
        else s.rivalryGamesNoMoment += 1;
        if (moments.length > 0 && isRivalryOnly(moments[0])) s.rivalryGamesFirstOnly += 1;
      }
      // Sanity: a declining hook must never produce a takeover, and a
      // rivalry-only moment must only ever appear in a rivalry game.
      if (r.takeover) throw new Error(`takeover fired under a declining hook (${seed} game ${r.game})`);
      for (const m of moments) {
        if (isRivalryOnly(m) && !rivalGame) throw new Error(`rivalry-only moment in a non-rivalry game (${seed} game ${r.game})`);
      }
    }
    const rivalsEnd = rivalryLedger(reborn).rivals.length;
    checksumA = (checksumA + s.formed.length * 101 + s.met * 17 + s.missed * 7 + rivalsEnd * 13) % 1000000007;
    checksumB = (checksumB + s.moments * 31 + s.rivalryOnlyMoments * 17 + s.rivalryGamesWithMoment * 7) % 1000000007;
    checksumD = (checksumD + s.eggs * 101 + s.jerseys * 17 + s.rivalryWinFrags * 7) % 1000000007;
    seasonRows.push({ ...s, rivalsEnd });
    console.log(`${seed} start=${startTrust} ${heroCard.name} (${s.team}, ${heroCard.pos} OVR ${overall(heroCard)}): ${s.games} games, formed ${s.formed.length}${s.formed.length ? ` [${s.formed.map((f) => `${f.nameEn || f.name}:${f.origin}/${f.reason}`).join(", ")}]` : ""}, rivals at end ${rivalsEnd}, rivalry games ${s.rivalryGames} (met ${s.met}, missed ${s.missed}), moments ${s.moments} (rivalry-only ${s.rivalryOnlyMoments}), eggs ${s.eggs}, jersey offers ${s.jerseys}, rivalry-win frags ${s.rivalryWinFrags}`);
  }
}

// ---- A: formation & frequency --------------------------------------------
const formedAll = seasonRows.flatMap((s) => s.formed);
const byOrigin = {};
for (const f of formedAll) byOrigin[`${f.origin}/${f.reason}`] = (byOrigin[`${f.origin}/${f.reason}`] || 0) + 1;
console.log(`---- A: formed ${formedAll.length} rivals in ${seasonRows.length} seasons (${f1(avg(seasonRows.map((s) => s.formed.length)))} per season; heroes ending with >=1 rival: ${seasonRows.filter((s) => s.rivalsEnd > 0).length}/${seasonRows.length}); by origin ${JSON.stringify(byOrigin)}`);
console.log(`  rivalry games ${seasonRows.reduce((t, s) => t + s.rivalryGames, 0)} in ${seasonRows.reduce((t, s) => t + s.games, 0)} games (${f1(avg(seasonRows.map((s) => s.rivalryGames)))} per season); meetings ${seasonRows.reduce((t, s) => t + s.met, 0)}, missed ${seasonRows.reduce((t, s) => t + s.missed, 0)} (hero DNP or rival DNP)`);
console.log(`checksum A ${checksumA} (same args => same checksum)`);

// ---- B: the widened window, priced ---------------------------------------
const rgWith = rivalryGameMoments.filter((g) => g.moments.length > 0);
const rgMoments = rivalryGameMoments.flatMap((g) => g.moments);
const rgOnly = rgMoments.filter(isRivalryOnly);
const ngMoments = normalGameMoments.flatMap((g) => g.moments);
checksumB = (checksumB + rgMoments.length * 31 + rgOnly.length * 17 + rgWith.length * 7) % 1000000007;
console.log(`---- B: ${rivalryGameMoments.length} rivalry games, ${rgMoments.length} eligibility moments (${f1(avg(rivalryGameMoments.map((g) => g.moments.length)))} per game); rivalry-only moments ${rgOnly.length} (${rgMoments.length ? Math.round((rgOnly.length / rgMoments.length) * 100) : 0}% of them)`);
console.log(`  games with >=1 moment: ${rgWith.length}/${rivalryGameMoments.length}; first moment rivalry-only (never asked at all under the default window): ${rivalryGameMoments.filter((g) => g.firstOnly).length}; games with no moment at all: ${rivalryGameMoments.filter((g) => g.moments.length === 0).length}`);
console.log(`  baseline (non-rivalry games): ${normalGameMoments.length} games, ${ngMoments.length} moments (${f1(avg(normalGameMoments.map((g) => g.moments.length)))} per game) — the window buys ${f1(avg(rivalryGameMoments.map((g) => g.moments.length)) - avg(normalGameMoments.map((g) => g.moments.length)))} extra asks per rivalry game`);
console.log(`checksum B ${checksumB} (same args => same checksum)`);

// ---- C: duel fairness -----------------------------------------------------
const duelPts = allMeetings.filter((m) => m.you.pts > m.rival.pts).length;
const duelGs = allMeetings.filter((m) => m.you.gs > m.rival.gs).length;
const duelWonTeamLost = allMeetings.filter((m) => m.you.pts > m.rival.pts && !m.won).length;
checksumC = (checksumC + duelPts * 101 + duelGs * 17 + duelWonTeamLost * 7 + allMeetings.length * 3) % 1000000007;
console.log(`---- C: ${allMeetings.length} rivalry meetings; hero outscores rival (pts) ${duelPts} (${allMeetings.length ? Math.round((duelPts / allMeetings.length) * 100) : 0}%), outproduces (gameScore) ${duelGs} (${allMeetings.length ? Math.round((duelGs / allMeetings.length) * 100) : 0}%)`);
console.log(`  duel won but team lost: ${duelWonTeamLost} (${allMeetings.length ? Math.round((duelWonTeamLost / allMeetings.length) * 100) : 0}% of meetings); mean pts diff ${allMeetings.length ? f1(avg(allMeetings.map((m) => m.you.pts - m.rival.pts))) : "—"} (hero minus rival), mean gs diff ${allMeetings.length ? f1(avg(allMeetings.map((m) => m.you.gs - m.rival.gs))) : "—"}`);
for (const role of [...new Set(allMeetings.map((m) => m.role))].sort()) {
  const ms = allMeetings.filter((m) => m.role === role);
  console.log(`  role ${role}: ${ms.length} meetings, pts-duel ${ms.filter((m) => m.you.pts > m.rival.pts).length} (${Math.round((ms.filter((m) => m.you.pts > m.rival.pts).length / ms.length) * 100)}%), gs-duel ${ms.filter((m) => m.you.gs > m.rival.gs).length} (${Math.round((ms.filter((m) => m.you.gs > m.rival.gs).length / ms.length) * 100)}%), mean pts diff ${f1(avg(ms.map((m) => m.you.pts - m.rival.pts)))}`);
}
console.log(`checksum C ${checksumC} (same args => same checksum)`);

// ---- D: the existing exclusive content, as seen ---------------------------
console.log(`---- D: enforcer-egg firings ${seasonRows.reduce((t, s) => t + s.eggs, 0)} (${f1(avg(seasonRows.map((s) => s.eggs)))} per season); jersey offers ${seasonRows.reduce((t, s) => t + s.jerseys, 0)} (${f1(avg(seasonRows.map((s) => s.jerseys)))} per season); rivalry-win fragments ${seasonRows.reduce((t, s) => t + s.rivalryWinFrags, 0)} (${f1(avg(seasonRows.map((s) => s.rivalryWinFrags)))} per season)`);
console.log(`checksum D ${checksumD} (same args => same checksum)`);
