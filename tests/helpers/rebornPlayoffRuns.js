/**
 * Real GameSim playoff runs for the tests that need ONE game of a given kind (a title with him on court, a Finals loss), without hard-coding "the seed that happens to".
 *
 * A test of a business rule (a title unlocks the keepsake, a Finals loss is a finalist honour) needs a real game with the right PREMISE, not a particular seed. A fixed seed
 * only ever worked until the next GameSim recalibration, then someone searched hundreds of seeds by hand (B208 re-picked three of them). So a run is found by what it IS:
 *
 *   findPlayoffRun("title", { hint: "tx-17", accept })   try `hint` first (cheap: one run), and if the engine has moved on, scan tx-1, tx-2, ... for the first run `accept` takes.
 *
 * The hint is only a speed-up. Found once per name per test file (a season plus playoffs is ~3 s), shared by the tests that read it: they must not mutate it (clone first).
 * A rare premise (a title won without a minute played: ~1 in 700 runs) cannot be scanned for; ask with `{ scan: false }` and get `null` when the hint has drifted, so the
 * caller can skip the real-flow test out loud and keep testing the rule on a fixture (see `unsettled`).
 */
import { advanceLeague } from "../../js/reborn/league.js";
import { nextUserGame } from "../../js/reborn/playoffs.js";
import { enterPlayoffs, playPlayoffGame } from "../../js/reborn/playoffFlow.js";
import { ROWS, coin, fakeUserLog, run, userAlways } from "./rebornLeagueFixtures.js";

export const YEAR = 1997;
const SCAN_BUDGET = 150; // ~7 minutes at the worst; a premise that rare is a rare-event fixture, not a seed search

/**
 * One run, played to its end: the player's club first, trust 80, 1997.
 * @returns {Promise<{ seed: string, reborn: object, games: { before: object, report: object }[], title: { before: object, report: object } | null }>}
 *   `games`: every playoff game he played, with the state just before it; `title`: the clinching game (or null).
 */
export async function playPlayoffRun(seed) {
  let reborn = run(seed, YEAR);
  reborn.player.coachTrust = 80;
  fakeUserLog(reborn, YEAR, userAlways(reborn, true));
  advanceLeague(reborn, ROWS, { year: YEAR, simulate: coin });
  reborn = await enterPlayoffs(reborn, ROWS, { year: YEAR });
  const games = [];
  while (nextUserGame(reborn.playoffs)) {
    const before = reborn;
    const out = await playPlayoffGame(reborn, ROWS, {});
    reborn = out.reborn;
    games.push({ before, report: out.report });
  }
  return { seed, reborn, games, title: games.find((g) => g.report.isChampionship) || null };
}

const found = new Map();

/**
 * @param {string} name   memo key, one per kind of premise in a file
 * @param {{ hint?: string, accept: (run: object) => boolean, scan?: boolean }} o
 * @returns {Promise<object|null>} the run, or `null` when `scan` is false and the hint no longer fits. Throws, saying how many were tried, when the scan finds nothing.
 */
export function findPlayoffRun(name, { hint, accept, scan = true }) {
  if (!found.has(name)) {
    found.set(name, (async () => {
      if (hint) {
        const first = await playPlayoffRun(hint);
        if (accept(first)) return first;
      }
      if (!scan) return null;
      for (let n = 1; n <= SCAN_BUDGET; n += 1) {
        const seed = `tx-${n}`;
        if (seed === hint) continue;
        const candidate = await playPlayoffRun(seed);
        if (accept(candidate)) {
          if (hint) process.stderr.write(`[rebornPlayoffRuns] "${name}": hint ${hint} no longer fits after a GameSim change; ${seed} is the first that does (update the hint to save the scan)\n`);
          return candidate;
        }
      }
      throw new Error(`no "${name}" run in tx-1..tx-${SCAN_BUDGET}: the premise may be too rare to scan for, or the engine changed what a title is`);
    })());
  }
  return found.get(name);
}

/** The same title game as if he had not played a minute: the real report with his minutes taken out (the rule under test is what the report says, not how he came to be on the bench). */
export const unsettled = (report) => ({ ...report, line: { ...report.line, min: 0 } });
