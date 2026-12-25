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
  PG: ["SG", "SF", "PF", "C"],
  SG: ["PG", "SF", "PF", "C"],
  SF: ["SG", "PF", "PG", "C"],
  PF: ["C", "SF", "SG", "PG"],
  C: ["PF", "SF", "SG", "PG"],
});

/**
 * @param {object[]} starters  up to five cards
 * @param {(card: object) => string} posOf  the card's slot position (PG/SG/SF/PF/C)
 * @param {(card: object) => number} [strength]  higher keeps the natural spot when two starters claim it
 * @returns {{PG: object|null, SG: object|null, SF: object|null, PF: object|null, C: object|null}}
 */
export function assignCourtSlots(starters, posOf, strength = () => 0) {
  const placed = { PG: null, SG: null, SF: null, PF: null, C: null };
  const list = (Array.isArray(starters) ? starters : []).slice(0, SLOT_ORDER.length);
  // Corrupt callbacks degrade instead of throwing: no posOf means no natural spot (leftover
  // placement), a non-finite strength counts as 0 so the claim order stays deterministic.
  const pos = typeof posOf === "function" ? posOf : () => null;
  const str = (card) => {
    const v = typeof strength === "function" ? strength(card) : 0;
    return Number.isFinite(v) ? v : 0;
  };
  const leftovers = [];
  for (const card of [...list].sort((a, b) => str(b) - str(a))) {
    const slot = pos(card);
    // Only the five real slot names claim a spot: "__proto__"/"constructor" satisfy
    // `slot in placed` and would write onto placed's prototype/fields, swallowing the card.
    if (SLOT_ORDER.includes(slot) && !placed[slot]) placed[slot] = card;
    else leftovers.push(card);
  }
  for (const card of leftovers) {
    const slot = pos(card);
    const order = [...(SLOT_ORDER.includes(slot) ? NEAREST[slot] : []), ...SLOT_ORDER];
    const free = order.find((slot) => !placed[slot]);
    if (free) placed[free] = card;
  }
  return placed;
}
