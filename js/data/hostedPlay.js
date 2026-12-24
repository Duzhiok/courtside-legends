/**
 * Hosted league -> real GameSim (B47 slice 2). Supplies the `playGame` that settleHosted() takes: the account's own
 * best squad (position-balanced five + bench, automatic coaching, the card's training bonuses) against a real
 * historical team-season, with the game's RNG fixed by the settle seed. No UI, no save writes: it only plays.
 */
import { PLAYERS, overall } from "./players.js";
import { resolveCoach, resolvePlayers, uniqueByPerson } from "./account.js";
import { GameSim, fatigueResist } from "../engine/sim.js";
import { startFatigue } from "../engine/workload.js";
import { bestStarters } from "../engine/lineupSlots.js";
import { seededStream } from "../core/seededRandom.js";
import { autoCoach } from "../reborn/rosters.js";
import { teamCoach } from "../reborn/agency.js";
import { styleOf, usageOf } from "../engine/tally.js";

export const OPPONENT_MIN_SEASON = 1985;
const SQUAD_SIZE = 10;

/** Best-first by overall. Decorate-sort (B282): overall() in the comparator ran
 *  twice per comparison — building ~1000 opponent squads paid ~90k overall()
 *  calls. Score each card once; JS sort is stable and the comparator sees
 *  identical values, so order (ties included) is unchanged. Measured on a
 *  synthetic 1000-team x 15-card pool: 15.1ms -> 3.7ms, output identical. */
const byOverallDesc = (cards) =>
  cards
    .map((card) => ({ card, ovr: overall(card) }))
    .sort((a, b) => b.ovr - a.ovr)
    .map((entry) => entry.card);
const opponentCache = new WeakMap();

/** Same cards in the same order? The cache is keyed by pool identity, but a pool is a plain array: the caller
 *  (or a test) can swap its contents in place without changing its length, and a length-only check would then
 *  keep serving the stale teams (B47 note b). Comparing references element-wise is exact for this — the teams
 *  are built from these very card objects — and costs one cheap pointer pass, far less than rebuilding. */
const sameCards = (a, b) => a.length === b.length && a.every((card, i) => card === b[i]);

/** Every real team-season of the pool with a playable roster, built once per pool, in a stable order. */
export function hostedOpponents(pool = PLAYERS) {
  const found = opponentCache.get(pool);
  if (found && sameCards(found.cards, pool)) return found.teams;
  const groups = new Map();
  for (const card of pool) {
    if (!card?.team || !(card.season >= OPPONENT_MIN_SEASON)) continue;
    const key = `${card.team}|${card.season}`;
    (groups.get(key) || groups.set(key, []).get(key)).push(card);
  }
  const teams = [...groups.entries()]
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([name, cards]) => ({ name, players: byOverallDesc(cards).slice(0, SQUAD_SIZE) }))
    .filter((t) => t.players.length >= 7)
    // The five starters are worked out the first time a game actually uses this team, not for every team up front: picking
    // them costs ~4 ms a team, so doing all ~1000 here froze the Training Center for ~4 s on every cold open (hostedReady()
    // only needs to know that opponents exist). Same function, same result, just later - and at most 140 teams per settle.
    .map((t) => {
      let starters = null;
      return { ...t, get starterIds() { return (starters ??= bestStarters(t.players, overall).map((p) => p.id)); } };
    });
  opponentCache.set(pool, { cards: pool.slice(), teams });
  return teams;
}

/** The account's squad as the sim wants it, or null when it cannot field a team (fewer than 5 distinct people). Breakthrough benefits never enter hosted league play (same ban as duels). */
export function hostedSquad(account, pool = PLAYERS) {
  const owned = uniqueByPerson(resolvePlayers(account?.playerIds, account, pool, { includeBreakthrough: false }));
  if (owned.length < 5) return null;
  const players = byOverallDesc(owned).slice(0, SQUAD_SIZE);
  // The coach the player hired is part of the squad: hiring one is the player's own management decision, so his style plays here.
  return { name: "HOSTED", players, starterIds: bestStarters(players, overall).map((p) => p.id), coach: resolveCoach(account?.coachId) };
}

