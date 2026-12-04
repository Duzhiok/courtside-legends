/**
 * Skill preparation (B182, owner-approved 2026-12-03): fragments invested in a tree skill the hero cannot learn YET.
 *
 * Why: the tree only sells a node whose ability gate is already met, so a rookie whose ratings are far from every gate had nothing to spend fragments on. Preparation
 * lets him put fragments into a direction now; the skill is still NOT his until the gate, the prerequisite and the rest are really met, and until then it does nothing in
 * the engine. Ratings keep growing the way they always have (training, the offseason): preparation is not a second growth system and buys no rating.
 *
 * The money is the node's own price (TIER_COST: 2 / 4 / 8), paid one fragment at a time. What is already paid counts toward the unlock (no second charge), and if the
 * skill comes by another road first (evidence, a mentor, anything on the card) the fragments are given back, once. Progress is kept per skill, so changing your mind
 * about the target loses nothing. It lives at `reborn.player.skillPrep = { version, byId: { [skillId]: { paid } } }`, beside the tree ledger and apart from the fragment
 * ledger (whose normaliser would not know it); an old save without one reads as empty.
 *
 * Pure rules: no DOM, no dice. Functions that need "what does he own" take it as a Set so this file never imports skillTree.js (which imports this one).
 */
import { SKILL_TREE_BY_ID, TIER_COST } from "../data/skillTree.js";
import { fragmentLedger } from "./fragments.js";

export const PREP_VERSION = 1;

/** The price of a node in fragments (0 for an unknown id). */
export const prepCost = (skillId) => TIER_COST[SKILL_TREE_BY_ID[skillId]?.tier] || 0;

/** The preparation ledger of a save: only real tree nodes, whole positive amounts, never above the price. */
export function prepStateOf(reborn) {
  const raw = reborn?.player?.skillPrep?.byId;
  const byId = {};
  if (raw && typeof raw === "object") {
    for (const [id, v] of Object.entries(raw)) {
      const paid = Number(v?.paid);
      if (SKILL_TREE_BY_ID[id] && Number.isInteger(paid) && paid > 0) byId[id] = { paid: Math.min(paid, prepCost(id)) };
    }
  }
  return { version: PREP_VERSION, byId };
}

/** Fragments already put into this skill. */
export const paidOf = (reborn, skillId) => prepStateOf(reborn).byId[skillId]?.paid || 0;

/** Every skill with something invested, as `[{ skillId, paid, cost }]`. */
export const preparedList = (reborn) => Object.entries(prepStateOf(reborn).byId).map(([skillId, v]) => ({ skillId, paid: v.paid, cost: prepCost(skillId) }));

/**
 * Why one more fragment cannot go into this skill (null when it can). `owned` is a Set of the skill ids he already has by any road.
 * A skill whose Tier-3 interface is not live stays closed (it could never be unlocked), and a fully prepared one is done.
 */
export function prepBlocker(reborn, owned, skillId) {
  const node = SKILL_TREE_BY_ID[skillId];
  if (!node) return "unknown";
  if (owned.has(skillId)) return "owned";
  if (node.tier === 3 && !node.interface) return "no-interface";
  if (paidOf(reborn, skillId) >= prepCost(skillId)) return "full";
  if (fragmentLedger(reborn).balance < 1) return "short";
  return null;
}

/** Put one fragment into a skill: the next reborn state (the input is untouched). Throws when blocked. */
export function prepare(reborn, owned, skillId) {
  const blocker = prepBlocker(reborn, owned, skillId);
  if (blocker) throw new Error(`skill preparation unavailable: ${blocker}`);
  const next = structuredClone(reborn);
  const state = prepStateOf(next);
  next.player.skillPrep = { version: PREP_VERSION, byId: { ...state.byId, [skillId]: { paid: (state.byId[skillId]?.paid || 0) + 1 } } };
  const ledger = fragmentLedger(next);
  next.player.fragments = { ...ledger, balance: ledger.balance - 1 };
  return next;
}

/** Drop a skill's entry (in place); returns what had been paid. The caller decides whether that counts toward a price or goes back to the balance. */
export function clearPrep(reborn, skillId) {
  const state = prepStateOf(reborn);
  const paid = state.byId[skillId]?.paid || 0;
  if (!paid) return 0;
  const { [skillId]: _gone, ...rest } = state.byId;
  reborn.player.skillPrep = { version: PREP_VERSION, byId: rest };
  return paid;
}

/**
 * The skill came by another road (evidence awakening, a mentor, the card): give back what was invested, once, in place. Idempotent - the entry is gone afterwards, so
 * a second call returns 0. Returns the fragments returned.
 */
export function refundPrep(reborn, skillId) {
  const paid = clearPrep(reborn, skillId);
  if (paid > 0) {
    const ledger = fragmentLedger(reborn);
    reborn.player.fragments = { ...ledger, balance: ledger.balance + paid };
  }
  return paid;
}

/** Refund every prepared skill he already owns (in place): `[{ skillId, paid }]`, [] when nothing was owed. The sweep for a skill that arrived without passing through the tree. */
export function refundOwnedPrep(reborn, owned) {
  const back = [];
  for (const { skillId } of preparedList(reborn)) {
    if (!owned.has(skillId)) continue;
    const paid = refundPrep(reborn, skillId);
    if (paid > 0) back.push({ skillId, paid });
  }
  return back;
}
