/** Distinct ordered picks of `k` items from `pool` (by index, so duplicate jobs like two "spacer" slots are fine). */
export function* permutations(pool, k) {
  const list = Array.isArray(pool) ? pool : []; // a corrupt (null) pool has no picks, never throws
  const n = list.length;
  const used = new Array(n).fill(false);
  const cur = [];
  function* go() {
    if (cur.length === k) { yield cur.map((i) => list[i]); return; }
    const seen = new Set();
    for (let i = 0; i < n; i++) {
      if (used[i] || seen.has(list[i])) continue; // skip equal jobs at this depth: same result, 24x fewer branches
      seen.add(list[i]);
      used[i] = true;
      cur.push(i);
      yield* go();
      cur.pop();
      used[i] = false;
    }
  }
  yield* go();
}

const listCache = new Map();
// Real pools are a handful of job lists; the cap only stops a corrupt caller from growing the
// cache without bound — clearing just means the next call rebuilds its list.
const LIST_CACHE_MAX = 64;
/**
 * The same picks as `permutations`, as a list that is built once per (pool, k) and shared: a system's job list is the same for every
 * lineup that is scored (792 per opponent panel), and re-running the generator for each was a third of the role-assignment time.
 * Callers must not edit the returned arrays.
 */
export function permutationList(pool, k) {
  const list = Array.isArray(pool) ? pool : [];
  // Type-tagged JSON key: join("|") collided ["a|b"] with ["a","b"] and returned the wrong list.
  const key = JSON.stringify([k, list.map((x) => [typeof x, String(x)])]);
  let picks = listCache.get(key);
  if (!picks) {
    if (listCache.size >= LIST_CACHE_MAX) listCache.clear();
    listCache.set(key, (picks = [...permutations(list, k)]));
  }
  return picks;
}
