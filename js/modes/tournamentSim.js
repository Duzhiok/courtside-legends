/**
 * Tournament T2: the bridge between the pure bracket (tournamentCore.js) and real games.
 *
 *  - createCupSimulator(teamOf): the `simulate` that resolveCpu() wants. A CPU-vs-CPU cup game is a real GameSim run
 *    (`runFast`, automatic coaching, exactly like hostedPlay / the Reborn league), seeded by the cup's own per-match stream.
 *    The bracket stores no teams (they are big and rebuildable); `teamOf(entrantId)` hands them out.
 *  - settleFromGame(): the human's game. A finished GameSim score becomes a settlement; a tie is refused, never guessed.
 */
import { GameSim } from "../engine/sim.js";
import { autoCoach } from "../reborn/rosters.js";
import { getMatch, settleMatch } from "./tournamentCore.js";

/** @param {(entrantId: string) => { name: string, players: object[], starterIds?: string[], coach?: object, assistant?: object }} teamOf */
export function createCupSimulator(teamOf) {
  return (arg) => {
    const { a, b, rng } = arg ?? {};
    // A non-function teamOf or a missing side is just "no team": the same loud error as an
    // entrant without a roster, never a cryptic TypeError and never a silent forfeit.
    const home = a?.id != null && typeof teamOf === "function" ? teamOf(a.id) : null;
    const away = b?.id != null && typeof teamOf === "function" ? teamOf(b.id) : null;
    if (!home?.players?.length || !away?.players?.length) throw new Error(`cup: no team for ${a?.id} or ${b?.id}`);
    const sim = autoCoach(new GameSim({
      home, away, youSide: "home", injuries: false, speed: 3, rng,
      onEvent: () => {}, onTick: () => {}, onEnd: () => {},
    }));
    const snap = sim.runFast();
    const hs = snap?.score?.home;
    const as = snap?.score?.away;
    // An unreadable score must not pick a winner by comparison fallthrough (NaN > x is false).
    if (!Number.isInteger(hs) || !Number.isInteger(as) || hs < 0 || as < 0) throw new Error("cup: a finished GameSim game has no readable score");
    if (hs === as) throw new Error("cup: a finished GameSim game cannot be tied");
    return { winnerId: hs > as ? a.id : b.id, score: `${hs}-${as}` };
  };
}

/**
 * Settle a match from a finished game. `homeId` is the entrant that was the home side of that GameSim run.
 * @returns the same `{ state, settled, reason }` as settleMatch; a tied or unreadable score is "invalid".
 */
export function settleFromGame(t, matchId, arg) {
  const { homeId, homeScore, awayScore, gameId } = arg ?? {};
  const m = getMatch(t, matchId);
  const sides = m ? [m.a, m.b] : [];
  const awayId = sides.find((id) => id && id !== homeId);
  // A finished game's scores are non-negative integers: a negative/fractional pair is
  // unreadable, refused as invalid rather than settled into the bracket or rounded/clamped.
  const readable = (s) => Number.isInteger(s) && s >= 0;
  if (!m || !sides.includes(homeId) || !awayId || !readable(homeScore) || !readable(awayScore) || homeScore === awayScore) {
    return { state: t, settled: false, reason: "invalid" };
  }
  return settleMatch(t, matchId, { winnerId: homeScore > awayScore ? homeId : awayId, score: `${homeScore}-${awayScore}`, gameId });
}
