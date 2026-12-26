/**
 * Skill tree + Build — S2 unlock rules (design docs/implementation/skill-tree-design.md, APPROVED P0 2026-12-02).
 *
 * Pure rules, no DOM, no dice, no sim.js. The tree lives on the Reborn save, per career
 * (`reborn.player.skillTree = { version, unlocked: [{ skillId, source, season, game }] }`); an old save without
 * one reads as empty and nothing is retro-granted.
 *
 * Ownership is by ANY path: a skill on the card (innate, or awakened by evidence) counts as owned for a
 * prerequisite, exactly as the design's §2 says — the tree ledger is only the record of how it got there, with
 * provenance `tree` (bought with fragments) / `evidence` (awakened free) / `mentor` (taught, fragment-free seam).
 *
 * `canUnlock` checks, in order: known node, not already owned, a real execution interface for T3, the chain
 * prerequisite, the ability gate, retention (buildPlayerCard only carries a skill the player can retain — buying
 * one he would immediately lose sells nothing), a free skill slot (buying must guarantee the skill lands on the
 * card), and the fragment cost. `unlock` spends and records; it is idempotent (buying what is already owned
 * changes nothing).
 *
 * Build is a derived-only label in v1: it gates nothing. `deriveBuild` counts owned tree nodes per branch; ties go
 * to the branch holding the most equipped loadout moves, then to the `tryoutType` axis.
 */
import { BRANCHES, BRANCH_ORDER, BUILD_NAMES, SKILL_TREE, SKILL_TREE_BY_ID, SKILL_TREE_VERSION, TIER_COST } from "../data/skillTree.js";
import { fragmentLedger } from "./fragments.js";
import { clearPrep, paidOf, prepBlocker, prepare as prepareSkill, refundOwnedPrep, refundPrep } from "./skillPrep.js";
import { loadoutOf } from "./loadout.js";
import { canRetainSkill, isLearnableSkill, meetsHardGates, retentionGatesFor, skillSlotsFull } from "../data/skills.js";
import { CUSTOM_ATTRIBUTES } from "./customPlayer.js";
import { followRatings } from "../data/prospectCard.js";
import { developmentBudget } from "./development.js";
import { tryoutType } from "./tryoutRules.js";

export { BRANCHES, BRANCH_ORDER, BUILD_NAMES, SKILL_TREE, SKILL_TREE_BY_ID, TIER_COST };

/** Corrupt-input guards (B387): only plain records, own-key table reads and real finite numbers count — a prototype key ("__proto__"/"constructor"/"toString") or a coerced string/boolean/Infinity must never fabricate a node, an owned skill or a price. */
const isRecord = (v) => !!v && typeof v === "object" && !Array.isArray(v);
const nodeOf = (skillId) => (typeof skillId === "string" && Object.hasOwn(SKILL_TREE_BY_ID, skillId) ? SKILL_TREE_BY_ID[skillId] : undefined);
const finiteOr = (v, fallback) => (typeof v === "number" && Number.isFinite(v) ? v : fallback);
const intOrNull = (v) => (Number.isInteger(v) ? v : null);
const ratingOf = (card, attr) => {
  try {
    return finiteOr(card?.[attr], 0);
  } catch {
    return 0; // a card whose reads throw rates 0, never a fabricated gate pass
  }
};

/** The tree ledger of a Reborn save (an old save without one reads as empty). */
export function treeStateOf(reborn) {
  let raw;
  try {
    raw = isRecord(reborn) && isRecord(reborn.player) && isRecord(reborn.player.skillTree) ? reborn.player.skillTree.unlocked : null;
  } catch {
    raw = null;
  }
  const unlocked = [];
  if (Array.isArray(raw)) {
    for (const u of raw) {
      try {
        if (isRecord(u) && typeof u.skillId === "string") {
          unlocked.push({ skillId: u.skillId, source: typeof u.source === "string" && u.source ? u.source : "tree", season: intOrNull(u.season), game: intOrNull(u.game) });
        }
      } catch {
        // an entry whose reads throw is no record at all
      }
    }
  }
  return { version: SKILL_TREE_VERSION, unlocked };
}