/** Can a hosted day be played right now? (Needs a squad and the roster pool loaded.) */
export const hostedReady = (account, pool = PLAYERS) => !!hostedSquad(account, pool) && hostedOpponents(pool).length > 0;

/** The coach of a real opponent team-season ("CHI|1996"): the one on record, else a seeded archetype, like Reborn's clubs. */
export const opponentCoach = (name) => { const [team, season] = String(name).split("|"); return teamCoach(team, Number(season)); };

/**
 * The squad as it walks in on league day `gameDay`: a man carrying recent minutes starts with tired legs (engine/workload.js, the same rule a My Team season uses).
 * `workload` is the league's own `{ cardId: { load, day } }`, never the card's: a card that played 42 minutes here is fresh in every other mode. No load, no change.
 */
const withLegs = (squad, workload, gameDay) => {
  const players = squad.players.map((p) => {
    const tired = startFatigue(workload[p.id], gameDay, { resist: fatigueResist(p), age: p.age });
    return tired > 0 ? { ...p, startFatigue: tired } : p;
  });
  return { ...squad, players };
};

/** The box-line fields engine/highlights.js classifies from (highlightOf + rateGame): nothing else is handed over. */
const BOX_KEYS = ["min", "pts", "reb", "ast", "stl", "blk", "tov", "fgm", "fga", "fta"];

/**
 * The home squad's box lines for the highlights recorder (B183 slice 5): one entry per squad member, in
 * squad order — `{ id, card, stats }`, `stats: null` when he is not in the sim's box at all (a DNP either
 * way). `card` is the squad card itself, READ-ONLY for the classifier's expectations: settlement copies
 * it before recording and never writes rows onto it (rows live in account.hosted.highlights). The
 * opponent's lines are never included.
 */
const boxOf = (squad, side) => squad.players.map((card) => {
  const line = side.roster.find((p) => p.id === card.id);
  const stats = line?.stats ? Object.fromEntries(BOX_KEYS.map((k) => [k, line.stats[k] ?? 0])) : null;
  // B183 slices 9-12: the quarter split and the signature / go-ahead / takeover-streak counts beside
  // the line, so those stories can be recorded (null = unknown, never a fabricated zero).
  return { id: card.id, card, stats, qpts: Array.isArray(line?.qpts) ? [...line.qpts] : null,
    sigMoments: Number.isInteger(line?.sigMoments) && line.sigMoments >= 0 ? line.sigMoments : null,
    goAhead: Number.isInteger(line?.goAhead) && line.goAhead >= 0 ? line.goAhead : null,
    makeStreak: Number.isInteger(line?.makeStreak) && line.makeStreak >= 0 ? line.makeStreak : null };
});

/** `playGame({ seed, gameDay, workload }) -> { won, score, opponent, usage, style, box }` for settleHosted. Same inputs, same game, always. */
export function createHostedPlayGame(account, { pool = PLAYERS } = {}) {
  const mine = hostedSquad(account, pool);
  const opponents = hostedOpponents(pool);
  if (!mine || !opponents.length) throw new Error("hosted league: no squad or no opponents");
  return ({ seed, gameDay = 0, workload = {} }) => {
    const opponent = opponents[seed % opponents.length];
    const sim = autoCoach(new GameSim({
      home: withLegs(mine, workload, gameDay),
      away: { name: opponent.name, players: opponent.players, starterIds: opponent.starterIds, coach: opponentCoach(opponent.name) },
      youSide: "home",
      injuries: false,
      speed: 3,
      rng: seededStream(seed),
      onEvent: () => {},
      onTick: () => {},
      onEnd: () => {},
    }));
    const snap = sim.runFast();
    return { won: snap.score.home > snap.score.away, score: { me: snap.score.home, opponent: snap.score.away }, opponent: opponent.name, usage: usageOf(sim.home), style: styleOf(sim, "home"), box: boxOf(mine, sim.home) };
  };
}
