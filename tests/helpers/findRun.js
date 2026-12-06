/**
 * Find a real run by what it IS, not by a seed that happens to (B214). A test of a business rule needs a run with the right PREMISE (a title with him on court, a
 * bench player who earns three fragments); a hard-coded seed only works until the next GameSim recalibration, and re-picking it was a manual search of hundreds.
 *
 *   findRun("name", { hint, seedOf, play, accept })   try `hint` first (one run), and if the engine moved on, scan seedOf(1), seedOf(2), ... for the first `accept` takes.
 *
 * The hint is only a speed-up. Found once per name per test file (the tests that share a premise share the run: read it, never mutate it, clone first).
 * A premise too rare to scan for takes `{ scan: false }` and gets `null` when the hint has drifted, so the caller skips its real-flow test out loud and keeps testing the rule on a fixture.
 */
const DEFAULT_BUDGET = 150; // a run is seconds, so this is minutes at the worst; a premise that rare is a rare-event fixture, not a seed search
const found = new Map();

/**
 * @param {string} name   memo key, one per premise in a file
 * @param {{ hint?: string, seedOf: (n: number) => string, play: (seed: string) => Promise<object>, accept: (run: object) => boolean, scan?: boolean, budget?: number }} o
 * @returns {Promise<object|null>} the run, or `null` when `scan` is false and the hint no longer fits. Throws, saying how many were tried, when the scan finds nothing.
 */
export function findRun(name, { hint, seedOf, play, accept, scan = true, budget = DEFAULT_BUDGET }) {
  if (!found.has(name)) {
    found.set(name, (async () => {
      if (hint) {
        const first = await play(hint);
        if (accept(first)) return first;
      }
      if (!scan) return null;
      for (let n = 1; n <= budget; n += 1) {
        const seed = seedOf(n);
        if (seed === hint) continue;
        const candidate = await play(seed);
        if (accept(candidate)) {
          if (hint) process.stderr.write(`[findRun] "${name}": hint ${hint} no longer fits after a GameSim change; ${seed} is the first that does (update the hint to save the scan)\n`);
          return candidate;
        }
      }
      throw new Error(`no "${name}" run in ${seedOf(1)}..${seedOf(budget)}: the premise may be too rare to scan for, or the engine changed what it means`);
    })());
  }
  return found.get(name);
}