/** Skill ids recorded in the tree ledger (any provenance). */
export const treeSkillIds = (reborn) => treeStateOf(reborn).unlocked.map((u) => u.skillId);

/** The shelved skill ids of a Reborn save (js/reborn/skillShelf.js owns the rules; the read lives here so the tree can count them as mastered without a cycle). */
export function shelfOf(reborn) {
  let ids;
  try {
    ids = isRecord(reborn) && isRecord(reborn.player) && isRecord(reborn.player.skillShelf) ? reborn.player.skillShelf.ids : null;
  } catch {
    ids = null;
  }
  return Array.isArray(ids) ? [...new Set(ids.filter((id) => typeof id === "string"))] : [];
}

/**
 * Everything this career owns of the tree: the card's skills (innate or awakened by evidence) plus the ledger, plus what he shelved (B219 C: a shelved skill is still
 * MASTERED, so a prerequisite built on it holds and it is never bought twice).
 * The card is the truth for ownership — a skill awakened before the tree existed still counts.
 */
export function ownedTreeSkillIds(reborn, card) {
  let cardSkills = [];
  try {
    cardSkills = isRecord(card) && Array.isArray(card.skills) ? card.skills : [];
  } catch {
    cardSkills = [];
  }
  return [...new Set([...cardSkills, ...treeSkillIds(reborn), ...shelfOf(reborn)].filter((id) => nodeOf(id)))];
}

const checkMet = (card, check) => {
  if (!isRecord(check) || typeof check.min !== "number" || !Number.isFinite(check.min)) return false;
  if (check.any !== undefined) {
    return Array.isArray(check.any) && check.any.length > 0 && check.any.every((a) => typeof a === "string")
      && Math.max(...check.any.map((a) => ratingOf(card, a))) >= check.min;
  }
  return typeof check.attr === "string" && ratingOf(card, check.attr) >= check.min;
};

/** Whether the card meets a node's ability gate (every check must pass). */
export function gateMet(card, node) {
  return isRecord(node) && Array.isArray(node.gate) && node.gate.every((check) => checkMet(card, check));
}

/** The fragment cost of a node (0 when the path is free: evidence or mentorship). `paid` is what skill preparation already put in: it counts toward the price (B185). A corrupt path is never free and a corrupt tier/paid never fabricates a price (B387). */
export function nodeCost(node, via = "tree", paid = 0) {
  if (via === "evidence" || via === "mentor") return 0;
  const tier = isRecord(node) ? node.tier : undefined;
  const base = (typeof tier === "number" || typeof tier === "string") && Object.hasOwn(TIER_COST, tier) ? TIER_COST[tier] : 0;
  return Math.max(0, base - Math.max(0, finiteOr(paid, 0)));
}

/**
 * Why `skillId` can't be unlocked right now (null when it can). `via` is the path: `tree` (pay fragments),
 * `evidence` (awakening, free) or `mentor` (taught, free — seam only, no mentor data in v1). `nodes` overrides the
 * table (tests use it to prove a T3 without a real interface stays locked).
 */
export function canUnlock(reborn, card, skillId, { via = "tree", nodes = SKILL_TREE } = {}) {
  if (via !== "tree" && via !== "evidence" && via !== "mentor") return "unknown";
  if (!Array.isArray(nodes)) return "unknown";
  const byId = Object.fromEntries(nodes.filter((n) => isRecord(n) && typeof n.id === "string").map((n) => [n.id, n]));
  const node = typeof skillId === "string" && Object.hasOwn(byId, skillId) ? byId[skillId] : undefined;
  if (!node || !nodeOf(skillId)) return "unknown";
  const owned = new Set(ownedTreeSkillIds(reborn, card));
  if (owned.has(skillId)) return "owned";
  // T3 hooks to its own real execution interface; a T3 with none stays locked rather than being forced anywhere.
  if (node.tier === 3 && !node.interface) return "no-interface";
  if (node.requires && !owned.has(node.requires)) return "prerequisite";
  if (!gateMet(card, node)) return "gate";
  if (!isLearnableSkill(skillId)) return "unknown";
  if (!canRetainSkill(card, skillId)) return "retain";
  // buildPlayerCard only adds an extra skill while a slot is free: a full card (7) can take no more.
  if (skillSlotsFull(card)) return "slots-full";
  if (via === "tree" && fragmentLedger(reborn).balance < nodeCost(node, via, paidOf(reborn, skillId))) return "short";
  return null;
}

