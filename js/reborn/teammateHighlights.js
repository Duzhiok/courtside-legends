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

// Corrupt-input guards (B433): identity is a real non-empty string only (a coerced bref/id must not
// fabricate a person), field reads are isolated (throwing getters skip one entry/card, never the
// whole map), scans are capped, and "__proto__" is stored as own data, never as the prototype.
const isRecord = (v) => !!v && typeof v === "object" && !Array.isArray(v);
const get = (o, k) => { try { return o?.[k]; } catch { return undefined; } };
const str = (v) => (typeof v === "string" && v ? v : null);
const setOwn = (o, k, v) => {
  if (k === "__proto__") Object.defineProperty(o, k, { value: v, enumerable: true, writable: true, configurable: true });
  else o[k] = v;
};
const personKeyOf = (card) => str(get(card, "bref")) || str(get(card, "id"));
const text = (v, n) => (typeof v === "string" && v ? v.slice(0, n) : null);

/** The stored map, cleaned: an old save without the field reads empty; corrupt entries/rows are dropped, never thrown on. */
export function cleanTeammateHighlights(value) {
  if (!isRecord(value)) return {};
  let keys;
  try { keys = Object.keys(value); } catch { return {}; }
  const out = {};
  for (const key of keys.slice(0, 1024)) {
    const entry = get(value, key);
    if (!key || !isRecord(entry)) continue;
    let rows;
    try { rows = cleanHighlights(get(entry, "rows")); } catch { continue; }
    if (!rows.length) continue;
    const short = key.slice(0, 80);
    if (Object.hasOwn(out, short)) continue; // truncation clash: keep the first, never silently overwrite
    setOwn(out, short, {
      name: text(get(entry, "name"), 60) || short,
      nameEn: text(get(entry, "nameEn"), 60) || text(get(entry, "name"), 60) || short,
      pos: text(get(entry, "pos"), 8),
      rows,
    });
  }
  return out;
}

export const teammateHighlightsOf = (reborn) => cleanTeammateHighlights(get(reborn, "teammateHighlights"));

/**
 * Record one settled Reborn game for every teammate. Pure: returns a new map, mutates nothing passed in.
 * `cards` is the hero's full team roster tonight (absent men included — sitting is a team game too);
 * `roster` is the sim snapshot side (id + stats); a card missing from it, or with min 0, gets a DNP row
 * via the same `recordTeamHighlights` slices 2–5 use. Idempotent per gameId (appendHighlight dedupes).
 * Entries for men not on tonight's roster are kept (no silent delete; a returning teammate's history is
 * still there, exactly as hosted keeps a departed card's rows).
 */
export function recordTeammateHighlights(existing, opts = {}) {
  const map = cleanTeammateHighlights(existing);
  const o = isRecord(opts) ? opts : {};
  const cards = get(o, "cards"), gameId = str(get(o, "gameId")), heroId = get(o, "heroId");
  if (!gameId || !Array.isArray(cards)) return map;
  const seen = new Set();
  const copies = [];
  let scan = 0;
  try { scan = Math.min(cards.length, 128); } catch { return map; }
  for (let i = 0; i < scan; i++) {
    let card;
    try { card = cards[i]; } catch { continue; }
    if (!isRecord(card)) continue;
    const key = personKeyOf(card);
    const id = str(get(card, "id"));
    if (!key || !id || id === heroId || seen.has(key)) continue;
    seen.add(key);
    // Copy before recording: the roster card itself is never written, only the copy's rows are kept.
    try {
      copies.push({ ...card, _personKey: key, highlights: Object.hasOwn(map, key) ? map[key].rows : [] });
    } catch { /* a card with a throwing field is skipped, the rest still record */ }
  }
  const roster = get(o, "roster");
  recordTeamHighlights(copies, Array.isArray(roster) ? roster.slice(0, 256) : [], {
    gameId, opp: str(get(o, "opp")), won: get(o, "won") === true,
  });
  for (const copy of copies) {
    let rows;
    try { rows = cleanHighlights(copy.highlights); } catch { continue; }
    if (!rows.length) continue;
    setOwn(map, copy._personKey, {
      name: text(copy.name, 60) || copy._personKey,
      nameEn: text(copy.nameEn, 60) || text(copy.name, 60) || copy._personKey,
      pos: text(copy.pos, 8),
      rows,
    });
  }
  return map;
}
