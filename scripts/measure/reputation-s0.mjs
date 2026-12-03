// Reputation (#12) S0: what a rookie season actually gives a player reputation
// to be built from — all on real code, nothing re-implemented.
//
//   (A) Season level: the hero's team record -> the REAL coach formula
//       (seasonReputationDelta, reputation.js) applied as if it were his:
//       what delta a rookie season earns, and what 0-100 value + standing
//       band (reputationStanding, careerOpportunities.js) that leaves him in
//       after one season from a 0 start. Plus the real playoff run
//       (enterPlayoffs + playPlayoffGame) -> honours (champion / finalist /
//       none) and the champion delta with it.
//   (B) Game level: the "story" signals a media/fan loop would feed on,
//       per season, from real seasonLog + real per-game reports:
//       standout games (fragments reasons), rivalry-win games, takeover
//       games (log.takeovers), GS mean/max and GS>=15/20 counts, 10-pt
//       games, double-doubles. Thresholds are counted, never retuned here.
//   (C) The empty shelf: seasons with zero honours, zero 20-pt games, zero
//       rivalry wins — how often a rookie season gives reputation nothing
//       to say.
//
// Heroes: N fresh random-destiny Reborn states (the true hero path —
// createRebornState), one full 82-game season each at trust 25 (fringe)
// and trust 80 (starter), then the real playoffs. Same harness as the
// #13 milestones S0 (seeds ms-s1..s3 reused as rep-s1..s3 for a fresh
// checksum domain).
//
// Usage: node scripts/measure/reputation-s0.mjs [seeds...]
// Deterministic: same args print the same totals (checksum at the end).
import { readFileSync } from "node:fs";
import { buildSeason, playGame, REBORN_GAMES_PER_WEEK } from "../../js/reborn/season.js";
import { createRebornState } from "../../js/reborn/identity.js";
import { chooseFocus } from "../../js/reborn/training.js";
import { enterPlayoffs, playPlayoffGame } from "../../js/reborn/playoffFlow.js";
import { seasonReputationDelta } from "../../js/career/reputation.js";
import { reputationStanding } from "../../js/career/network/careerOpportunities.js";

const ROWS = JSON.parse(readFileSync(new URL("../../js/data/roster.json", import.meta.url), "utf8")).players;
const seeds = process.argv.slice(2).length ? process.argv.slice(2) : ["rep-s1", "rep-s2", "rep-s3"];
const TRUSTS = [25, 80];

const avg = (xs) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : 0);
const f1 = (v) => (Math.round(v * 10) / 10).toFixed(1);
const isDD = (e) => [e.pts, e.reb, e.ast].filter((v) => (v || 0) >= 10).length >= 2;

/** One full season + playoffs, returning everything the design's S1 derive would read. */
async function runSeason(seed, trust) {
  let reborn = createRebornState(seed, ROWS);
  reborn.player.coachTrust = trust;
  const season = buildSeason(reborn, ROWS);
  const story = { standout: 0, rivalryWin: 0, takeover: 0, fragEarned: 0 };
  for (let g = 0; g < season.games.length; g++) {
    const week = Math.floor(season.index / REBORN_GAMES_PER_WEEK) + 1;
    if (reborn.player.training?.week !== week) reborn = chooseFocus(reborn, "shooting", week);
    const out = await playGame(reborn, season, ROWS, {});
    if (!out) break;
    reborn = out.reborn;
    const reasons = out.report?.fragments?.reasons || [];
    if (reasons.includes("standout")) story.standout += 1;
    if (reasons.includes("rivalry-win")) story.rivalryWin += 1;
    if (out.report?.takeover) story.takeover += 1;
    story.fragEarned += out.report?.fragments?.earned || 0;
  }
  const log = (reborn.player.seasonLog || []).filter((e) => !e.po);
  const wins = log.filter((e) => e.won).length;
  const losses = log.length - wins;
  const gs = log.map((e) => e.gs).filter(Number.isFinite);
  const playoffLogBefore = (reborn.player.seasonLog || []).length;

  // Real playoffs: enter, then play every user game until the run ends.
  reborn = await enterPlayoffs(reborn, ROWS);
  const poEntered = reborn.playoffs?.status ?? "unavailable";
  let poGames = 0;
  let poStory = { standout: 0, rivalryWin: 0, takeover: 0 };
  for (;;) {
    const out = await playPlayoffGame(reborn, ROWS, {});
    if (!out) break;
    reborn = out.reborn;
    poGames += 1;
    const reasons = out.report?.fragments?.reasons || [];
    if (reasons.includes("standout")) poStory.standout += 1;
    if (reasons.includes("rivalry-win")) poStory.rivalryWin += 1;
    if (out.report?.takeover) poStory.takeover += 1;
  }
  // The status at entry is "active" for a made field; the FINAL status
  // (champion / eliminated / missed) is only known after the run ends.
  const poStatus = reborn.playoffs?.status ?? poEntered;
  const honors = (reborn.honors || []).map((h) => h.type);
  const champion = poStatus === "champion";
  const delta = seasonReputationDelta({ record: { w: wins, l: losses }, champion, goalAchieved: null });
  const repAfter = Math.max(0, Math.min(100, 0 + delta));
  const played = log.filter((e) => (e.min || 0) > 0);
  return {
    seed, trust, wins, losses, poStatus, poGames, honors,
    delta, repAfter, standing: reputationStanding(repAfter).id,
    roleEnd: reborn.player.rotationRole, trustEnd: reborn.player.coachTrust,
    story, poStory,
    pts: log.reduce((s, e) => s + (e.pts || 0), 0),
    played: played.length,
    maxPts: Math.max(0, ...log.map((e) => e.pts || 0)),
    gsMean: avg(gs), gsMax: Math.max(0, ...gs),
    gs15: gs.filter((v) => v >= 15).length, gs20: gs.filter((v) => v >= 20).length,
    pts10: log.filter((e) => (e.pts || 0) >= 10).length,
    pts20: log.filter((e) => (e.pts || 0) >= 20).length,
    dd: log.filter(isDD).length,
    takeoversLog: log.reduce((s, e) => s + (e.takeovers || 0), 0),
    logLen: (reborn.player.seasonLog || []).length, playoffLogBefore,
  };
}

