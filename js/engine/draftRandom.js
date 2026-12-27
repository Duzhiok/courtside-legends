// The draft's own seeded randomness (moved verbatim out of leagueDraft.js for B236, so the prospect generator shares it):
// every draft order, tie-break and generated prospect depends on these exact bits; changing them re-rolls every saved Career's future drafts.

export function hash32(value) {
  let hash = 2166136261;
  // Only a real string (or finite number) is a seed: a coerced object/array/null would impersonate the
  // seed its toString spells, and a throwing toString would crash the draft. Corrupt seeds hash as "".
  const text = typeof value === "string" ? value : Number.isFinite(value) ? String(value) : "";
  for (let index = 0; index < text.length; index++) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

export function seededRandom(seed) {
  let state = hash32(seed);
  return () => {
    state += 0x6d2b79f5;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

export function randomInt(rng, minimum, maximum) {
  // Corrupt bounds/rng never fabricate a roll: no safe-integer minimum is 0, no usable maximum is the
  // minimum itself, and a missing/throwing/non-finite roll reads as 0 (the range floor). B453:
  // fractional/unsafe bounds used to return a non-integer "roll" (48.5..78.5 -> 78.5, 0..1e308 -> 5e307).
  if (!Number.isSafeInteger(minimum)) return 0;
  if (!Number.isSafeInteger(maximum) || maximum < minimum) return minimum;
  let roll = 0;
  try { roll = typeof rng === "function" ? rng() : 0; } catch { roll = 0; }
  if (!Number.isFinite(roll) || roll < 0) roll = 0;
  return Math.min(maximum, minimum + Math.floor(roll * (maximum - minimum + 1)));
}
