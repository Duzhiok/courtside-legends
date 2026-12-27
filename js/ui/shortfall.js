/**
 * The button copy when you can't afford something.
 *
 * "差钱 ¤447" used to just repeat the full price — the exact number you'd see printed right
 * next to it as the cost. That's not telling you anything: 差钱 = "short on cash", and the one
 * thing worth adding is HOW MUCH short. So: price - gold you have, never below 0.
 */
export function shortfall(price, gold) {
  // Corrupt amounts fabricate nothing: a non-finite / non-number price reads as 0, and gold falls back to the
  // existing missing-gold 0 (negative gold never inflates the shortfall past the price). B455: a price past
  // safe-integer precision (1e21) is likewise corrupt — it printed a scientific-notation coin amount; gold
  // only matters up to the price, so it saturates there instead of fabricating affordability arithmetic.
  const rounded = Number.isFinite(price) ? Math.round(price) : 0;
  const p = Number.isSafeInteger(rounded) ? rounded : 0;
  const g = Number.isFinite(gold) ? Math.max(0, Math.round(gold)) : 0;
  return Math.max(0, p - Math.min(g, Math.max(p, 0)));
}

export function shortfallLabel(price, gold) {
  return `差钱 ¤${shortfall(price, gold)}`;
}
