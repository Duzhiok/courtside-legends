/**
 * Player game highlights (B183 / B3 first slice, design docs/implementation/player-highlights-design.md): after a game a player has one main story and up to two
 * secondary ones, kept for the last five team games, DNP included. INFORMATION ONLY: nothing here feeds back into play, trust, growth or the market.
 *
 * A highlight is `type + facts`, never a sentence: the view renders it per language, so switching language re-renders every old row. It is built on the
 * same classifier the form system already uses (formRating.js `gameType`, the one with the thresholds), so there is one opinion of a night's play, not two.
 * Only what a box score can prove has a type; "scored 14 in the fourth" and "the go-ahead three" need a counter the engine does not keep yet (second slice).
 *
 * Pure, and DERIVED where the rows already exist: for a Reborn hero the per-game rows are in `seasonLog`, so a highlight is computed when it is read and
 * nothing new is saved (idempotent by construction, and a log row from before the line was complete is shown as the line it has, never as a made-up zero).
 * Where no per-game row is kept (slice 2: a My Team season roster), the same `type + facts` row is stored on the player's season/save copy instead —
 * see `appendHighlight` / `recordTeamHighlights` below. Either way the classifier and the row shape are the one above.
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

/**
 * Stored highlights (B183 slice 2, My Team first): players whose per-game rows are NOT kept anywhere (a My Team
 * season roster) carry their last five rows on their season/save copy of the card — never on the shared base
 * player library, and never in `recentGames` (that is the form system's input; this is information only).
 * A stored row is exactly what `highlightOf` returns: `type + facts`, no prose, so a language switch re-renders it.
 */
const STORED_TYPES = new Set(Object.keys(FACTS));
const SECONDARY_IDS = new Set(SECONDARY.map(([, , id]) => id));
const FACT_KEYS = new Set(["pts", "reb", "ast", "stl", "blk", "tov", "fg", "min"]);

/** One stored row, rebuilt from known fields only — or null when it is corrupt/foreign (dropped, never thrown on). */
function cleanHighlightRow(row) {
  if (!row || typeof row !== "object" || Array.isArray(row)) return null;
  const gameId = typeof row.gameId === "string" && row.gameId ? row.gameId.slice(0, 80)
    : Number.isFinite(row.gameId) ? String(row.gameId) : null;
  if (!gameId || !STORED_TYPES.has(row.type)) return null;
  const min = Number(row.min);
  if (!Number.isFinite(min) || min < 0) return null;
  const played = min > 0;
  if (played === (row.type === "dnp")) return null; // a DNP row has no minutes; a played row is never "dnp"
  if (!Array.isArray(row.facts) || row.facts.length > 3) return null;
  const facts = [];
  for (const f of row.facts) {
    if (!f || !FACT_KEYS.has(f.k)) return null;
    if (f.k === "fg") {
      if (typeof f.v !== "string" || !/^\d{1,3}\/\d{1,3}$/.test(f.v)) return null;
    } else if (!Number.isFinite(f.v) || f.v < 0 || f.v > 200) return null;
    facts.push({ k: f.k, v: f.v });
  }
  const secondary = Array.isArray(row.secondary)
    ? [...new Set(row.secondary.filter((id) => SECONDARY_IDS.has(id)))].slice(0, 2)
    : [];
  return {
    gameId,
    opp: typeof row.opp === "string" && row.opp ? row.opp.slice(0, 40) : null,
    won: !!row.won,
    played,
    min,
    type: row.type,
    facts: played ? facts : [],
    secondary: played ? secondary : [],
  };
}

/** The stored last-five of a card (or a raw value): old saves without the field read as empty; corrupt rows are dropped. */
export function cleanHighlights(value) {
  const rows = Array.isArray(value) ? value : value?.highlights;
  if (!Array.isArray(rows)) return [];
  const seen = new Set();
  const out = [];
  for (const row of rows) {
    const clean = cleanHighlightRow(row);
    if (!clean || seen.has(clean.gameId)) continue;
    seen.add(clean.gameId);
    out.push(clean);
  }
  return out.slice(-HIGHLIGHT_GAMES);
}

/**
 * Append one game's highlight row, keeping the last five. Pure: returns a new array, mutates nothing.
 * Idempotent per gameId — re-settling the same game (reload, double click) does not duplicate or replace the row.
 */
export function appendHighlight(existing, row) {
  const rows = cleanHighlights(existing);
  const clean = cleanHighlightRow(row);
  if (!clean || rows.some((r) => r.gameId === clean.gameId)) return rows;
  return [...rows, clean].slice(-HIGHLIGHT_GAMES);
}

/**
 * Record one settled team game onto the season/save copies in `players` (the ONLY mutation here: each player's
 * own `highlights`). `roster` is the sim snapshot side (id + stats); a player missing from it, or with min 0,
 * gets a DNP row — sitting is a team game too. Touches nothing else: not `recentGames`, form, market or growth.
 * @returns how many players got a new row (0 when this gameId was already recorded for everyone).
 */
export function recordTeamHighlights(players, roster, { gameId, opp = null, won = false } = {}) {
  if (!Array.isArray(players) || !gameId) return 0;
  const byId = new Map((roster || []).map((p) => [p?.id, p]));
  let added = 0;
  for (const player of players) {
    if (!player?.id) continue;
    const stats = byId.get(player.id)?.stats || {};
    const had = cleanHighlights(player).some((r) => r.gameId === String(gameId));
    player.highlights = appendHighlight(player.highlights, highlightOf(player, { ...stats, gameId, opp, won }));
    if (!had && player.highlights.some((r) => r.gameId === String(gameId))) added += 1;
  }
  return added;
}

/**
 * The counter block a managed Career GM season carries so its settled games get stable ids (B183 slice 4). Same shape as the
 * My Team block (`seasonId` + `highlightsSeq`) on purpose: one settlement point reads either. A season WITHOUT this block
 * (a plain season, an old save) records nothing, exactly as before.
 */
export function newGameMemory() {
  return { seasonId: `gm-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, highlightsSeq: 0 };
}

/** The block that keeps this season's highlight counter: My Team's own, else a Career GM's `gameMemory`, else none. */
export const gameMemoryOf = (st) => st?.myTeam || (typeof st?.gameMemory?.seasonId === "string" && st.gameMemory.seasonId ? st.gameMemory : null);
