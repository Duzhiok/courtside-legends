/**
 * The presentation gate (S3): while the 3D court is the screen, the play-by-play text and the scoreboard may not run ahead of the
 * action. GameSim emits a whole possession at once; the 3D court then plays it over a few seconds. Anything that SHOWS an event
 * (a feed line, the score, the clock, a sound) is `defer`red under that event's GameSim `seq` and released, in order, as the
 * presentation cursor reaches it.
 *
 * Pure bookkeeping: it never decides a game fact and never delays GameSim, a tactical command or a save. When it is off (2D mode)
 * `defer` runs the function at once, which is exactly today's behaviour.
 *
 * Bounded: more than `maxPending` waiting entries means something upstream stalled, so the oldest are shown rather than held.
 */
export function createUiGate(opts = {}) {
  const { maxPending: rawMaxPending = 120 } = opts || {};
  // Corrupt-input floor (B306): a non-finite maxPending (NaN/Infinity) made
  // every overflow comparison false, so the queue grew without bound and
  // nothing was ever force-shown. Fall back to the default bound; finite
  // values are untouched.
  const maxPending = Number.isFinite(rawMaxPending) ? rawMaxPending : 120;
  let on = false;
  const queue = []; // { seq, fn }, seq non-decreasing (GameSim emits in order)
  let forced = 0;

  const run = (entry) => {
    try {
      entry.fn();
    } catch (err) {
      console.error("[uiGate]", err);
    }
  };

  const release = (upToSeq) => {
    // A NaN cursor compared false against every seq, holding entries
    // forever (B306). A corrupt cursor shows everything held, in order —
    // nothing is ever lost, only shown (same rule as turning the gate off).
    if (Number.isNaN(upToSeq)) {
      flush();
      return;
    }
    while (queue.length && queue[0].seq <= upToSeq) run(queue.shift());
  };
  const flush = () => {
    while (queue.length) run(queue.shift());
  };

  return {
    get enabled() {
      return on;
    },
    /** Turning the gate off shows everything that was waiting: nothing is ever lost, only shown late. */
    setEnabled(next) {
      if (!next) flush();
      on = !!next;
    },
    /** Show `fn` now (gate off, or no seq to order it by) or when the cursor reaches `seq`. Returns true when it was held. */
    defer(seq, fn) {
      // A non-function fn threw synchronously with the gate off but was
      // swallowed by run()'s catch with it on (B306); ignore it either way.
      if (typeof fn !== "function") return false;
      if (!on || !Number.isInteger(seq)) {
        fn();
        return false;
      }
      queue.push({ seq, fn });
      if (queue.length > maxPending) {
        forced++;
        run(queue.shift());
      }
      return true;
    },
    /** The cursor has reached `upToSeq`: show every held entry up to and including it, in order. */
    release,
    flush,
    get pending() {
      return queue.length;
    },
    /** How many entries were force-shown because the queue overflowed (should stay 0). */
    get forced() {
      return forced;
    },
  };
}
