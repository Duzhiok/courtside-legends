/**
 * Player search shared by the wishlist picker and the free 时空对决 sandbox.
 * Matches English name, Chinese alias (名册只有英文名，见 nameAliases.js), bref id
 * and nickname ("黑曼巴" → Kobe).
 * A 4-digit token is treated as a season filter: "乔丹 1991".
 */
import { CN_ALIASES } from "./nameAliases.js";
import { NICKNAMES } from "./nicknames.js";

const SEASON_MIN = 1946;
const SEASON_MAX = 2035;

function normalizeText(value) {
  return String(value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[\s.·'’-]+/g, "");
}

export function parseQuery(query) {
  const terms = [];
  let season = null;
  for (const token of String(query || "").trim().split(/\s+/).filter(Boolean)) {
    const year = Number(token);
    if (/^\d{4}$/.test(token) && year >= SEASON_MIN && year <= SEASON_MAX) season = year;
    else terms.push(normalizeText(token));
  }
  return { terms: terms.filter(Boolean), season };
}

// B248: the haystack is pure in (name, nameEn, bref) — aliases/nicknames are
// static maps keyed by bref — but it was rebuilt (string join + NFD normalize
// + two regex passes) for every one of the 23k cards on every keystroke
// (~32ms per query on a laptop, worse on a phone). Cache it per card object,
// keyed on a snapshot of its three inputs so an in-place rename still
// re-indexes instead of serving a stale haystack.
const haystackCache = new WeakMap();

function haystack(card) {
  const cached = haystackCache.get(card);
  if (cached && cached.name === card.name && cached.nameEn === card.nameEn && cached.bref === card.bref) {
    return cached.text;
  }
  const aliases = (CN_ALIASES[card.bref] || []).join("|");
  const text = normalizeText(`${card.name}|${card.nameEn}|${card.bref}|${NICKNAMES[card.bref] || ""}|${aliases}`);
  haystackCache.set(card, { name: card.name, nameEn: card.nameEn, bref: card.bref, text });
  return text;
}

/** True when one card matches a free-text query (every term, plus the season if given). */
export function matchesQuery(card, query) {
  const { terms, season } = parseQuery(query);
  if (!terms.length && season == null) return true;
  return (season == null || card.season === season) && terms.every((term) => haystack(card).includes(term));
}

/** Season cards matching every term (and the season, if given), best OVR first. */
export function searchCards(pool, query, { limit = 30, ovrOf }) {
  const { terms, season } = parseQuery(query);
  if (!terms.length && season == null) return [];
  // Decorate-sort: ovrOf (overall()) ran twice per comparison — a broad
  // query matching 16k cards paid ~170k overall() calls to rank them.
  // Score each match once; the comparator sees identical values and JS
  // sort is stable, so the order (ties included) is unchanged.
  return pool
    .filter((card) => (season == null || card.season === season) && terms.every((term) => haystack(card).includes(term)))
    .map((card) => ({ card, ovr: ovrOf(card) }))
    .sort((a, b) => b.ovr - a.ovr || b.card.season - a.card.season)
    .slice(0, limit)
    .map((entry) => entry.card);
}

/** One row per real person (for the wishlist), with their best card. */
export function searchPeople(pool, query, { limit = 8, ovrOf }) {
  const people = new Map();
  for (const card of searchCards(pool, query, { limit: Infinity, ovrOf })) {
    const entry = people.get(card.bref);
    if (entry) entry.count += 1;
    else people.set(card.bref, { bref: card.bref, name: card.name, best: card, count: 1 });
  }
  return [...people.values()].slice(0, limit);
}