/**
 * Unlock a node: spend its fragment cost (unless the path is free) and record the provenance. Returns the next
 * reborn state; throws when blocked. Idempotent: unlocking what is already owned returns the input unchanged.
 */
export function unlock(reborn, card, skillId, { via = "tree", season = null, game = null } = {}) {
  const blocker = canUnlock(reborn, card, skillId, { via });
  if (blocker === "owned") return reborn;
  if (blocker) throw new Error(`skill tree unlock unavailable: ${blocker}`);
  const node = nodeOf(skillId);
  let next;
  try {
    next = structuredClone(reborn);
  } catch {
    throw new Error("skill tree unlock unavailable: unknown"); // an uncloneable save buys nothing
  }
  if (!isRecord(next) || !isRecord(next.player)) throw new Error("skill tree unlock unavailable: unknown");
  const cost = nodeCost(node, via, paidOf(reborn, skillId));
  const state = treeStateOf(next);
  next.player.skillTree = { ...state, unlocked: [...state.unlocked, { skillId, source: via, season: Number.isInteger(season) ? season : intOrNull(reborn?.player?.seasonYear), game: intOrNull(game) }] };
  if (cost > 0) {
    const ledger = fragmentLedger(next);
    next.player.fragments = { ...ledger, balance: ledger.balance - cost };
  }
  // What was prepared: bought a tree unlock -> it was part of the price (no second charge); any other road (evidence, a mentor) -> it goes back to the balance.
  if (via === "tree") clearPrep(next, skillId);
  else refundPrep(next, skillId);
  return next;
}

/**
 * Record an evidence awakening of a tree node (the settle path calls this after recordGame fires it). Free, and the
 * prerequisite is enforced upstream — settleSkills only fires an awakening whose prerequisite is owned. Mutates
 * `reborn.player.skillTree` in place, like settleSkills mutates the awakening ledger; returns the record, or null
 * when the skill is not a tree node or is already recorded.
 */
export function recordEvidenceUnlock(reborn, skillId, { game = null, season = null } = {}) {
  if (!isRecord(reborn) || !isRecord(reborn.player) || !Object.isExtensible(reborn.player) || !nodeOf(skillId)) return null;
  const state = treeStateOf(reborn);
  if (state.unlocked.some((u) => u.skillId === skillId)) return null;
  const record = { skillId, source: "evidence", season: Number.isInteger(season) ? season : intOrNull(reborn.player.seasonYear), game: intOrNull(game) };
  reborn.player.skillTree = { ...state, unlocked: [...state.unlocked, record] };
  refundPrep(reborn, skillId); // B185: fragments prepared for a skill that came by play are not eaten
  return record;
}

/**
 * Why one more fragment cannot go into this skill (null when it can): B185, skill preparation. Preparation is for a skill he cannot learn YET, so what it
 * refuses is the skill he can NEVER hold (B204 Task 3, `skillAccess`): `potential` (even at his ceilings, within the budget he has left, the ratings fall
 * short), `body` (the age limit or his height rules him out), `exclusive` (an identity skill), or `chain` (a link behind which he cannot hold). A skill his
 * ceilings reach (`future`) takes fragments even though his body cannot keep it today: that is the whole point of preparing for it.
 */
export function prepareBlocker(reborn, card, skillId) {
  if (!nodeOf(skillId)) return "unknown";
  const owned = new Set(ownedTreeSkillIds(reborn, card));
  const blocker = prepBlocker(reborn, owned, skillId);
  if (blocker) return blocker;
  const access = skillAccess(reborn, card, skillId);
  if (access && PERMANENT_ACCESS.has(access.state)) return access.via ? "chain" : access.state;
  return null;
}

/** Put one fragment into a skill he cannot learn yet: the next reborn state; throws when blocked (js/reborn/skillPrep.js). */
export function prepare(reborn, card, skillId) {
  const blocker = prepareBlocker(reborn, card, skillId);
  if (blocker) throw new Error(`skill preparation unavailable: ${blocker}`);
  return prepareSkill(reborn, new Set(ownedTreeSkillIds(reborn, card)), skillId);
}

