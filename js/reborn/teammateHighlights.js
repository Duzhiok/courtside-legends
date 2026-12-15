/**
 * B183 slice 6: Reborn teammates' last-five game highlights.
 *
 * Teammates have no persistent card in a Reborn run — their cards are rebuilt from the roster rows every game
 * (season.js `teamOf` / rosters.js `rosterCards`) — so, like the hosted league (slice 5), the rows live in the
 * mode's own state, keyed by person: `reborn.teammateHighlights = { [bref|id]: { name, nameEn, pos, rows } }`.
 * The hero is NOT in here: his last five are derived from `seasonLog` (slice 1) and stay that way.
 * INFORMATION ONLY: nothing here feeds form/recentGames, trust, growth, the market or any economy number,
 * and no collection card or base-library object is ever written (recording runs on copies, rows kept only).
 */
import { cleanHighlights, recordTeamHighlights } from "../engine/highlights.js";

const personKeyOf = (card) => card?.bref || card?.id || null;
const text = (v, n) => (typeof v === "string" && v ? v.slice(0, n) : null);

/** The stored map, cleaned: an old save without the field reads empty; corrupt entries/rows are dropped, never thrown on. */
export function cleanTeammateHighlights(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const out = {};
  for (const [key, entry] of Object.entries(value)) {
    if (!key || !entry || typeof entry !== "object" || Array.isArray(entry)) continue;
    const rows = cleanHighlights(entry.rows);
    if (!rows.length) continue;
    out[key.slice(0, 80)] = {
      name: text(entry.name, 60) || key.slice(0, 80),
      nameEn: text(entry.nameEn, 60) || text(entry.name, 60) || key.slice(0, 80),
      pos: text(entry.pos, 8),
      rows,
    };
  }
  return out;
}

export const teammateHighlightsOf = (reborn) => cleanTeammateHighlights(reborn?.teammateHighlights);

/**
 * Record one settled Reborn game for every teammate. Pure: returns a new map, mutates nothing passed in.
 * `cards` is the hero's full team roster tonight (absent men included — sitting is a team game too);
 * `roster` is the sim snapshot side (id + stats); a card missing from it, or with min 0, gets a DNP row
 * via the same `recordTeamHighlights` slices 2–5 use. Idempotent per gameId (appendHighlight dedupes).
 * Entries for men not on tonight's roster are kept (no silent delete; a returning teammate's history is
 * still there, exactly as hosted keeps a departed card's rows).
 */
export function recordTeammateHighlights(existing, { cards, roster, gameId, opp = null, won = false, heroId = null } = {}) {
  const map = cleanTeammateHighlights(existing);
  if (!gameId || !Array.isArray(cards)) return map;
  const seen = new Set();
  const copies = [];
  for (const card of cards) {
    const key = personKeyOf(card);
    if (!key || !card.id || card.id === heroId || seen.has(key)) continue;
    seen.add(key);
    // Copy before recording: the roster card itself is never written, only the copy's rows are kept.
    copies.push({ ...card, _personKey: key, highlights: map[key]?.rows || [] });
  }
  recordTeamHighlights(copies, roster, { gameId, opp, won });
  for (const copy of copies) {
    const rows = cleanHighlights(copy.highlights);
    if (!rows.length) continue;
    map[copy._personKey] = {
      name: text(copy.name, 60) || copy._personKey,
      nameEn: text(copy.nameEn, 60) || text(copy.name, 60) || copy._personKey,
      pos: text(copy.pos, 8),
      rows,
    };
  }
  return map;
}
