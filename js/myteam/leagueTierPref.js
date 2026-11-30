/**
 * The My Team league tier the player last picked: a device-local preference (like the avatar renderer), not account data. It is read when a season is
 * STARTED and copied into that season (st.leagueTier), so changing it never touches a season in progress.
 */
import { normalizeTier } from "../engine/leagueTier.js";

export const TIER_PREF_KEY = "cls_myteam_tier_v1";
/** What a player who has never chosen gets: the middle one, not the hardest. */
export const FIRST_CHOICE = "professional";

const store = () => { try { return globalThis.localStorage || null; } catch { return null; } };

export function readTierPref(storage = store()) {
  try { return normalizeTier(storage?.getItem(TIER_PREF_KEY)) || FIRST_CHOICE; } catch { return FIRST_CHOICE; }
}

/** @returns {boolean} whether the choice was stored (a full / blocked storage just means the default next time) */
export function writeTierPref(id, storage = store()) {
  const tier = normalizeTier(id);
  if (!tier || !storage) return false;
  try { storage.setItem(TIER_PREF_KEY, tier); return true; } catch { return false; }
}
