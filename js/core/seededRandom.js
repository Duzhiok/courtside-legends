/**
 * Tiny deterministic RNG helpers shared by card rolls, banners and tests.
 * Pure functions only — no Math.random inside, callers inject randomness.
 */

/** FNV-1a 32-bit string hash → unsigned int seed. */
export function hashSeed(str) {
  let h = 2166136261;
  const text = String(str);
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** mulberry32: returns a () => [0, 1) stream for the given seed. */
export function seededStream(seed) {
  // A string seed used to become `"..." >>> 0` === 0: every game "seeded" with a label was the SAME game (found in AS5, when two measurements gave identical numbers). Hash it instead.
  let a = (typeof seed === "string" ? hashSeed(seed) : seed) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function clamp(n, lo, hi) {
  return Math.max(lo, Math.min(hi, n));
}

/**
 * 0–99 integer clamp (rounds first): the shared version of the one-liner that used to be
 * copy-pasted into js/myteam/coachDrivenAnalysis.js, counterStrategy.js and opponentScouting.js
 * (A-P2-15). Distinct from clamp() above (arbitrary bounds, no rounding) and from
 * js/ui/timeTravel/format.js's clampPct (arbitrary bounds, Number() coercion, default 0).
 */
export const clamp99 = (x) => Math.max(0, Math.min(99, Math.round(x)));

/**
 * Fisher-Yates shuffle, returning a new array (never mutates `arr`). Defaults to Math.random for
 * call sites that don't care about determinism, but accepts an injected rng (e.g. a seededStream)
 * for reproducible tests -- this used to be copy-pasted identically into five different files
 * (app.js, draft.js, seasonDraft.js, season.js, careerBracket.js); one copy here, please.
 */
export function shuffle(arr, rng = Math.random) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    // Clamp the swap index into [0, i]: a conforming rng returns [0, 1) and
    // the clamp is the identity there, but an injected source returning
    // exactly 1 / a negative / Infinity / NaN used to swap with an
    // out-of-bounds slot — writing undefined in, dropping an element and
    // growing the array with stray properties (B295).
    const j = Math.min(i, Math.max(0, Math.floor(rng() * (i + 1)) || 0));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
