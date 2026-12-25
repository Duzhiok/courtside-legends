/**
 * Tournament T3: the legacy multi-player knockout ("多人淘汰赛") as a state machine on top of the cup core.
 *
 * State (JSON-safe, what the save stores): { v: 2, cup, round, players: [{ id, name, human, picksAllowed, team }], phase }
 *   round          -> the round being played; ONLY endRound() moves it (the cup itself would happily start round 2 the moment round 1 is settled)
 *   phase "draft"  -> everyone still alive drafts (picksAllowed grows by one each round)
 *   phase "match"  -> CPU games of the current round are played by the engine, a human's game is played live
 *   phase "done"   -> champion known
 * Everything about *who plays whom and who is out* lives in the cup (tournamentCore); the players list is only their teams.
 * Nothing here holds object references between pieces of state, so a save/reload cannot break an identity check
 * (the old bracket did exactly that: after a reload no winner was "in the winners list" any more).
 */
import {
  createTournament, resolveCpu, nextMatch, getMatch, entrantOf, standingOf, roundName, restoreTournament, exportTournament,
} from "./tournamentCore.js";
import { createCupSimulator, settleFromGame } from "./tournamentSim.js";
import { clamp } from "../core/seededRandom.js";

export const FLOW_VERSION = 2;
export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 8;
/** A game needs five starters, so a team starts with five picks (the legacy 4 made round 1 unplayable); each round won adds one. */
export const START_PICKS = 5;

/** n human seats (2-8), padded with AI seats to the next power of two; `seed` fixes the draw and every CPU game. */
export function newCup(n, seed) {
  const humans = clamp(Math.round(Number(n)) || 4, MIN_PLAYERS, MAX_PLAYERS);
  const size = 1 << Math.ceil(Math.log2(humans));
  const players = Array.from({ length: size }, (_, i) => ({
    id: `P${i + 1}`,
    name: i < humans ? `玩家 ${i + 1}` : `轮空 AI ${i + 1}`,
    human: i < humans,
    picksAllowed: START_PICKS,
    team: { name: i < humans ? `玩家 ${i + 1}` : `AI ${i + 1}`, players: [], coach: null },
  }));
  const cup = createTournament({
    id: `cup-${seed}`,
    seed: String(seed),
    entrants: players.map((p) => ({ id: p.id, name: p.name, kind: p.human ? "human" : "cpu" })),
  });
  return { v: FLOW_VERSION, cup, round: 1, players, phase: "draft" };
}

export const playerOf = (t, id) => t.players.find((p) => p.id === id) || null;
export const isOut = (t, id) => standingOf(t.cup, id)?.status === "out";
export const alivePlayers = (t) => t.players.filter((p) => !isOut(t, p.id));

export const currentRound = (t) => t.round;

/** Draft is over: the engine plays this round's CPU-vs-CPU games, then a human match (if any) is next. */
export function startMatches(t) {
  const sim = createCupSimulator((id) => playerOf(t, id)?.team);
  const cup = resolveCpu(t.cup, sim, { round: currentRound(t) });
  return { ...t, cup, phase: cup.status === "complete" ? "done" : "match" };
}

/** The human game to play now, or null when this round is over. Never a CPU-vs-CPU game (the engine plays those). */
export function pendingMatch(t) {
  if (roundOver(t)) return null;
  const cr = currentRound(t);
  const m = nextMatch(t.cup, (x) => x.round <= cr && (playerOf(t, x.a)?.human || playerOf(t, x.b)?.human));
  if (!m) return null;
  const a = playerOf(t, m.a);
  const b = playerOf(t, m.b);
  if (!a || !b) return null; // players/entrants mismatch (damaged state): no fabricated side
  return { id: m.id, round: m.round, a, b, youSide: a.human ? "home" : b.human ? "away" : "home" };
}

/** `{ a, b }` with a `human` flag each, the shape speedLocked() wants (two humans on one match lock the speed button). */
export function speedMatch(t) {
  if (t.phase !== "match") return null;
  const m = pendingMatch(t);
  return m ? { a: { human: m.a.human }, b: { human: m.b.human } } : null;
}

/**
 * A finished game. The first-named side of the bracket match is always the home side of the GameSim run.
 * @returns {{ t: object, settled: boolean, winnerId: string|null }}
 */
export function applyGame(t, matchId, snap) {
  const m = getMatch(t.cup, matchId);
  if (!m) return { t, settled: false, winnerId: null };
  const r = settleFromGame(t.cup, matchId, { homeId: m.a, homeScore: snap?.score?.home, awayScore: snap?.score?.away, gameId: `${matchId}:live` });
  if (!r.settled) return { t, settled: false, winnerId: getMatch(t.cup, matchId)?.winner ?? null };
  return { t: { ...t, cup: r.state }, settled: true, winnerId: getMatch(r.state, matchId).winner };
}

