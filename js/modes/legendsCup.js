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
 *   - B239: finishing the cup (champion or knocked out) settles the same challenge progress
 *     rewards as the Gold ladder (js/data/challengeRewards.js, tier "legends"). The cup save
 *     therefore carries a `reward` block: per-player appearance/production accumulation, the
 *     whole-cup standout evidence (headline performances only -- souls are a chance on those,
 *     never a deterministic payout for minutes/production), games that predate recording
 *     (`unrecordedGames`, unknown is not "none"), and the settlement record once paid.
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
import { highlightOf, standoutTypesOfHighlight, STANDOUT_HIGHLIGHT_TYPES } from "../engine/highlights.js";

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


// ---- B239 reward recording: appearance/production + standout evidence, inside the cup save ----
// No new storage key: the block rides in the existing tournament save slot, so the backup
// manifest classification of that slot already covers it.
const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const userGamesPlayed = (cup, userId) => cup.rounds.flat()
  .filter((m) => m.winner && (m.a === userId || m.b === userId)).length;

/** A fresh reward block. `unrecordedGames` counts your games played before recording existed. */
export function newCupReward(cup, userId, unrecordedGames = 0) {
  return {
    runId: cup.id,
    recordedMatchIds: [],
    appearance: {},
    evidence: [],
    unrecordedGames: Math.max(0, Math.floor(num(unrecordedGames))),
    settlement: null,
  };
}

const cleanAppearanceRow = (row) => {
  if (!row || typeof row !== "object" || typeof row.playerId !== "string" || !row.playerId) return null;
  return {
    playerId: row.playerId.slice(0, 80),
    bref: typeof row.bref === "string" && row.bref ? row.bref.slice(0, 20) : null,
    name: typeof row.name === "string" && row.name ? row.name.slice(0, 60) : row.playerId,
    nameEn: typeof row.nameEn === "string" && row.nameEn ? row.nameEn.slice(0, 60) : (typeof row.name === "string" && row.name ? row.name.slice(0, 60) : row.playerId),
    games: Math.max(0, Math.floor(num(row.games))),
    min: Math.max(0, num(row.min)), pts: Math.max(0, num(row.pts)), reb: Math.max(0, num(row.reb)),
    ast: Math.max(0, num(row.ast)), stl: Math.max(0, num(row.stl)), blk: Math.max(0, num(row.blk)),
  };
};

const cleanEvidenceRow = (row, runId) => {
  if (!row || typeof row !== "object" || typeof row.playerId !== "string" || !row.playerId) return null;
  if (typeof row.gameId !== "string" || !row.gameId.startsWith(`${runId}:`)) return null;
  const types = [...new Set((Array.isArray(row.types) ? row.types : [])
    .filter((type) => STANDOUT_HIGHLIGHT_TYPES.includes(type)))];
  if (!types.length || !(num(row.min) > 0)) return null;
  return {
    gameId: row.gameId.slice(0, 120),
    seq: Math.max(0, Math.floor(num(row.seq))),
    playerId: row.playerId.slice(0, 80),
    bref: typeof row.bref === "string" && row.bref ? row.bref.slice(0, 20) : null,
    name: typeof row.name === "string" && row.name ? row.name.slice(0, 60) : row.playerId,
    nameEn: typeof row.nameEn === "string" && row.nameEn ? row.nameEn.slice(0, 60) : (typeof row.name === "string" && row.name ? row.name.slice(0, 60) : row.playerId),
    types,
    facts: Array.isArray(row.facts) ? row.facts.filter((f) => f && typeof f.k === "string").slice(0, 5) : [],
    opp: typeof row.opp === "string" && row.opp ? row.opp.slice(0, 60) : null,
    won: !!row.won,
    min: num(row.min),
  };
};

/**
 * The reward block of a restored cup. An old save (no block) restores and plays normally:
 * games already in the bracket are `unrecordedGames` -- their standout evidence is unknown,
 * never fabricated as none -- and recording starts with the next game. A corrupt block is
 * cleaned row by row rather than refusing the whole cup.
 */
export function restoreCupReward(raw, cup, userId) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return newCupReward(cup, userId, userGamesPlayed(cup, userId));
  }
  const runId = typeof raw.runId === "string" && raw.runId ? raw.runId.slice(0, 80) : cup.id;
  const appearance = {};
  for (const row of Object.values(raw.appearance && typeof raw.appearance === "object" ? raw.appearance : {})) {
    const clean = cleanAppearanceRow(row);
    if (clean) appearance[clean.playerId] = clean;
  }
  const seen = new Set();
  const evidence = [];
  for (const row of Array.isArray(raw.evidence) ? raw.evidence : []) {
    const clean = cleanEvidenceRow(row, runId);
    if (!clean || seen.has(`${clean.gameId}:${clean.playerId}`)) continue;
    seen.add(`${clean.gameId}:${clean.playerId}`);
    evidence.push(clean);
  }
  return {
    runId,
    recordedMatchIds: [...new Set((Array.isArray(raw.recordedMatchIds) ? raw.recordedMatchIds : [])
      .filter((id) => typeof id === "string" && id).map((id) => id.slice(0, 120)))].slice(0, 8),
    appearance,
    evidence: evidence.slice(0, 64),
    unrecordedGames: Math.max(0, Math.floor(num(raw.unrecordedGames))),
    settlement: raw.settlement && typeof raw.settlement === "object" && typeof raw.settlement.key === "string"
      ? raw.settlement : null,
  };
}

