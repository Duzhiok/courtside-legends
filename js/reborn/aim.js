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

/** A real tree skill id, own-key only: "__proto__"/"constructor"/"toString" must read as unknown, never borrow a prototype node and fabricate a state (B386). */
const knownSkill = (skillId) => typeof skillId === "string" && Object.hasOwn(SKILL_TREE_BY_ID, skillId);

/** The skills worth aiming at: [{ skillId, attributes }] for every tree skill he does not own whose ceilings reach it, those with the fewest ratings to raise first. A card whose reads throw (or a null attribute read) simply offers nothing (B386). */
export function aimable(reborn, card) {
  return Object.keys(SKILL_TREE_BY_ID)
    .flatMap((skillId) => {
      try {
        if (skillAccess(reborn, card, skillId)?.state !== ACCESS.FUTURE) return [];
        const attributes = aimAttributes(card, skillId);
        return Array.isArray(attributes) && attributes.length ? [{ skillId, attributes: attributes.slice(0, AIM_MAX_ATTRIBUTES) }] : [];
      } catch {
        return [];
      }
    })
    .sort((a, b) => a.attributes.length - b.attributes.length || a.skillId.localeCompare(b.skillId));
}

/** Why `skillId` can't be aimed at this week (null when it can): no-focus, already, unknown, owned, now (buy it instead), prerequisite, potential, body, exclusive, nothing-to-train or short. */
export function aimBlocker(reborn, week, card, skillId) {
  const slot = specialSlotBlocker(reborn, week);
  if (slot) return slot;
  if (!knownSkill(skillId)) return "unknown";
  let access;
  let attributes;
  try {
    access = skillAccess(reborn, card, skillId);
    attributes = aimAttributes(card, skillId);
  } catch {
    return "unknown"; // a card whose reads throw names no aimable skill (B386)
  }
  if (!access) return "unknown";
  if (access.state !== ACCESS.FUTURE) return access.state;
  if (!Array.isArray(attributes) || !attributes.length) return "nothing-to-train";
  return fragmentLedger(reborn).balance < SPECIALIZE_COST ? "short" : null;
}

/** Spend the specialisation on `skillId`: this week's levels go to its unmet ratings. Returns a new reborn state; throws when blocked. */
export function buyAim(reborn, week, card, skillId) {
  const blocker = aimBlocker(reborn, week, card, skillId);
  if (blocker) throw new Error(`aim unavailable: ${blocker}`);
  const attributes = aimAttributes(card, skillId);
  if (!Array.isArray(attributes) || !attributes.length) throw new Error("aim unavailable: nothing-to-train");
  return buyAimedSpecialization(reborn, week, skillId, attributes.slice(0, AIM_MAX_ATTRIBUTES));
}