/** Everything in the round is played. Done -> "done"; otherwise the winners get one more pick and the draft starts again. */
export function roundOver(t) {
  const round = t.cup?.rounds?.[t.round - 1];
  if (!Array.isArray(round)) return true; // out-of-range round / missing rounds: nothing unplayed there
  return !round.some((m) => !m?.winner);
}
export function endRound(t) {
  if (t.cup.status === "complete") return { ...t, phase: "done" };
  if (!roundOver(t)) return t; // idempotent: a repeat call must not re-increment round/picksAllowed
  const alive = new Set(alivePlayers(t).map((p) => p.id));
  const players = t.players.map((p) => (alive.has(p.id) ? { ...p, picksAllowed: p.picksAllowed + 1 } : p));
  return { ...t, round: t.round + 1, players, phase: "draft" };
}

export const champion = (t) => (t.cup.championId ? playerOf(t, t.cup.championId) : null);

/** Rows for the bracket panel, every round, in order. */
export function bracketRows(t, lang = "zh") {
  const cur = pendingMatch(t)?.id;
  return (Array.isArray(t.cup?.rounds) ? t.cup.rounds : []).flatMap((round) =>
    (Array.isArray(round) ? round : []).map((m) => ({
      id: m.id,
      round: m.round,
      roundName: roundName(t.cup.size, m.round, lang),
      a: m.a ? entrantOf(t.cup, m.a)?.name ?? null : null,
      b: m.b ? entrantOf(t.cup, m.b)?.name ?? null : null,
      score: m.score,
      winner: m.winner ? entrantOf(t.cup, m.winner)?.name ?? null : null,
      current: m.id === cur && t.phase === "match",
    }))
  );
}

/** Rebuild from a save; null if it is not a valid v2 cup (an old-format save, or a damaged one). */
export function restoreCup(raw) {
  if (!raw || raw.v !== FLOW_VERSION || !Array.isArray(raw.players)) return null;
  const cup = restoreTournament(raw.cup);
  if (!cup) return null;
  // Exact elementwise id comparison: join(",") let comma ids alias a different
  // player set (entrants "a,b","c" vs players "a","b,c"), after which the
  // strict entrantOf lookup below returned null and .kind threw.
  const ids = cup.entrants.map((e) => e.id).sort();
  const playerIds = raw.players.map((p) => p?.id).sort();
  if (playerIds.length !== ids.length || playerIds.some((id, i) => id !== ids[i])) return null;
  if (!["draft", "match", "done"].includes(raw.phase)) return null;
  const rounds = cup.rounds.length;
  if (!Number.isInteger(raw.round) || raw.round < 1 || raw.round > rounds) return null;
  // every round before the current one is settled; a later round has not been played yet
  if (cup.rounds.some((r, i) => (i + 1 < raw.round && r.some((m) => !m.winner)) || (i + 1 > raw.round && r.some((m) => m.winner && m.how === "played")))) return null;
  const players = raw.players.map((p) => ({
    id: p.id, name: String(p.name ?? p.id), human: !!p.human,
    // Legit allowances start at START_PICKS and grow one per round won. Anything else is a damaged
    // save: Infinity (1e999) would drain the whole card pool in draftCupRound's while loop, a
    // negative/below-five allowance could never field five starters, a fraction drafts a phantom pick.
    picksAllowed: Number.isFinite(Number(p.picksAllowed))
      ? clamp(Math.floor(Number(p.picksAllowed)), START_PICKS, START_PICKS + rounds)
      : START_PICKS,
    // A non-object team spreads into a weird shape ("ab" -> {0:"a",1:"b"}); fall back to the
    // empty-team shape a missing team already produced. Null/non-object player entries are
    // dropped: downstream draftCupRound reads pl.id on every entry.
    team: {
      ...(p.team && typeof p.team === "object" && !Array.isArray(p.team) ? p.team : {}),
      players: Array.isArray(p.team?.players) ? p.team.players.filter((pl) => pl && typeof pl === "object") : [],
    },
  }));
  if (players.some((p) => p.human !== (entrantOf(cup, p.id).kind === "human"))) return null;
  return { v: FLOW_VERSION, cup, round: raw.round, players, phase: raw.phase };
}

export const exportCup = (t) => ({ ...JSON.parse(JSON.stringify({ ...t, cup: undefined })), cup: exportTournament(t.cup) });
