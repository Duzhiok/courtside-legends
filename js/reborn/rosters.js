/**
 * The roster of one franchise in one season, as sim-ready cards. Lives apart from season.js so the league simulation (league.js) and the season
 * loop can both use it without importing each other.
 */
import { seasonToCard, overall } from "../data/players.js";
import { rosterCode } from "./franchises.js";

/**
 * The last season the roster data covers (roster.json season = end year; tests/rebornEras.test.js fails when the data goes beyond it).
 * A run that plays past it keeps meeting that season's league: without it every later game is against empty teams (0-0) and the playoffs
 * are "unavailable". A career that starts in 2023 reaches it in its third season.
 */
export const ROSTER_DATA_LAST_SEASON = 2025;
export const rosterSeason = (season) => Math.min(Number(season), ROSTER_DATA_LAST_SEASON);

/**
 * All cards of one team in one season, best first. `team` is a stable Reborn team id; the roster data may call that franchise
 * something else that year (WSB is WAS from 1998), see franchises.js: without it the later seasons play against empty teams.
 */
export function rosterCards(players, team, season) {
  return rosterRows(players, team, season).map(seasonToCard).sort((a, b) => overall(b) - overall(a));
}

/** The raw season rows behind rosterCards (they carry the real games played, which a card does not). */
export function rosterRows(players, team, season) {
  const year = rosterSeason(season);
  const code = rosterCode(team, year);
  return (players || []).filter((r) => r && r.team === code && Number(r.season) === year);
}

/** The five who start for a team nobody coaches: the best five by overall. */
/**
 * The hero is one man on one team. History may have moved his real self to another club by the next season (it did for about one run in
 * four), but this run has not: his real row on any roster but his own is dropped, so he is not on both benches of one game.
 */
export const withoutPlayer = (cards, bref) => (bref ? (cards || []).filter((c) => c?.bref !== bref) : cards);

export const bestFive = (cards) => (Array.isArray(cards) ? cards.filter((c) => c && typeof c === "object" && c.id != null) : []).sort((a, b) => overall(b) - overall(a)).slice(0, 5).map((p) => p.id);

/** A game nobody plays by hand: the same three automatic coaching switches the player's own games run with. */
export function autoCoach(sim) {
  sim.autoOffense = true;
  sim.autoDefense = true;
  sim.autoRotation = true;
  return sim;
}