/** Give back the fragments prepared for skills he already owns (in place): `[{ skillId, paid }]`. */
export const sweepPrep = (reborn, card) => refundOwnedPrep(reborn, new Set(ownedTreeSkillIds(reborn, card)));

/**
 * The nodes whose prerequisite is NOT owned — the evidence gate: an awakening of one of these must not fire yet
 * (owner ruling: evidence awakening is free AND the prerequisite must still be satisfied). settleSkills passes the
 * complement to recordGame as `canAwaken`.
 */
export function evidenceBlockedSkillIds(reborn, card) {
  const owned = new Set(ownedTreeSkillIds(reborn, card));
  return new Set(SKILL_TREE.filter((n) => n.requires && !owned.has(n.requires)).map((n) => n.id));
}

// ---- One answer to "can he have this skill?" (B204 Task 3) ---------------------------------------------------------------
//
// The rules stay where they are: the tree's ability gate (`gateMet`), the card's retention rule (`canRetainSkill`, hard gates
// and the body / age lines of `retentionGatesFor`) and `canUnlock` itself, which still has the last word on buying. What was
// missing is the ANSWER: two heroes the screen calls "locked" can be a rookie who will get there and a man who never will.
// `skillAccess` says which, by asking the SAME rules a second time about the card with every rating lifted to its ceiling.

export const ACCESS = Object.freeze({ OWNED: "owned", NOW: "now", FUTURE: "future", PREREQUISITE: "prerequisite", POTENTIAL: "potential", BODY: "body", EXCLUSIVE: "exclusive" });

/** States no amount of training changes: fragments must not be put into these. */
export const PERMANENT_ACCESS = Object.freeze(new Set([ACCESS.POTENTIAL, ACCESS.BODY, ACCESS.EXCLUSIVE]));

/**
 * The card with the ratings he would have to raise lifted as far as he can plausibly take them: never past a ceiling (a rating with no ceiling on the
 * card, a historical player's, is capped at 99, the cap `developOffseason` itself uses), and never by more than `gain`. What he COULD be, not a forecast.
 * Age and height are left alone: training moves neither. The derived ratings the gates also read (handle, off-dribble, ...) FOLLOW the raised ones through
 * `followRatings`, the very function growth uses, so a skill gated on them (stepback) is not called out of reach just because they are not trainable
 * themselves. `only` limits it to those attributes.
 */
export function atCeilings(card, { gain = Infinity, only = null } = {}) {
  if (!isRecord(card)) return {};
  const raise = gain === Infinity ? Infinity : finiteOr(gain, 0);
  const subset = only === null ? null : Array.isArray(only) ? only : [];
  const next = {};
  for (const key of Object.keys(card)) {
    try {
      next[key] = card[key];
    } catch {
      // a field whose reads throw is simply not carried over
    }
  }
  for (const attribute of CUSTOM_ATTRIBUTES) {
    if (subset && !subset.includes(attribute)) continue;
    try {
      const have = card[attribute];
      if (typeof have !== "number" || !Number.isFinite(have)) continue;
      const rawCeiling = isRecord(card.ceilings) ? card.ceilings[attribute] : undefined;
      const ceiling = rawCeiling === undefined ? 99 : finiteOr(rawCeiling, have);
      next[attribute] = Math.max(have, Math.min(have + raise, Math.min(99, ceiling)));
    } catch {
      // a rating whose reads throw is left exactly as it was
    }
  }
  try {
    return followRatings(next, card);
  } catch {
    return next;
  }
}

/**
 * The trainable ratings an unmet line is made of: athleticism is a blend of four, and the derived ratings a gate may read (handle, off-dribble) are raised
 * by raising what `deriveSubAttributes` builds them from (js/data/players.js). Any other line IS a trainable rating.
 */
const LINE_SOURCES = Object.freeze({
  athleticism: ["speed", "stamina", "steal", "block"],
  handle: ["pass", "speed"],
  offDribble: ["three", "mid", "scoring"],
});
const BODY_AGE_HORIZON = 33; // training stops mattering: the last development budgets are 3-5 points a summer

