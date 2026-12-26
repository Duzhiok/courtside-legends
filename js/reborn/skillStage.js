/**
 * Where a tree skill stands for this hero, in one word (Task B, owner-approved 2026-12-04): the lifecycle the skill-preparation panel and the post-game report speak in.
 *
 *   none                  nothing invested, not his
 *   preparing             some fragments in, not all of the price yet
 *   waiting-prerequisite  the chain's earlier skill is not his yet
 *   waiting-ability       the whole price is in, a rating / body line is still short
 *   waiting-slot          everything is met, but the card already holds the most skills (nothing is lost: the fragments stay put)
 *   ready                 every condition is met: he can take it now (what is left of the price, if any, is `left`)
 *   owned                 his, by any road (tree, awakening by play, a mentor, the card)
 *   blocked               his body cannot keep it now (age / speed / strength line, no interface): no fragments are taken against it
 *
 * Pure rules, no DOM, no dice: it only reads what skillTree.js / skillPrep.js already decide, so it cannot disagree with them.
 * The one thing it stores is `player.skillNotice.ready`: the skills already announced as ready, so the report says it once and a refresh never says it again.
 */
import { TIER_COST, SKILL_TREE_BY_ID } from "../data/skillTree.js";
import { canUnlock, nodeCost, treeStateOf } from "./skillTree.js";
import { paidOf, preparedList } from "./skillPrep.js";

export const STAGES = Object.freeze(["none", "preparing", "waiting-prerequisite", "waiting-ability", "waiting-slot", "ready", "owned", "blocked"]);

const BLOCKED = new Set(["unknown", "retain", "no-interface"]);

// Corrupt-input guards (B396): a prototype key, a non-record chain or a throwing getter reads as
// "nothing there" - never a fabricated node/stage/notice, never a throw. Valid inputs are untouched.
const isRecord = (v) => typeof v === "object" && v !== null && !Array.isArray(v);
const safeRead = (obj, key) => { try { return isRecord(obj) ? obj[key] : undefined; } catch { return undefined; } };

/** `{ stage, paid, cost, left, blocker }` for one tree skill. `left` is what still has to be paid to take it (0 when the price is fully in). */
export function skillStage(reborn, card, skillId) {
  const node = typeof skillId === "string" && Object.hasOwn(SKILL_TREE_BY_ID, skillId) ? SKILL_TREE_BY_ID[skillId] : undefined;
  const cost = node && Number.isFinite(TIER_COST[node.tier]) ? TIER_COST[node.tier] : 0;
  const paid = paidOf(reborn, skillId);
  const left = node ? nodeCost(node, "tree", paid) : 0;
  const blocker = canUnlock(reborn, card, skillId);
  const out = (stage) => ({ stage, paid, cost, left, blocker });
  if (blocker === "owned") return out("owned");
  if (blocker === null || blocker === "short") return out("ready"); // "short": every condition is met, only fragments are missing
  if (BLOCKED.has(blocker)) return out("blocked");
  if (blocker === "slots-full") return out("waiting-slot");
  if (paid > 0 && paid < cost) return out("preparing"); // keep investing; the panel still names what else is missing
  if (blocker === "prerequisite") return out("waiting-prerequisite");
  if (paid >= cost && cost > 0) return out("waiting-ability"); // blocker is "gate": the price is all in
  return out("none");
}

/** How a skill came to him from the tree ledger: "tree" (fragments), "evidence" (awakened by play), "mentor"; null for innate / not in the ledger. */
export const masterySourceOf = (reborn, skillId) => (typeof skillId === "string" ? treeStateOf(reborn).unlocked.find((u) => u.skillId === skillId)?.source ?? null : null);

/** The skills already announced as ready (an old save without the ledger reads as empty). */
export function noticeStateOf(reborn) {
  const raw = safeRead(safeRead(safeRead(reborn, "player"), "skillNotice"), "ready");
  return { ready: Array.isArray(raw) ? [...new Set(raw.filter((id) => typeof id === "string" && id))] : [] };
}

/**
 * The prepared skills that have just become takeable and have not been announced yet - once each. Mutates `reborn.player.skillNotice` in place (like settleSkills mutates
 * the awakening ledger). A skill that stops being takeable (a body line slipped) is forgotten, so it can be announced again if it returns. Returns `[{ skillId, paid, cost, left }]`.
 */
export function collectReadyNotices(reborn, card) {
  const player = safeRead(reborn, "player");
  if (!isRecord(player)) return [];
  const { ready: seen } = noticeStateOf(reborn);
  const fresh = [];
  const stillReady = [];
  try {
    for (const { skillId } of preparedList(reborn)) {
      const s = skillStage(reborn, card, skillId);
      if (s.stage !== "ready") continue;
      stillReady.push(skillId);
      if (!seen.includes(skillId)) fresh.push({ skillId, paid: s.paid, cost: s.cost, left: s.left });
    }
  } catch {
    return []; // an unreadable card/save isolates to no notices rather than a crash or a half-recorded announcement
  }
  // What is remembered is exactly what is ready now: an owned skill no longer matters, one that slipped out of reach is forgotten.
  // A notice that cannot be recorded (frozen/sealed save) is not announced: it would repeat on every refresh.
  try {
    player.skillNotice = { ready: stillReady };
  } catch {
    return [];
  }
  return fresh;
}
