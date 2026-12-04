/**
 * Player game highlights (B183 / B3 first slice, design docs/implementation/player-highlights-design.md): after a game a player has one main story and up to two
 * secondary ones, kept for the last five team games, DNP included. INFORMATION ONLY: nothing here feeds back into play, trust, growth or the market.
 *
 * A highlight is `type + facts`, never a sentence: the view renders it per language, so switching language re-renders every old row. It is built on the
 * same classifier the form system already uses (formRating.js `gameType`, the one with the thresholds), so there is one opinion of a night's play, not two.
 * Only what a box score can prove has a type; "scored 14 in the fourth" and "the go-ahead three" need a counter the engine does not keep yet (second slice).
 *
 * Pure, and DERIVED: for a Reborn hero the per-game rows already exist (`seasonLog`), so a highlight is computed when it is read and nothing new is saved
 * (no save growth, idempotent by construction, and a log row from before the line was complete is shown as the line it has, never as a made-up zero).
 */
import { gameType, rateGame } from "./formRating.js";

export const HIGHLIGHT_GAMES = 5;
const NEEDS = ["stl", "blk", "tov", "fgm", "fga"];

/** Whether a log row carries the whole line the classifier reads (older rows lack steals, blocks, turnovers, field goals: unknown, not zero). */
export const hasFullLine = (row) => NEEDS.every((k) => Number.isFinite(row?.[k]));

/** Which numbers of the night to put in front of the type's name (facts first, never a grade). */
const FACTS = Object.freeze({
  all_round: ["pts", "reb", "ast"], scoring_hot: ["pts", "fg"], offense_only: ["pts", "fg"], efficient: ["pts", "fg"], volume_inefficient: ["pts", "fg"], cold: ["pts", "fg"],
  orchestrator: ["ast", "tov"], connector: ["ast", "tov"], sloppy: ["ast", "tov"], glass: ["reb"], rim: ["blk", "reb"], lockdown: ["stl"],
  defense_only: ["stl", "blk"], defensive_duty: ["stl", "blk"], steady: ["pts", "reb", "ast"], poor: ["pts", "fg"], limited: ["min"], dnp: [],
});
/** A second story, from the categories of the same rating: [rating key, threshold, id]. A type already told as the main story is not repeated. */
const SECONDARY = Object.freeze([["scoring", 4, "scoring"], ["playmaking", 4, "playmaking"], ["rebounding", 3, "glass"], ["rimProtection", 2, "rim"], ["perimeter", 3, "lockdown"]]);
const MAIN_COVERS = Object.freeze({ scoring_hot: "scoring", efficient: "scoring", all_round: "scoring", offense_only: "scoring", orchestrator: "playmaking", connector: "playmaking", glass: "glass", rim: "rim", lockdown: "lockdown" });
const QUIET = new Set(["steady", "limited", "dnp", "poor", "cold", "sloppy"]);

const factOf = (key, row) => (key === "fg" ? { k: "fg", v: `${row.fgm}/${row.fga}` } : { k: key, v: row[key] });

/**
 * One game's highlight from a box line (a `seasonLog` row) and the player's card.
 * @returns {{ gameId, game, opp, won, played, min, type, facts, secondary }} `type` is null when the row is too old to classify (facts are then the line it has).
 */
export function highlightOf(card, row) {
  const base = { gameId: row?.gameId ?? null, game: row?.game ?? null, opp: row?.opp ?? null, won: !!row?.won, min: Number(row?.min) || 0, played: Number(row?.min) > 0 };
  if (!row) return { ...base, type: null, facts: [], secondary: [] };
  if (!base.played) return { ...base, type: "dnp", facts: [], secondary: [] };
  if (!hasFullLine(row)) {
    const known = ["pts", "reb", "ast"].filter((k) => Number.isFinite(row[k]));
    return { ...base, type: null, facts: known.map((k) => factOf(k, row)), secondary: [] };
  }
  const r = rateGame(card, row);
  const type = gameType(r);
  const covered = MAIN_COVERS[type];
  const secondary = QUIET.has(type) ? [] : SECONDARY.filter(([key, min, id]) => r[key] >= min && id !== covered).map(([, , id]) => id).slice(0, 2);
  return { ...base, type, facts: FACTS[type].map((k) => factOf(k, row)), secondary };
}

/** The last `n` team games of a log, oldest first (DNP rows included: sitting is a game too). */
export const recentHighlights = (card, log, n = HIGHLIGHT_GAMES) => (log || []).slice(-n).map((row) => highlightOf(card, row));
