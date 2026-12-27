/**
 * "The best season card of this player" without scanning the whole library each time. The Hometown Legends block asks for ~100 players
 * while the home screen is drawn, and each ask used to walk all 23,000 cards (about a tenth of a second on a laptop, half a second
 * on a phone, right at start-up). The index is built once per library and rebuilt if the list is replaced or grows.
 * Same answer as the old loop: the highest `rate`, the earlier card winning a tie.
 *
 * Corrupt input reads as no card, never a fabricated one: a non-array / throwing library is empty (and a later real
 * library is picked up), entries without a non-empty string bref are skipped, and a rate that is not a finite number
 * (or throws) counts as -Infinity, so it can neither win nor block a real card.
 */
export function createBestCardIndex(getPlayers, rate) {
  let list = null;
  let size = -1;
  let byBref = new Map();
  const safeRate = (p) => {
    try {
      const r = rate(p);
      return Number.isFinite(r) ? r : -Infinity;
    } catch { return -Infinity; }
  };
  function build(next) {
    const built = new Map();
    for (const p of next) {
      let bref;
      try { bref = p && typeof p === "object" && !Array.isArray(p) ? p.bref : null; } catch { continue; }
      if (typeof bref !== "string" || !bref) continue;
      const best = built.get(bref);
      if (!best || safeRate(p) > safeRate(best)) built.set(bref, p);
    }
    list = next;
    size = next.length;
    byBref = built;
  }
  return (bref) => {
    let current;
    try { current = getPlayers(); } catch { return null; }
    if (!Array.isArray(current)) return null;
    // A Proxy library can throw on length/index reads mid-build; that is a
    // throwing library, so it reads as empty and the cache stays unpoisoned.
    try { if (current !== list || current.length !== size) build(current); } catch { return null; }
    return byBref.get(bref) ?? null;
  };
}
