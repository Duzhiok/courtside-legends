/**
 * Reborn <-> unified promise engine adapter.
 *
 * Relationship promises ("play me 20 mpg for 5 games", "start me", "re-sign me
 * by 1997") are about the Reborn player, and the only honest evidence for
 * them is what that run really recorded: the season log (minutes, whether he
 * started), the timeline's contract events, and trade records. promiseEvidence.js
 * turns those into stable-id evidence records; this module judges each promise
 * over its own window, settles what is due through the promise engine's
 * stores, and moves the player's coach trust by exactly the settled effects.
 *
 * Nothing is guessed: a game saved without a `started` flag cannot break a
 * start promise, and a trade/contract promise only resolves on a real event
 * or once the deadline season has passed.
 */
import { markTrustEffectsApplied, pendingTrustEffects, personById } from "../career/careerRelationships.js";
import { settleGamePromises } from "../career/promiseEngine.js";
import { collectEvidence, evidenceWindow } from "./promiseEvidence.js";
import { roleForTrust } from "./trust.js";

/** Promise kinds a Reborn run can settle from its own record. */

// B362: finite numbers only (Math.round coerced "80"/true/[80] and passed NaN
// through as NaN trust). Overflow from huge finite deltas still clamps by
// sign; anything else corrupt reads as the floor 0, as in trust.js (B361).
const clampTrust = (v) => (Number.isFinite(v)
  ? Math.max(0, Math.min(100, Math.round(v)))
  : v === Infinity ? 100 : 0);

/**
 * (promise) => the Reborn player's evidence snapshot over that promise's own window.
 * Promises live on the ACCOUNT, but this run's games are only evidence for promises made to THIS run's
 * player: when both brefs are known and differ, the promise gets an empty snapshot (stays open) instead
 * of being judged, and its relationship moved, by someone else's season. Same rule as the trust effects.
 */
export function rebornPromiseWindow(reborn, { account = null } = {}) {
  const window = evidenceWindow(collectEvidence(reborn, account), reborn);
  const bref = reborn?.identity?.bref || null;
  return (promise) => {
    const target = account ? personById(account, promise?.targetId)?.bref || null : null;
    if (bref && target && target !== bref) return { game: null, season: null };
    return window(promise);
  };
}

/**
 * Settle the account's due relationship promises against the Reborn run and
 * apply their trust effects once. Returns { reborn, settled, account }; the
 * input reborn is not mutated. Effects aimed at someone else's player (a
 * targetBref that is not this run's) are marked applied without moving trust.
 */
export function settleRebornPromises(account, reborn) {
  if (!account || !reborn?.player) return { reborn, settled: [], account };
  // The ONE settlement entry (no inbox in a Reborn run, only relationship promises).
  const { settled } = settleGamePromises({
    inbox: null,
    account,
    relationshipState: rebornPromiseWindow(reborn, { account }),
  });
  if (!settled.length) return { reborn, settled: [], account };

  const pending = pendingTrustEffects(account);
  const bref = reborn.identity?.bref || null;
  const applicable = pending.filter((e) => Number.isFinite(e.trustDelta) && (!e.targetBref || !bref || e.targetBref === bref));
  let next = reborn;
  if (applicable.length) {
    next = structuredClone(reborn);
    const before = Number.isFinite(next.player.coachTrust) ? next.player.coachTrust : 25;
    next.player.coachTrust = clampTrust(before + applicable.reduce((s, e) => s + e.trustDelta, 0));
    next.player.rotationRole = roleForTrust(next.player.coachTrust);
  }
  markTrustEffectsApplied(account, pending.map((e) => e.promiseId));
  return { reborn: next, settled, account };
}
