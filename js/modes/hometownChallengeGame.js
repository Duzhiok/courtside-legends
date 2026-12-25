/**
 * Hometown Challenge game runner (ADR-009 H4, M4-B): play one challenge
 * game on the EXISTING GameSim — no second simulator, no rule changes.
 *
 * Moved here from js/data/hometown/hometownChallenge.js (A-P1-3, 2026-11-15):
 * the data layer must not import the engine. The lineup building stays in
 * js/data/hometown/hometownChallenge.js (buildChallengeTeam,
 * pickOpponentTeam); this module only drives the game. Pure result,
 * nothing is saved here.
 */
import { GameSim } from "../engine/sim.js";
import { seededStream } from "../core/seededRandom.js";

/** Play one challenge game on the existing GameSim with a seeded rng. Pure result, nothing is saved here. */
export const DEFAULT_MAX_STEPS = 4000;

export function playChallengeGame({ home, away, seed = 1, maxSteps = DEFAULT_MAX_STEPS } = {}) {
  // A NaN/negative/zero cap used to run 0 steps and report an unplayed 0-0
  // game as a loss; a too-small cap reported an unfinished score as final.
  // The cap never drops below the default that finishes a game; a larger
  // explicit cap is respected. No result is ever fabricated.
  const stepLimit = Math.max(
    Number.isFinite(maxSteps) && maxSteps > 0 ? Math.floor(maxSteps) : DEFAULT_MAX_STEPS,
    DEFAULT_MAX_STEPS,
  );
  let ended = null;
  const sim = new GameSim({
    home, away, youSide: "home", injuries: false, speed: 3,
    adaptiveCoaching: { home: true, away: true }, // auto-played challenge: both coaches may hunt matchups
    adaptiveDefense: { home: true, away: true }, // ...and plan cross-match defence
    adaptiveTactics: { home: true, away: true }, // ...and pick systems against each other
    adaptiveDiscipline: { home: true, away: true }, // AC5 pacing on all three channels
    adaptivePersonality: { home: true, away: true }, // AC6 personality-shaped preferences
    adaptiveCoverage: { home: true, away: true }, // AC7 PnR coverage choice
    adaptiveRotation: { home: true, away: true }, // AC8 targeted rotation
    rng: seededStream(seed),
    onEvent: () => {},
    onTick: () => {},
    onEnd: (snap) => { ended = snap; },
  });
  sim.autoRotation = true;
  sim.running = true;
  let steps = 0;
  while (sim.running && steps < stepLimit) {
    sim.step();
    steps += 1;
    if (sim.paused) sim.setPaused(false);
  }
  const snap = ended || sim.snapshot();
  const homeScore = snap.score?.home ?? 0;
  const awayScore = snap.score?.away ?? 0;
  return { homeScore, awayScore, won: homeScore > awayScore, steps };
}
