/**
 * M2a: one-time onboarding tips ("seen it once, never again").
 *
 * Storage is injected so tests don't need a browser. A missing key means "not seen yet". If the
 * storage throws (private mode, quota, disabled), dismissing still sticks for the rest of this page
 * session through the in-memory set -- the tip must never nag on every game just because
 * localStorage is unavailable.
 */

export const PLAY_NOW_TIP_KEY = "cls_tip_play_now_v1";

const seenThisSession = new Set();

// B409: only a non-empty string key identifies a tip. A corrupt key (42, null, an
// object with a toString) must not coerce into a real tip's storage slot or write
// junk keys ("null", "[object Object]") -- and a tip that can never be dismissed
// by name must not nag, so it does not show.
const isTipKey = (key) => typeof key === "string" && key.length > 0;

export function shouldShowTip(storage, key) {
  if (!isTipKey(key)) return false;
  if (seenThisSession.has(key)) return false;
  try {
    return storage?.getItem(key) !== "seen";
  } catch {
    return true;
  }
}

export function markTipSeen(storage, key) {
  if (!isTipKey(key)) return;
  seenThisSession.add(key);
  try {
    storage?.setItem(key, "seen");
  } catch {
    // Storage refused; the session set above still keeps the tip dismissed until reload.
  }
}

/** Test hook: forget the in-memory dismissals. */
export function resetTipSession() {
  seenThisSession.clear();
}
