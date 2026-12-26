/**
 * Runs `prewarm` (building the AudioContext, see audioManager.prewarm) in a QUIET moment after boot, so the player's first tap does not
 * pay the 0.5-1 s audio-device start-up. The build itself is one synchronous 0.5 s block that cannot be split, so WHEN it runs matters:
 * not while the page is still starting, and not while the player is tapping around. It waits until `minAgeMs` after it was asked for (the app has finished starting; the other deferred start-up work runs first) and no
 * input has happened for `quietMs`, looking again every `pollMs`. If the player never goes quiet for `giveUpMs` it does not run at all:
 * a player who is busy has already tapped, and that tap builds the context (the old behaviour), so nothing is lost.
 * Pure: the clock, the timer and the input record are injected, so it is unit tested without a browser.
 */
const INPUT_EVENTS = ["pointerdown", "keydown", "touchstart", "wheel"];
let lastInputAt = 0;
let listening = false;
// Corrupt-input guards (B419): injected clock/timer/input/done and timings are
// only trusted at their real types; anything else falls back to the defaults
// below (or, for a corrupt clock, to not building at all) instead of coercing
// a fabricated quiet moment or polling forever.
const finite = (v) => (typeof v === "number" && Number.isFinite(v) ? v : null);
const timing = (v, dflt, positive = false) => { const n = finite(v); return n !== null && (positive ? n > 0 : n >= 0) ? n : dflt; };
const read = (fn, dflt) => { try { return fn(); } catch { return dflt; } };
function defaultNow() {
  const t = read(() => globalThis.performance?.now?.(), null);
  return finite(t) ?? Date.now();
}
function listenForInput() {
  if (listening || typeof globalThis.addEventListener !== "function") return;
  listening = true;
  const mark = () => { lastInputAt = defaultNow(); };
  for (const type of INPUT_EVENTS) read(() => globalThis.addEventListener(type, mark, { capture: true, passive: true }), null);
}

export function prewarmWhenIdle(prewarm, opts = {}) {
  if (typeof prewarm !== "function") return;
  const o = opts && typeof opts === "object" ? opts : {};
  const opt = (key) => read(() => o[key], undefined);
  const nowOpt = opt("now"), waitOpt = opt("wait"), lastOpt = opt("lastInput"), doneOpt = opt("done");
  const nowFn = typeof nowOpt === "function" ? nowOpt : defaultNow;
  const waitFn = typeof waitOpt === "function" ? waitOpt : (fn, ms) => setTimeout(fn, ms);
  const lastFn = typeof lastOpt === "function" ? lastOpt : () => lastInputAt;
  const doneFn = typeof doneOpt === "function" ? doneOpt : () => false;
  const minAgeMs = timing(opt("minAgeMs"), 2500);
  const quietMs = timing(opt("quietMs"), 1500);
  const pollMs = timing(opt("pollMs"), 700, true);
  const giveUpMs = timing(opt("giveUpMs"), 30000);
  listenForInput();
  const started = finite(read(nowFn, null));
  if (started === null) return; // a corrupt clock fabricates no quiet moment
  const schedule = (fn) => read(() => waitFn(fn, pollMs), null);
  const check = () => {
    if (read(doneFn, false) === true) return;
    const t = finite(read(nowFn, null));
    if (t === null || t - started > giveUpMs) return;
    const last = finite(read(lastFn, null)) ?? t; // unreadable input record = just tapped: not quiet, giveUp still bounds polling
    const quiet = t - started >= minAgeMs && t - last >= quietMs; // counted from the request (= boot finished), not from page load: a slow phone's boot is long
    if (!quiet) { schedule(check); return; }
    read(prewarm, null);
  };
  schedule(check);
}
