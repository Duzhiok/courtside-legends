// B160 C4a: a way back for a hero the coach has stopped playing. After three games in a row with too little court time to be judged, the
// player can take a weekly tryout: ONE real GameSim (the team against itself, the hero starting), judged on goals that fit what he is
// (a defender is not asked to score). Pass it and trust rises by a fixed, limited amount; fail it and nothing is taken. Never a trust
// floor, never a promised spot or start.
//
// A tryout is isolated by construction: it builds its own sim and returns a COPY of the run with only the trust and a record of the
// tryout changed. It writes no season log, no standings, no honours, no skill evidence, no fragments, no relationships.
import { GameSim } from "../engine/sim.js";
import { gameScore } from "../engine/matchExplain.js";
import { seededStream, hashSeed } from "../core/seededRandom.js";
import { awakenedSkillIds } from "../career/player/signatureAwakening.js";
import { applyIdentityToRoster, buildPlayerCard, maybeReveal } from "./identity.js";
import { bestFive, rosterCards } from "./rosters.js";
import { seatStarter } from "./minutes.js";
import { clampTrust } from "./trust.js";
import { TRYOUT_BOOST_GAMES, TRYOUT_MINUTES, evaluateTryout, tryoutBlocker, tryoutTrust, tryoutType } from "./tryoutRules.js";
import { driveGame } from "./season.js";

const lineOf = (p) => {
  const s = p?.stats || {};
  return {
    min: Math.round((s.min || 0) * 10) / 10, pts: s.pts || 0, reb: (s.oreb || 0) + (s.dreb || 0), ast: s.ast || 0, stl: s.stl || 0, blk: s.blk || 0,
    tov: s.tov || 0, pf: s.pf || 0, fgm: s.fgm || 0, fga: s.fga || 0, gs: Math.round(gameScore(s) * 10) / 10,
  };
};

/**
 * Play this week's tryout. @returns { reborn, report }: `reborn` is a copy with only his trust (when he passed) and `player.tryout` changed.
 * Throws when it is not allowed (check tryoutBlocker first).
 */
export async function playTryout(reborn, season, players, week) {
  const year = season.year;
  const blocker = tryoutBlocker(reborn, { year, week });
  if (blocker) throw new Error(`tryout unavailable: ${blocker}`);
  const playerCard = buildPlayerCard(reborn.identity, players, { growth: reborn.player.growth, season: year, extraSkills: awakenedSkillIds(reborn.player.awakening) });
  playerCard.roleExpectation = "role";
  playerCard.targetMinutes = TRYOUT_MINUTES;
  const teamId = reborn.player.teamId;
  const squadA = applyIdentityToRoster(rosterCards(players, teamId, year), reborn.identity, { players, growth: reborn.player.growth, clone: playerCard });
  // The other squad is the same men without him, as a team of its own (every id suffixed so no man is on both sides).
  const squadB = squadA.filter((c) => c.id !== playerCard.id).map((c) => ({ ...structuredClone(c), id: `${c.id}#B` }));
  const hero = squadA.find((c) => c.id === playerCard.id) || playerCard;
  const sim = new GameSim({
    home: { name: `${teamId} A`, players: squadA, starterIds: seatStarter(bestFive(squadA), squadA, hero) },
    away: { name: `${teamId} B`, players: squadB, starterIds: bestFive(squadB) },
    youSide: "home", injuries: false, speed: 3, rng: seededStream(hashSeed(`${reborn.seed}|${year}|tryout|${week}`)),
    onEvent: () => {}, onTick: () => {}, onEnd: () => {},
  });
  sim.autoOffense = true;
  sim.autoDefense = true;
  sim.autoRotation = true;
  await driveGame(sim, playerCard.id, {});
  const line = lineOf(sim.home.roster.find((p) => p.id === playerCard.id));
  const verdict = evaluateTryout(tryoutType(playerCard), line);
  const next = structuredClone(reborn);
  const trustBefore = reborn.player.coachTrust;
  const trustAfter = verdict.passed ? clampTrust(trustBefore + tryoutTrust(reborn)) : trustBefore;
  next.player.coachTrust = trustAfter;
  next.identity = maybeReveal(next.identity, trustAfter);
  next.player.tryout = { year, week, passed: verdict.passed, type: verdict.type, line, trustGained: trustAfter - trustBefore, boostLeft: verdict.passed ? TRYOUT_BOOST_GAMES : 0 };
  const won = sim.score.home > sim.score.away;
  return { reborn: next, report: { tryout: true, year, week, ...verdict, line, trustBefore, trustAfter, score: { a: sim.score.home, b: sim.score.away }, won } };
}
