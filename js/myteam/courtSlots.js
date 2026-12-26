/**
 * Starting-five court layout (pure). Positions are looked up by NAME, never by array index: the old court listed its
 * spots as [C, PF, SF, SG, PG] but filled them from a PG→C sorted list, so the point guard stood under the rim.
 *
 * Coordinates are percentages of the court box, basket at the TOP (C under the rim, forwards on the elbows, guards
 * out by the arc). The same table drives desktop and phone; only the box height changes (see myTeamClubhouse.css).
 */
export const SLOT_ORDER = Object.freeze(["PG", "SG", "SF", "PF", "C"]);

export const COURT_SLOTS = Object.freeze({
  C: Object.freeze({ left: 50, top: 15 }),
  PF: Object.freeze({ left: 26, top: 46 }),
  SF: Object.freeze({ left: 74, top: 46 }),
  PG: Object.freeze({ left: 22, top: 82 }),
  SG: Object.freeze({ left: 78, top: 82 }),
});

/** Where a starter goes when his own spot is already taken: the closest positions first. */
const NEAREST = Object.freeze({
  PG: Object.freeze(["SG", "SF", "PF", "C"]),
  SG: Object.freeze(["PG", "SF", "PF", "C"]),
  SF: Object.freeze(["SG", "PF", "PG", "C"]),
  PF: Object.freeze(["C", "SF", "SG", "PG"]),
  C: Object.freeze(["PF", "SF", "SG", "PG"]),
});

/**
 * @param {object[]} starters  up to five cards
 * @param {(card: object) => string} posOf  the card's slot position (PG/SG/SF/PF/C)
 * @param {(card: object) => number} [strength]  higher keeps the natural spot when two starters claim it
 * @returns {{PG: object|null, SG: object|null, SF: object|null, PF: object|null, C: object|null}}
 */
export function assignCourtSlots(starters, posOf, strength = () => 0) {
  const placed = { PG: null, SG: null, SF: null, PF: null, C: null };
  let raw = [];
  try {
    raw = Array.isArray(starters) ? starters.slice(0, 64) : [];
  } catch {
    raw = []; // a throwing Proxy list is no list
  }
  // Only real card objects, each at most once: null/falsy entries were
  // "placed" then silently overwritten, and the same card filled two slots.
  const list = [...new Set(raw.filter((card) => !!card && (typeof card === "object" || typeof card === "function")))]
    .slice(0, SLOT_ORDER.length);
  // Corrupt callbacks degrade instead of throwing: no posOf means no natural spot (leftover
  // placement), a non-finite strength counts as 0 so the claim order stays deterministic.
  // Each callback is asked once per card, so an inconsistent one cannot move a
  // card between the claim pass and the leftover pass.
  const posOfCard = new Map();
  const strengthOfCard = new Map();
  for (const card of list) {
    let slot = null;
    try {
      slot = typeof posOf === "function" ? posOf(card) : null;
    } catch {
      slot = null;
    }
    posOfCard.set(card, SLOT_ORDER.includes(slot) ? slot : null);
    let value = 0;
    try {
      value = typeof strength === "function" ? strength(card) : 0;
    } catch {
      value = 0;
    }
    strengthOfCard.set(card, Number.isFinite(value) ? value : 0);
  }
  const leftovers = [];
  for (const card of [...list].sort((a, b) => strengthOfCard.get(b) - strengthOfCard.get(a))) {
    const slot = posOfCard.get(card);
    // Only the five real slot names claim a spot: "__proto__"/"constructor" satisfy
    // `slot in placed` and would write onto placed's prototype/fields, swallowing the card.
    if (slot && !placed[slot]) placed[slot] = card;
    else leftovers.push(card);
  }
  for (const card of leftovers) {
    const slot = posOfCard.get(card);
    const order = [...(slot ? NEAREST[slot] : []), ...SLOT_ORDER];
    const free = order.find((name) => !placed[name]);
    if (free) placed[free] = card;
  }
  return placed;
}