/**
 * The most points ONE rating can gain before the skill's age limit: his whole development budget over the seasons left (to the skill's own age limit, at
 * most 33), as if all of it went into the ratings he has to raise, split evenly across them. A theoretical bound from the game's own numbers: the aging of
 * the body is not subtracted. It is deliberately generous because the answer it feeds is a hard "no fragments": measured against full careers
 * (scripts/measure/skill-tree-access.mjs, part D) the 45% training share alone wrongly refused 6% of what careers later bought.
 */
export function reachablePoints(card, skillId, raising) {
  if (!isRecord(card) || !nodeOf(skillId) || !Array.isArray(raising)) return 0;
  const limit = retentionGatesFor(card, skillId).find((g) => g.key === "age")?.need;
  const horizon = Math.min(finiteOr(limit, BODY_AGE_HORIZON), BODY_AGE_HORIZON);
  let points = 0;
  const startAge = finiteOr(card.age, 26);
  for (let age = Math.floor(startAge > 0 ? startAge : 26); age < horizon; age += 1) points += developmentBudget(age);
  return points / Math.max(1, raising.length);
}

/** The node's ability checks the card does not meet: [{ key, have, need, kind: "ability" }]. */
const abilityGaps = (card, node) => (Array.isArray(node.gate) ? node.gate : [])
  .filter((check) => isRecord(check) && !checkMet(card, check))
  .map((check) => ({ key: Array.isArray(check.any) ? check.any.join("/") : check.attr, have: Array.isArray(check.any) ? Math.max(...check.any.map((a) => ratingOf(card, a))) : ratingOf(card, check.attr), need: check.min, kind: "ability" }));

const unmetBody = (card, skillId) => retentionGatesFor(card, skillId).filter((g) => !g.met);

/** The trainable ratings a list of unmet lines is made of (athleticism, handle and off-dribble broken into what they are built from), in the order of the lines. */
const raisingOf = (gaps) => [...new Set(gaps.flatMap((g) => g.key.split("/").flatMap((k) => (Object.hasOwn(LINE_SOURCES, k) ? LINE_SOURCES[k] : [k]))).filter((k) => CUSTOM_ATTRIBUTES.includes(k)))];

/** What `skillId` still needs from training: the ratings of its unmet gate lines and body limits (the single definition `skillAccess` and the aimed specialisation, js/reborn/aim.js, both use). [] when nothing is unmet; null for an unknown id. */
export function aimAttributes(card, skillId) {
  const node = nodeOf(skillId);
  return node && isRecord(card) ? raisingOf([...abilityGaps(card, node), ...unmetBody(card, skillId)]) : null;
}

/** One node judged on its own (prerequisite, price and slots aside): { state: now | future | potential | body | exclusive, reasons }. */
function ownAccess(card, node) {
  const id = node.id;
  if (!isLearnableSkill(id)) return { state: ACCESS.EXCLUSIVE, reasons: [{ key: "exclusive" }] };
  if (!meetsHardGates(card, id)) {
    const height = retentionGatesFor(card, id).find((g) => g.key === "height" && !g.met);
    return height ? { state: ACCESS.BODY, reasons: [height] } : { state: ACCESS.EXCLUSIVE, reasons: [{ key: "identity" }] };
  }
  if (gateMet(card, node) && canRetainSkill(card, id)) return { state: ACCESS.NOW, reasons: [] };
  const gaps = [...abilityGaps(card, node), ...unmetBody(card, id)];
  const raising = raisingOf(gaps);
  const grown = atCeilings(card, { gain: reachablePoints(card, id, raising), only: raising });
  if (gateMet(grown, node) && canRetainSkill(grown, id)) return { state: ACCESS.FUTURE, reasons: gaps };
  const reasons = [...abilityGaps(grown, node), ...unmetBody(grown, id)];
  // Age is the one thing that only gets worse: past the limit is a body that no longer fits, not a rating that is too low.
  return { state: reasons.some((r) => r.key === "age") ? ACCESS.BODY : ACCESS.POTENTIAL, reasons };
}

