/**
 * One free, permanent starter coach per account (Team Intelligence v3 / P0). Reuses the existing coach-card collection
 * (`account.coachIds` / `account.coachId`) — no parallel ownership store.
 *
 * Idempotent and stable: an account that already owns a coach is never touched, and the pick is a deterministic function
 * of the account id, so a refresh, a crash between pick and save, or two tabs can never reroll it.
 * Onboarding still lets a NEW player pick from starter offers; this only fills the gap for accounts that have no coach.
 */
import { COACHES, isStarterCoach } from "../data/coaches.js";

function hash(str) {
  let h = 2166136261;
  for (const ch of String(str)) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

// Only a coach id that resolves to a real coach card counts as owning one. Corrupted ownership
// (coachIds: "kerr-2016-gsw" / [null] / ["no-such-coach"], or an unknown coachId) used to count
// as "has a coach" by truthiness/length while resolveCoach(coachId) returned null, so the panel
// stayed blank and no starter coach was ever granted (B290).
const KNOWN_COACH_IDS = new Set(COACHES.map((c) => c?.id).filter(Boolean));
const hasAnyCoach = (account) =>
  KNOWN_COACH_IDS.has(account?.coachId) ||
  (Array.isArray(account?.coachIds) && account.coachIds.some((id) => KNOWN_COACH_IDS.has(id)));

// A failed save (quota) must not crash the panel render this runs inside (B294).
// The in-memory grant/heal stands for the session and re-applies identically on
// next load (deterministic pick / same owned coach), so nothing is lost.
function trySave(save, account) {
  try { save(account); } catch { /* re-applied next load */ }
}

/** @returns {{account, granted: string|null}} granted = coach id when this call handed one out. Mutates + returns `account`. */
export function ensureStarterCoach(account, save = () => {}) {
  // Arrays are not accounts, and a frozen account cannot hold a grant/heal:
  // assigning used to throw through the panel render, and reporting a grant
  // that was never stored would fabricate ownership. Reject with the
  // existing no-grant shape (B370).
  if (!account || typeof account !== "object" || Array.isArray(account) || Object.isFrozen(account)) {
    return { account, granted: null };
  }
  if (hasAnyCoach(account)) {
    // Owns a resolvable coach but coachId is null/unknown: resolveCoach(coachId) is
    // null and the panel stays blank forever (gacha only appends to coachIds).
    // Point coachId at the first owned resolvable coach (B294). Onboarding keeps
    // its pick in memory and writes coachIds+coachId together at finalize, so
    // this never overrides a pending pick.
    if (!KNOWN_COACH_IDS.has(account.coachId)) {
      account.coachId = account.coachIds.find((id) => KNOWN_COACH_IDS.has(id));
      trySave(save, account);
    }
    return { account, granted: null };
  }
  const pool = COACHES.filter((c) => c?.id && isStarterCoach(c)).sort((x, y) => (x.id < y.id ? -1 : 1));
  const pick = pool[hash(account.id) % pool.length];
  if (!pick) return { account, granted: null };
  // Preserve whatever was stored (even unresolvable entries) — append, never silently delete.
  const prior = Array.isArray(account.coachIds) ? account.coachIds : account.coachIds ? [account.coachIds] : [];
  account.coachIds = [...prior, pick.id];
  account.coachId = pick.id;
  trySave(save, account);
  return { account, granted: pick.id };
}