/**
 * Record one settled game of yours onto the reward block: appearance/production for everyone
 * who actually played, plus one standout-evidence ticket per player whose night the shared
 * highlight classifier calls headline (the same types the Gold ladder pays soul chances on).
 * Idempotent per match; a score-only snapshot records nothing and counts the game unrecorded
 * rather than inventing a quiet night. Mutates and returns the block.
 */
export function recordCupGameReward(t, match, snap) {
  const reward = t.reward || (t.reward = newCupReward(t.cup, t.userId, userGamesPlayed(t.cup, t.userId)));
  if (!match || reward.recordedMatchIds.includes(match.id)) return reward;
  reward.recordedMatchIds.push(match.id);
  const youHome = match.a === t.userId;
  const roster = snap?.[youHome ? "home" : "away"]?.roster;
  if (!Array.isArray(roster) || !roster.length) {
    reward.unrecordedGames += 1;
    return reward;
  }
  const cards = new Map((teamOf(t.userId)?.players || []).map((p) => [p.id, p]));
  const oppId = youHome ? match.b : match.a;
  const won = (youHome ? snap.score?.home > snap.score?.away : snap.score?.away > snap.score?.home);
  const gameId = `${reward.runId}:r${match.round}`;
  const seen = new Set(reward.evidence.map((row) => `${row.gameId}:${row.playerId}`));
  for (const entry of roster) {
    const stats = entry?.stats || {};
    if (!entry?.id || !(num(stats.min) > 0)) continue; // DNP: no appearance, no ticket
    const card = cards.get(entry.id) || entry;
    const row = reward.appearance[entry.id] || (reward.appearance[entry.id] = {
      playerId: entry.id, bref: card.bref || entry.bref || null,
      name: card.name || entry.name || entry.id, nameEn: card.nameEn || card.name || entry.name || entry.id,
      games: 0, min: 0, pts: 0, reb: 0, ast: 0, stl: 0, blk: 0,
    });
    row.games += 1;
    for (const k of ["min", "pts", "reb", "ast", "stl", "blk"]) row[k] += Math.max(0, num(stats[k]));
    const highlight = highlightOf(card, {
      ...stats,
      qpts: entry.qpts ?? stats.qpts, sigMoments: entry.sigMoments ?? stats.sigMoments,
      goAhead: entry.goAhead ?? stats.goAhead, makeStreak: entry.makeStreak ?? stats.makeStreak,
      gameId, opp: oppId, won,
    });
    const types = standoutTypesOfHighlight(highlight);
    if (!types.length || seen.has(`${gameId}:${entry.id}`)) continue;
    reward.evidence.push({
      gameId, seq: match.round, playerId: entry.id,
      bref: card.bref || entry.bref || null,
      name: card.name || entry.name || entry.id,
      nameEn: card.nameEn || card.name || entry.name || entry.id,
      types, facts: highlight.facts, opp: oppId, won, min: num(stats.min),
    });
    seen.add(`${gameId}:${entry.id}`);
  }
  return reward;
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
  return advance({ v: LEGENDS_VERSION, kind: "legends", userId, cup, reward: newCupReward(cup, userId) });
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
  const next = advance({ ...t, cup: r.state, reward: t.reward ? structuredClone(t.reward) : undefined });
  recordCupGameReward(next, m, snap); // B239: appearance + standout evidence ride in the cup save
  return { t: next, settled: true };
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
export const exportLegendsCup = (t) => ({
  v: t.v, kind: t.kind, userId: t.userId, cup: exportTournament(t.cup),
  reward: t.reward ? structuredClone(t.reward) : newCupReward(t.cup, t.userId, userGamesPlayed(t.cup, t.userId)),
});

export function restoreLegendsCup(raw) {
  if (!raw || raw.v !== LEGENDS_VERSION || raw.kind !== "legends" || !defOf(raw.userId)) return null;
  const cup = restoreTournament(raw.cup);
  if (!cup || !SIZES.includes(cup.size)) return null;
  const ok = cup.entrants.every((e) => defOf(e.id) && (e.kind === "human") === (e.id === raw.userId));
  if (!ok || !cup.entrants.some((e) => e.id === raw.userId)) return null;
  return { v: LEGENDS_VERSION, kind: "legends", userId: raw.userId, cup, reward: restoreCupReward(raw.reward, cup, raw.userId) };
}

/** Whatever the save holds under `tournament`: a Legends Cup or a multi-player cup (null for anything else, old formats included). */
export const restoreAnyCup = (raw) => (raw?.kind === "legends" ? restoreLegendsCup(raw) : restoreCup(raw));
export const isLegends = (t) => t?.kind === "legends";
export { roundName };
