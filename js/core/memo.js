// Memoize a pure single-argument lookup whose answer repeats across a
// player's season rows (one player spans ~5 rows) but is recomputed per row
// today: signature-name regex scans, photo lookups, name-based bumps.
// The key function must identify the input fully; the tables these lookups
// read are module constants that never change at runtime, so entries never
// go stale. Distinct keys are bounded by distinct players (~4,400), so no
// eviction is needed. Array and plain-object results are copied on store
// and on return, so a caller mutating its copy can never corrupt the cache
// (nested values inside them are still shared; current callers return only
// primitives and flat arrays).

function copyResult(value) {
  if (Array.isArray(value)) return [...value];
  if (value !== null && typeof value === "object") {
    const proto = Object.getPrototypeOf(value);
    if (proto === Object.prototype || proto === null) {
      return Object.assign(Object.create(proto), value);
    }
  }
  return value;
}

export function memoize(fn, keyFn) {
  const cache = new Map();
  return (arg) => {
    const key = keyFn(arg);
    if (cache.has(key)) return copyResult(cache.get(key));
    const value = fn(arg);
    cache.set(key, copyResult(value));
    return copyResult(value);
  };
}
