/**
 * My Team lineup persistence (ADR-010 T1). The ONLY place that writes `account.myTeamLineup`, and only when the
 * player explicitly saves or resets: opening the editor, validating or auto-filling never reach this module.
 * The account's cards, coach, tactic and gold are never touched; the field is optional, so older accounts load as before.
 */
import { getAccount, trySaveAccount } from "../data/account.js";
import { sanitizeDraft } from "./lineup.js";

// B312: a non-function / throwing / non-finite clock used to throw or stamp NaN; fall back to the real clock.
function stamp(now) {
  try {
    const t = typeof now === "function" ? now() : Date.now();
    return Number.isFinite(t) ? t : Date.now();
  } catch {
    return Date.now();
  }
}

// B312: the account write can be refused (corrupt/newer store) or fail (quota); claiming ok:true then
// silently lost the lineup. Report { ok: false, reason: "storage" } instead, like seasonStore.
function persist(account) {
  try {
    return trySaveAccount(account);
  } catch {
    return false;
  }
}

/** Save the (sanitised) draft as the account's lineup preference. An incomplete lineup may be saved. */
export function saveMyTeamLineup(accountId, rawDraft, now = Date.now) {
  const account = getAccount(accountId);
  if (!account) return { ok: false, reason: "no_account" };
  const { draft, dropped } = sanitizeDraft(account, rawDraft);
  account.myTeamLineup = { rosterIds: draft.rosterIds, starterIds: draft.starterIds, savedAt: stamp(now) };
  if (!persist(account)) return { ok: false, reason: "storage" };
  return { ok: true, lineup: account.myTeamLineup, dropped };
}

/** Forget the saved preference (the editor falls back to the automatic lineup). */
export function clearMyTeamLineup(accountId) {
  const account = getAccount(accountId);
  if (!account) return { ok: false, reason: "no_account" };
  if (!("myTeamLineup" in account)) return { ok: true, changed: false };
  delete account.myTeamLineup;
  if (!persist(account)) return { ok: false, reason: "storage" };
  return { ok: true, changed: true };
}
