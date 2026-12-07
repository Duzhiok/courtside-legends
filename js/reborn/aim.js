/**
 * B234 A: aim a week's training at a skill he does not have yet.
 *
 * The free weekly focuses are shooting, defense and playmaking, and the specialisation (fragments.js) needs an OWNED skill, so a hero with no skill could point
 * not one in-season level at rebound, strength, speed or paint. Here he may pay the specialisation's own price (SPECIALIZE_COST, one a week) to point the week's
 * levels at the ratings a skill he can still reach is missing. It adds no points (the season's level cap and the ceilings are untouched) and it is refused unless
 * `skillAccess` says his own ceilings reach the skill (`future`): a skill he can never have is not something to spend on. Pure; the state is returned, never edited.
 */
import { ACCESS, SKILL_TREE_BY_ID, aimAttributes, skillAccess } from "./skillTree.js";
import { AIM_MAX_ATTRIBUTES, SPECIALIZE_COST, buyAimedSpecialization, fragmentLedger, specialSlotBlocker } from "./fragments.js";

export { AIM_MAX_ATTRIBUTES };

/** The skills worth aiming at: [{ skillId, attributes }] for every tree skill he does not own whose ceilings reach it, those with the fewest ratings to raise first. */
export function aimable(reborn, card) {
  return Object.keys(SKILL_TREE_BY_ID)
    .filter((skillId) => skillAccess(reborn, card, skillId)?.state === ACCESS.FUTURE)
    .map((skillId) => ({ skillId, attributes: aimAttributes(card, skillId).slice(0, AIM_MAX_ATTRIBUTES) }))
    .filter((a) => a.attributes.length)
    .sort((a, b) => a.attributes.length - b.attributes.length || a.skillId.localeCompare(b.skillId));
}

/** Why `skillId` can't be aimed at this week (null when it can): no-focus, already, unknown, owned, now (buy it instead), prerequisite, potential, body, exclusive, nothing-to-train or short. */
export function aimBlocker(reborn, week, card, skillId) {
  const slot = specialSlotBlocker(reborn, week);
  if (slot) return slot;
  const access = skillAccess(reborn, card, skillId);
  if (!access) return "unknown";
  if (access.state !== ACCESS.FUTURE) return access.state;
  if (!aimAttributes(card, skillId).length) return "nothing-to-train";
  return fragmentLedger(reborn).balance < SPECIALIZE_COST ? "short" : null;
}

/** Spend the specialisation on `skillId`: this week's levels go to its unmet ratings. Returns a new reborn state; throws when blocked. */
export function buyAim(reborn, week, card, skillId) {
  const blocker = aimBlocker(reborn, week, card, skillId);
  if (blocker) throw new Error(`aim unavailable: ${blocker}`);
  return buyAimedSpecialization(reborn, week, skillId, aimAttributes(card, skillId).slice(0, AIM_MAX_ATTRIBUTES));
}