/**
 * Can this career have `skillId`, and if not, WHY, in one of seven states (`ACCESS`):
 *  owned · now (buy it) · future (his ceilings reach it: preparation allowed) · prerequisite (a link of the chain is missing)
 *  · potential (even at his ceilings the ratings fall short) · body (height or age rules him out) · exclusive (an identity skill).
 * A permanent state anywhere up the chain makes the node permanent too (`via` names the link), because every node behind a link he can
 * never hold is unreachable. Returns { state, reasons, via?, missing?, then?, note? } or null for an unknown id.
 */
export function skillAccess(reborn, card, skillId) {
  const node = nodeOf(skillId);
  if (!node || !isRecord(card)) return null;
  const owned = new Set(ownedTreeSkillIds(reborn, card));
  if (owned.has(skillId)) return { state: ACCESS.OWNED, reasons: [] };
  const own = ownAccess(card, node);
  if (PERMANENT_ACCESS.has(own.state)) return own;
  let missing = null;
  for (let up = node.requires; up; up = nodeOf(up)?.requires) {
    if (owned.has(up)) continue;
    missing ??= up;
    const link = ownAccess(card, nodeOf(up));
    if (PERMANENT_ACCESS.has(link.state)) return { state: link.state, reasons: [{ key: "chain", skillId: up }, ...link.reasons], via: up };
  }
  if (missing) return { state: ACCESS.PREREQUISITE, reasons: [{ key: "requires", skillId: missing }], missing, then: own.state };
  const blocker = canUnlock(reborn, card, skillId);
  return blocker === "short" || blocker === "slots-full" ? { ...own, note: blocker } : own;
}

// ---- Build (derived-only label, v1: gates nothing) ----------------------------------------------------------------

/** The tryoutType axis as a branch, for the last tie-break (bigs are judged on the glass and the rim). */
const AXIS_BRANCH = Object.freeze({ big: "paint", defender: "defense", playmaker: "playmaking", scorer: null });

/**
 * The career's Build: the branch with the most owned tree nodes, or null when none are owned yet.
 * Tie → the tied branch holding the most equipped loadout moves; still tied → the tryoutType axis; still tied →
 * branch order. Never stored: re-derived whenever the tree changes, so it can never go stale.
 * @returns {{ branch, zh, en } | null}
 */
export function deriveBuild(reborn, card) {
  const owned = ownedTreeSkillIds(reborn, card);
  if (!owned.length) return null;
  const counts = {};
  for (const id of owned) counts[nodeOf(id).branch] = (counts[nodeOf(id).branch] || 0) + 1;
  const best = Math.max(...Object.values(counts));
  let tied = BRANCH_ORDER.filter((b) => counts[b] === best);
  if (tied.length > 1) {
    let equipped = [];
    try {
      equipped = loadoutOf(isRecord(reborn) ? reborn.player : null).equipped;
    } catch {
      equipped = [];
    }
    const equipCounts = {};
    for (const id of Array.isArray(equipped) ? equipped : []) {
      const branch = nodeOf(id)?.branch;
      if (branch && tied.includes(branch)) equipCounts[branch] = (equipCounts[branch] || 0) + 1;
    }
    const equipBest = Math.max(0, ...Object.values(equipCounts));
    const byEquip = tied.filter((b) => (equipCounts[b] || 0) === equipBest);
    tied = byEquip.length ? byEquip : tied;
  }
  if (tied.length > 1) {
    let type = null;
    try {
      type = isRecord(card) ? tryoutType(card) : null;
    } catch {
      type = null;
    }
    const axis = typeof type === "string" && Object.hasOwn(AXIS_BRANCH, type) ? AXIS_BRANCH[type] : null;
    if (axis && tied.includes(axis)) tied = [axis];
    else if (type === "scorer") {
      // A scorer's axis is a scoring branch: the tied one his ratings back most (paint / mid / three).
      const attr = { paint: "paint", mid: "mid", three: "three" };
      const scored = tied.filter((b) => attr[b]).sort((a, b) => ratingOf(card, attr[b]) - ratingOf(card, attr[a]));
      if (scored.length) tied = [scored[0]];
    }
  }
  const branch = tied[0];
  return { branch, zh: BUILD_NAMES[branch].zh, en: BUILD_NAMES[branch].en };
}