let checksum = 0;
for (const trust of TRUSTS) {
  const perSeed = [];
  for (const seed of seeds) {
    const a = await runSeason(seed, trust);
    checksum = (checksum + a.pts * 31 + a.wins * 7 + a.story.standout * 13 + a.poGames * 17 + a.delta * 3) % 1000000007;
    perSeed.push(a);
    console.log(`${seed} trust=${trust}: team ${a.wins}-${a.losses} po=${a.poStatus} (${a.poGames}g) honors=[${a.honors.join(",") || "-"}] coachDelta=${a.delta >= 0 ? "+" : ""}${a.delta} rep0->${a.repAfter} (${a.standing}) role=${a.roleEnd} trustEnd=${a.trustEnd} | story: standout x${a.story.standout} (+po x${a.poStory.standout}) rivalryWin x${a.story.rivalryWin} takeover x${a.story.takeover} (log x${a.takeoversLog}) frags=${a.story.fragEarned} | GS mean ${f1(a.gsMean)} max ${f1(a.gsMax)} >=15 x${a.gs15} >=20 x${a.gs20} | 10pt x${a.pts10} 20pt x${a.pts20} DD x${a.dd} maxPts ${a.maxPts}`);
  }
  console.log(`---- trust=${trust} (${perSeed.length} seasons): mean team wins ${f1(avg(perSeed.map((a) => a.wins)))} (range ${Math.min(...perSeed.map((a) => a.wins))}-${Math.max(...perSeed.map((a) => a.wins))}); coachDelta mean ${f1(avg(perSeed.map((a) => a.delta)))} (range ${Math.min(...perSeed.map((a) => a.delta))}..${Math.max(...perSeed.map((a) => a.delta))}); rep after 1 season from 0: ${perSeed.map((a) => a.repAfter).join(", ")} (all "${perSeed[0].standing}")`);
  console.log(`  honours: champion ${perSeed.filter((a) => a.honors.includes("champion")).length}/${perSeed.length}, finalist ${perSeed.filter((a) => a.honors.includes("finalist")).length}/${perSeed.length}, none ${perSeed.filter((a) => a.honors.length === 0).length}/${perSeed.length}; playoff field made ${perSeed.filter((a) => a.poStatus !== "missed" && a.poStatus !== "unavailable").length}/${perSeed.length}`);
  console.log(`  story signals per season (mean): standout ${f1(avg(perSeed.map((a) => a.story.standout)))} (range ${Math.min(...perSeed.map((a) => a.story.standout))}-${Math.max(...perSeed.map((a) => a.story.standout))}), rivalryWin ${f1(avg(perSeed.map((a) => a.story.rivalryWin)))} (range ${Math.min(...perSeed.map((a) => a.story.rivalryWin))}-${Math.max(...perSeed.map((a) => a.story.rivalryWin))}), takeover ${f1(avg(perSeed.map((a) => a.story.takeover)))} (log ${f1(avg(perSeed.map((a) => a.takeoversLog)))}), 10pt ${f1(avg(perSeed.map((a) => a.pts10)))}, 20pt ${f1(avg(perSeed.map((a) => a.pts20)))}, DD ${f1(avg(perSeed.map((a) => a.dd)))}, GS>=15 ${f1(avg(perSeed.map((a) => a.gs15)))}, GS>=20 ${f1(avg(perSeed.map((a) => a.gs20)))}`);
  console.log(`  empty shelf: seasons with zero honours AND zero 20pt AND zero rivalry wins: ${perSeed.filter((a) => a.honors.length === 0 && a.pts20 === 0 && a.story.rivalryWin === 0).length}/${perSeed.length}; seasons with zero standouts: ${perSeed.filter((a) => a.story.standout === 0).length}/${perSeed.length}`);
}
console.log(`checksum ${checksum} (same args => same checksum)`);
