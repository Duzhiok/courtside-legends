/**
 * Tournament T4: the Legends Cup -- ONE player takes a real historical team into a knockout against other historical teams.
 * Not a game mode of its own: a way of playing the knockout (the cup core), with teams from the same curated lists the Gold
 * ladder uses and games decided by GameSim like every other game.
 *
 * State (JSON-safe, what the save stores): { v: 1, kind: "legends", userId, cup }
 *   - team ids are `${seasonEndYear}-${franchise}` (e.g. "1996-CHI"): the team is rebuilt from its id, nothing else is saved
 *   - the user is the only human: the engine plays every game that does not involve them, so right after each of
 *     your games (and at the start) the next game in the bracket is always yours, and when you are out the rest is
 *     played at once and the champion is known
 *   - no rewards of any kind: the cup is for playing, there is no economy to double-pay
 * Format v1: single game (BO1). Sizes 4 / 8 / 16.
 */
import { HISTORICAL_CHAMPION_CHALLENGERS, HISTORICAL_PLAYOFF_CHALLENGERS } from "../data/careerChallenges.js";
import { makeYearChallengeTeam } from "../career/careerTeams.js";
import { teamNameL } from "../i18n.js";
import { hashSeed, seededStream, shuffle } from "../core/seededRandom.js";
import {
  createTournament, resolveCpu, nextMatch, getMatch, standingOf, roundName, restoreTournament, exportTournament,
} from "./tournamentCore.js";
import { createCupSimulator, settleFromGame } from "./tournamentSim.js";
import { restoreCup } from "./tournamentFlow.js";

export const LEGENDS_VERSION = 1;
export const SIZES = [4, 8, 16];
export const DEFAULT_SIZE = 8;

const idOf = (d) => `${d.year}-${d.teamId}`;
/** The selectable teams: the 7 champions first, then the 15 deep-playoff teams (the same lists as the Gold challenge ladder). */
export const POOL = [...HISTORICAL_CHAMPION_CHALLENGERS.map((d) => ({ ...d, champion: true })), ...HISTORICAL_PLAYOFF_CHALLENGERS.map((d) => ({ ...d, champion: false }))]
  .map((d) => ({ ...d, id: idOf(d) }));
export const DEFAULT_TEAM_ID = POOL[0].id;

export const defOf = (id) => POOL.find((d) => d.id === id) || null;

// ---- how the field is filled: three ways to make the entrant list, one cup ----
/** random: you + teams drawn from the whole pool. champions: only champion teams, yours included. custom: you pick every opponent. */
export const MODES = ["random", "champions", "custom"];
export const DEFAULT_MODE = "random";
const CHAMPIONS = POOL.filter((d) => d.champion);
/** The teams you may play as in a mode. */
export const teamsFor = (mode) => (mode === "champions" ? CHAMPIONS : POOL);
/** The field sizes a mode can really fill WITHOUT repeating or padding a team (7 champions -> 4 only). */
export const sizesFor = (mode) => SIZES.filter((n) => n <= teamsFor(mode).length);

/** null when the setup can be played, else why not (a short English reason for tests/logs). */
export function setupError({ userId, size, mode = DEFAULT_MODE, rivals = [] }) {
  if (!MODES.includes(mode)) return `unknown mode: ${mode}`;
  if (!defOf(userId)) return `unknown team: ${userId}`;
  if (!SIZES.includes(size)) return `unsupported size: ${size}`;
  if (!sizesFor(mode).includes(size)) return `a ${mode} cup cannot field ${size} teams`;
  if (!teamsFor(mode).some((d) => d.id === userId)) return `${userId} cannot enter a ${mode} cup`;
  if (mode === "custom") {
    if (!Array.isArray(rivals) || rivals.length !== size - 1) return `pick exactly ${size - 1} opponents`;
    if (new Set(rivals).size !== rivals.length) return "an opponent was picked twice";
    if (rivals.some((id) => id === userId || !defOf(id))) return "opponents must be other, known teams";
  }
  return null;
}
/** 1996 -> "1995–96" */
export const seasonLabel = (year) => `${year - 1}–${String(year).slice(-2)}`;
export const teamLabel = (def, lang = "zh") => `${seasonLabel(def.year)} ${teamNameL(def.name, lang)}`;
/** Rounds a size takes: 4 -> 2, 8 -> 3, 16 -> 4. */
export const roundsFor = (size) => Math.log2(size);

// ---- teams: built from the id, cached for the session so injuries a game causes are still there for the next one ----
const TEAMS = new Map();
export function teamOf(id, lang = "zh") {
  const def = defOf(id);
  if (!def) return null;
  if (!TEAMS.has(id)) TEAMS.set(id, makeYearChallengeTeam(def, new Set(), 0));
  const team = TEAMS.get(id);
  team.name = teamLabel(def, lang);
  return team;
}
/** The three best players of a team, for a one-line blurb under its name. */
export function starsOf(id, n = 3) {
  const team = teamOf(id);
  return [...(team?.players || [])].sort((a, b) => (b.ovr || 0) - (a.ovr || 0)).slice(0, n).map((p) => p.name);
}

const simulator = () => createCupSimulator((id) => teamOf(id));

/** The engine plays every game that is ready and has no human in it. */
export function advance(t) {
  return { ...t, cup: resolveCpu(t.cup, simulator()) };
}

/**
 * `size` teams: yours + (size - 1) others. random/champions draw them from the pool by `seed`; custom uses exactly the ones
 * you picked. The bracket draw and every CPU game follow the seed either way.
 */
