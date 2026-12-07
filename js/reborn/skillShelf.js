/**
 * B219 C (owner ruling 2026-12-06): a free awakening must never be lost because the player bought skills early. Three things were one:
 *
 *   MASTERED   the skills this career learned (innate, awakened by evidence, bought in the tree, taught by a mentor)          never lost
 *   EFFECTIVE  the mastered skills on the card now: the 7 (`MAX_SKILL_SLOTS`), and only those the body, age and ratings still allow
 *   EQUIPPED   the (up to 3) offensive signature moves he chose to use in a game (loadout.js, unchanged)
 *
 * The 7-skill card limit is untouched. What is new is a SHELF: a learned skill (an awakening or a tree purchase; an innate one is the card's own) can be put on the
 * shelf. A shelved skill stays mastered (it still counts as owned for a prerequisite, its fragments are not refunded and not converted to anything) but is not on
 * the card, so it takes no slot; the slot goes to the free awakening that was waiting (`awakening.ready`, kept by signatureAwakening.recordGame until a slot opens).
 * Bringing a shelved skill back needs a free slot and a body that still keeps it. The card never holds more than 7, nothing is lost, nothing is exchanged.
 *
 *   reborn.player.skillShelf = { version, ids: [skillId] }      additive; an old save without one reads as empty (nothing shelved: the card is built as before)
 *
 * Pure: no DOM, no dice; every writer returns a new state and leaves its input alone.
 */
import { AWAKENING_RULES, awakenedSkillIds, normalizeAwakeningState } from "../career/player/signatureAwakening.js";
import { canRetainSkill, isLearnableSkill, skillSlotsFull } from "../data/skills.js";
import { shelfOf, treeSkillIds } from "./skillTree.js";

export { shelfOf };

export const SHELF_VERSION = 1;

/** Skills this career learned and a player may shelve: the awakened and the tree-bought/taught, never the innate ones. */
export const learnedIds = (reborn) => [...new Set([...awakenedSkillIds(reborn?.player?.awakening), ...treeSkillIds(reborn)])];

/**
 * The extras that go on the card (the input of buildPlayerCard's `extraSkills`): what was learned, minus the shelf. `tree` is whether the skill tree experiment is on
 * (with it off the tree's purchases were never on the card). With an empty shelf this is exactly what the callers built by hand before.
 */
export function effectiveExtras(reborn, { tree = false } = {}) {
  const shelved = new Set(shelfOf(reborn));
  return [...awakenedSkillIds(reborn?.player?.awakening), ...(tree ? treeSkillIds(reborn) : [])].filter((id) => !shelved.has(id));
}

/** The skills on the card he could shelve right now: learned (not innate), on the card, not already on the shelf. */
export function shelvable(reborn, card) {
  const learned = new Set(learnedIds(reborn));
  const onCard = new Set(card?.skills || []);
  return [...learned].filter((id) => onCard.has(id));
}

/**
 * The free awakenings held back by NOTHING but the full card: the evidence is complete, the ratings and the body allow the skill, and only the 7 slots stand in the way.
 * (One that still lacks a rating, or that the body would not keep, is not waiting for a slot: shelving something would not help it.)
 */
export function waitingForSlot(reborn, card) {
  if (!card || !skillSlotsFull(card)) return [];
  const state = normalizeAwakeningState(reborn?.player?.awakening);
  return state.ready
    .map((r) => AWAKENING_RULES.find((rule) => rule.skillId === r.skillId))
    .filter((rule) => rule && isLearnableSkill(rule.skillId) && rule.abilityMet(card) && canRetainSkill(card, rule.skillId))
    .map((rule) => rule.skillId);
}

/** Put a learned skill on the shelf. Returns a new state; an unknown, innate, or already shelved skill returns the input unchanged. */
export function shelve(reborn, skillId) {
  if (!learnedIds(reborn).includes(skillId) || shelfOf(reborn).includes(skillId)) return reborn;
  const next = structuredClone(reborn);
  next.player.skillShelf = { version: SHELF_VERSION, ids: [...shelfOf(reborn), skillId] };
  return next;
}

/** Why a shelved skill cannot come back now (null when it can): not shelved, the card is full, or his body no longer keeps it. */
export function unshelveBlocker(reborn, card, skillId) {
  if (!shelfOf(reborn).includes(skillId)) return "not-shelved";
  if (skillSlotsFull(card)) return "slots-full";
  if (!isLearnableSkill(skillId) || !canRetainSkill(card, skillId)) return "body";
  return null;
}

/** Bring a shelved skill back onto the card. Throws when it cannot (the view only offers it when `unshelveBlocker` says null). */
export function unshelve(reborn, card, skillId) {
  const blocker = unshelveBlocker(reborn, card, skillId);
  if (blocker === "not-shelved") return reborn;
  if (blocker) throw new Error(`skill shelf: cannot bring it back: ${blocker}`);
  const next = structuredClone(reborn);
  const ids = shelfOf(reborn).filter((id) => id !== skillId);
  if (ids.length) next.player.skillShelf = { version: SHELF_VERSION, ids };
  else delete next.player.skillShelf; // an empty shelf is no shelf: the save is as it was before anything was shelved
  return next;
}
