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
import { AWAKENING_RULES } from "../career/player/signatureAwakening.js";
import { canRetainSkill, isLearnableSkill, skillSlotsFull } from "../data/skills.js";
import { shelfOf, treeSkillIds } from "./skillTree.js";

export { shelfOf };

export const SHELF_VERSION = 1;

/**
 * Corrupt-input guards (B392): only plain records and real skill ids count. A prototype key
 * ("__proto__"/"constructor"/"toString") is never a skill id here — SKILL_PACKS["constructor"]
 * is truthy, so it used to read as learnable and crash canRetainSkill — and a null/string/
 * number ledger entry or a throwing getter must never fabricate a learned, shelved or waiting
 * skill. Id vocabulary itself stays the callers' business: any other string still counts.
 */
const isRecord = (v) => !!v && typeof v === "object" && !Array.isArray(v);
const PROTO_KEYS = new Set(["__proto__", "constructor", "prototype", "toString", "hasOwnProperty", "valueOf"]);
const isId = (v) => typeof v === "string" && v !== "" && !PROTO_KEYS.has(v);
const safe = (fn, fallback) => {
  try {
    return fn();
  } catch {
    return fallback;
  }
};

/** The awakening ledger of a Reborn save, or null when the save shape is corrupt. */
const awakeningOf = (reborn) => safe(() => (isRecord(reborn) && isRecord(reborn.player) && isRecord(reborn.player.awakening) ? reborn.player.awakening : null), null);

/** Skill ids from one awakening ledger list (`awakened`/`ready`), corrupt entries dropped one by one. */
function ledgerIds(reborn, key) {
  const state = awakeningOf(reborn);
  const list = state ? safe(() => state[key], null) : null;
  if (!Array.isArray(list)) return [];
  const ids = [];
  for (const entry of list) {
    const id = safe(() => (isRecord(entry) ? entry.skillId : key === "ready" && typeof entry === "string" ? entry : null), null);
    if (isId(id)) ids.push(id);
  }
  return ids;
}

const awakenedIds = (reborn) => ledgerIds(reborn, "awakened");
const treeIds = (reborn) => safe(() => treeSkillIds(reborn), []).filter(isId);

/**
 * A card view the skills.js helpers can read safely: real, de-duplicated skill ids only, so a
 * string/object `skills`, prototype keys or one skill repeated seven times cannot fabricate a
 * full card. Null when the card shape itself is unreadable.
 */
function safeCard(card) {
  if (!isRecord(card)) return null;
  return safe(() => {
    const skills = Array.isArray(card.skills) ? [...new Set(card.skills.filter(isId))] : null;
    if (!skills) return null;
    const purchasedSkills = Array.isArray(card.purchasedSkills) ? card.purchasedSkills.filter(isId) : [];
    return { ...card, skills, purchasedSkills };
  }, null);
}

/** Skills this career learned and a player may shelve: the awakened and the tree-bought/taught, never the innate ones. */
export const learnedIds = (reborn) => [...new Set([...awakenedIds(reborn), ...treeIds(reborn)])];

/**
 * The extras that go on the card (the input of buildPlayerCard's `extraSkills`): what was learned, minus the shelf. `tree` is whether the skill tree experiment is on
 * (with it off the tree's purchases were never on the card). With an empty shelf this is exactly what the callers built by hand before.
 */
export function effectiveExtras(reborn, options = {}) {
  const tree = safe(() => isRecord(options) && options.tree === true, false);
  const shelved = new Set(shelfOf(reborn));
  return [...awakenedIds(reborn), ...(tree ? treeIds(reborn) : [])].filter((id) => !shelved.has(id));
}

/** The skills on the card he could shelve right now: learned (not innate), on the card, not already on the shelf. */
export function shelvable(reborn, card) {
  const view = safeCard(card);
  if (!view) return [];
  const onCard = new Set(view.skills);
  const shelved = new Set(shelfOf(reborn));
  return learnedIds(reborn).filter((id) => onCard.has(id) && !shelved.has(id));
}

/**
 * The free awakenings held back by NOTHING but the full card: the evidence is complete, the ratings and the body allow the skill, and only the 7 slots stand in the way.
 * (One that still lacks a rating, or that the body would not keep, is not waiting for a slot: shelving something would not help it.)
 */
export function waitingForSlot(reborn, card) {
  const view = safeCard(card);
  if (!view || !safe(() => skillSlotsFull(view), false)) return [];
  const waiting = [];
  for (const skillId of new Set(ledgerIds(reborn, "ready"))) {
    const rule = AWAKENING_RULES.find((r) => r.skillId === skillId);
    if (rule && isLearnableSkill(skillId) && safe(() => rule.abilityMet(view) && canRetainSkill(view, skillId), false)) waiting.push(skillId);
  }
  return waiting;
}

/** Put a learned skill on the shelf. Returns a new state; an unknown, innate, or already shelved skill returns the input unchanged. */
export function shelve(reborn, skillId) {
  if (!isId(skillId) || !learnedIds(reborn).includes(skillId) || shelfOf(reborn).includes(skillId)) return reborn;
  const next = safe(() => structuredClone(reborn), null);
  if (!next || !isRecord(next.player)) return reborn; // an uncloneable save refuses unchanged, never throws
  next.player.skillShelf = { version: SHELF_VERSION, ids: [...shelfOf(reborn), skillId] };
  return next;
}

/** Why a shelved skill cannot come back now (null when it can): not shelved, the card is full, or his body no longer keeps it. */
export function unshelveBlocker(reborn, card, skillId) {
  if (!isId(skillId) || !shelfOf(reborn).includes(skillId)) return "not-shelved";
  const view = safeCard(card);
  if (!view) return "body"; // an unreadable card proves neither a free slot nor a body that keeps it
  if (safe(() => skillSlotsFull(view), false)) return "slots-full";
  if (!isLearnableSkill(skillId) || !safe(() => canRetainSkill(view, skillId), false)) return "body";
  return null;
}

/** Bring a shelved skill back onto the card. Throws when it cannot (the view only offers it when `unshelveBlocker` says null). */
export function unshelve(reborn, card, skillId) {
  const blocker = unshelveBlocker(reborn, card, skillId);
  if (blocker === "not-shelved") return reborn;
  if (blocker) throw new Error(`skill shelf: cannot bring it back: ${blocker}`);
  const next = safe(() => structuredClone(reborn), null);
  if (!next || !isRecord(next.player)) return reborn; // an uncloneable save refuses unchanged, never throws
  const ids = shelfOf(reborn).filter((id) => id !== skillId);
  if (ids.length) next.player.skillShelf = { version: SHELF_VERSION, ids };
  else delete next.player.skillShelf; // an empty shelf is no shelf: the save is as it was before anything was shelved
  return next;
}