export function newLegendsCup({ userId, size = DEFAULT_SIZE, seed, mode = DEFAULT_MODE, rivals = [] }) {
  const bad = setupError({ userId, size, mode, rivals });
  if (bad) throw new Error(bad);
  const rng = seededStream(hashSeed(`legends:${seed}`));
  const rivalIds = mode === "custom" ? [...rivals] : shuffle(teamsFor(mode).filter((d) => d.id !== userId), rng).slice(0, size - 1).map((d) => d.id);
  const entrants = [userId, ...rivalIds].map((id) => ({ id, name: defOf(id).label, kind: id === userId ? "human" : "cpu" }));
  const cup = createTournament({ id: `legends-${seed}`, seed: String(seed), entrants });
  return advance({ v: LEGENDS_VERSION, kind: "legends", userId, cup });
}

/** Your next game, or null (finished, or you are out and the engine has played the rest). */
export function pendingMatch(t) {
  if (t.cup.status === "complete") return null;
  const m = nextMatch(t.cup, (x) => x.a === t.userId || x.b === t.userId);
  if (!m) return null;
  const youHome = m.a === t.userId;
  return {
    id: m.id,
    round: m.round,
    roundName: roundName(t.cup.size, m.round),
    homeId: m.a,
    awayId: m.b,
    oppId: youHome ? m.b : m.a,
    youSide: youHome ? "home" : "away",
  };
}

/** A finished game of yours (the first-named side is the home side). Then the engine plays what that unlocked. */
export function applyGame(t, matchId, snap) {
  const m = getMatch(t.cup, matchId);
  if (!m) return { t, settled: false };
  const r = settleFromGame(t.cup, matchId, { homeId: m.a, homeScore: snap?.score?.home, awayScore: snap?.score?.away, gameId: `${matchId}:live` });
  if (!r.settled) return { t, settled: false };
  return { t: advance({ ...t, cup: r.state }), settled: true };
}

/** "playing" | "champion" (you) | "out" (you lost; the cup is over and has a winner). */
export function statusOf(t) {
  if (t.cup.championId === t.userId) return "champion";
  if (standingOf(t.cup, t.userId)?.status === "out") return "out";
  return "playing";
}
export const finished = (t) => t.cup.status === "complete";
export const championId = (t) => t.cup.championId || null;
/** The round name where you lost, or null. */
export function outRoundName(t, lang = "zh") {
  const lost = t.cup.rounds.flat().find((m) => m.winner && (m.a === t.userId || m.b === t.userId) && m.winner !== t.userId);
  return lost ? roundName(t.cup.size, lost.round, lang) : null;
}

/** id -> display name in a language (what the results list prints). */
export const entrantNames = (lang = "zh") => (id) => (defOf(id) ? teamLabel(defOf(id), lang) : String(id));

/** The whole bracket as the shared bracket view wants it: every game of every round, settled or not (null slots = TBD). */
export function bracketRounds(t, lang = "zh") {
  const next = pendingMatch(t)?.id;
  return t.cup.rounds.map((games, i) => ({
    name: roundName(t.cup.size, i + 1, lang),
    games: games.map((m) => ({
      id: m.id,
      a: m.a || null,
      b: m.b || null,
      winner: m.winner || null,
      score: m.score || null,
      yours: m.a === t.userId || m.b === t.userId,
      next: m.id === next,
    })),
  }));
}

/** Your own road, one step per round you play: won / lost (the road ends) / next / still to qualify for. */
export function pathSteps(t, lang = "zh") {
  const next = pendingMatch(t)?.id;
  const steps = [];
  for (let i = 0; i < t.cup.rounds.length; i++) {
    const name = roundName(t.cup.size, i + 1, lang);
    const m = t.cup.rounds[i].find((g) => g.a === t.userId || g.b === t.userId);
    if (m?.winner) {
      const [x, y] = String(m.score || "").split("-");
      const mine = m.a === t.userId ? [x, y] : [y, x];
      const won = m.winner === t.userId;
      steps.push({ name, state: won ? "won" : "lost", score: x != null && y != null ? `${mine[0]}–${mine[1]}` : "" });
      if (!won) break;
    } else {
      steps.push({ name, state: m && m.id === next ? "next" : "todo", score: "" });
    }
  }
  return steps;
}

// ---- save ----
export const exportLegendsCup = (t) => ({ v: t.v, kind: t.kind, userId: t.userId, cup: exportTournament(t.cup) });

export function restoreLegendsCup(raw) {
  if (!raw || raw.v !== LEGENDS_VERSION || raw.kind !== "legends" || !defOf(raw.userId)) return null;
  const cup = restoreTournament(raw.cup);
  if (!cup || !SIZES.includes(cup.size)) return null;
  const ok = cup.entrants.every((e) => defOf(e.id) && (e.kind === "human") === (e.id === raw.userId));
  if (!ok || !cup.entrants.some((e) => e.id === raw.userId)) return null;
  return { v: LEGENDS_VERSION, kind: "legends", userId: raw.userId, cup };
}

/** Whatever the save holds under `tournament`: a Legends Cup or a multi-player cup (null for anything else, old formats included). */
export const restoreAnyCup = (raw) => (raw?.kind === "legends" ? restoreLegendsCup(raw) : restoreCup(raw));
export const isLegends = (t) => t?.kind === "legends";
export { roundName };
