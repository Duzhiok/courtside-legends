/**
 * Skill tree + Build — S1 data (design docs/implementation/skill-tree-design.md, APPROVED P0 2026-12-02).
 *
 * The 39 non-exclusive, non-passive signature moves in `SKILL_PACKS`, assigned exactly once to six branches by the
 * engine effect they already have. Each branch is a set of linear chains, three tiers at most: a node has exactly
 * one prerequisite (the previous node in its chain) and no cross-branch prerequisites in v1.
 *
 * Out of v1, by the owner's Q1 ruling: the passive traits `iron_lungs` / `positionless` (read by playerMinutes, not
 * moves you fire) and the exclusives `god_mode` / `high_tower` (M4 star-exclusive territory).
 *
 * Prices (owner Q2, supersedes the provisional 2 / 5 / 10): T1 = 2, T2 = 4, T3 = 8 fragments.
 *
 * Ability gates (owner ruling): buying is not unconditional — the player must meet the ability the skill needs, or
 * Build loses meaning. A gate is a list of checks; every check must pass. `{ attr, min }` reads one card attribute;
 * `{ any: [...attrs], min }` reads the best of several (stepback: handle or off-dribble). Where an awakening rule
 * already gates the same skill (signatureAwakening.js), the tree gate matches it, so the two paths never disagree
 * about what the player can do.
 *
 * `interface` is the T3 rule (owner ruling): a tier-3 node hooks to its own REAL execution interface, never a
 * forced offensive finisher. `active` = the M1b active use when equipped (random proc otherwise); `organize` = the
 * AS5 organize seam; `defense` / `rebound` = the engine's own block / steal / rebound proc. A T3 node with no
 * interface is locked, not forced (see `canUnlock` in js/reborn/skillTree.js) — in v1 every T3 has one.
 *
 * `mentor` reserves the mentorship seam (owner Q7): a node a legend teaches is fragment-free. No mentor data is
 * designed here; every node lists `mentor: null` until M4 names one.
 *
 * Pure data: no imports, no engine, no DOM.
 */

export const SKILL_TREE_VERSION = 1;

/** Fragment prices by tier (owner Q2). */
export const TIER_COST = Object.freeze({ 1: 2, 2: 4, 3: 8 });

export const BRANCHES = Object.freeze({
  paint: { zh: "禁区", en: "Paint" },
  mid: { zh: "中距离", en: "Mid-range" },
  three: { zh: "外线", en: "Three" },
  playmaking: { zh: "组织", en: "Playmaking" },
  defense: { zh: "防守", en: "Defense" },
  rebound: { zh: "篮板", en: "Rebound" },
});
export const BRANCH_ORDER = Object.freeze(["paint", "mid", "three", "playmaking", "defense", "rebound"]);

/** Build names: the derived-only label (§4 of the design). Must not collide with skill names. */
export const BUILD_NAMES = Object.freeze({
  paint: { zh: "禁区巨兽", en: "Paint Beast" },
  mid: { zh: "中距离杀手", en: "Mid-Range Killer" },
  three: { zh: "外线炮台", en: "Perimeter Cannon" },
  playmaking: { zh: "球场大脑", en: "Floor General" },
  defense: { zh: "防守大闸", en: "Defensive Anchor" },
  rebound: { zh: "篮板机器", en: "Rebounding Machine" },
});

const gate = (attr, min) => Object.freeze([{ attr, min }]);

/**
 * One row per node. `chain` groups the linear chain; `requires` is the previous node in it (null at the head).
 * `tier` is the node's position in its chain (1..3). `interface` is the skill's real execution interface.
 */
export const SKILL_TREE = Object.freeze([
  // 禁区 Paint — post / paint scoring (zone: paint)
  { id: "bully_step", branch: "paint", tier: 1, chain: "paint-power", requires: null, gate: gate("paint", 50), interface: "active", mentor: null },
  { id: "mountain_slam", branch: "paint", tier: 2, chain: "paint-power", requires: "bully_step", gate: gate("paint", 58), interface: "active", mentor: null },
  { id: "poster_slam", branch: "paint", tier: 3, chain: "paint-power", requires: "mountain_slam", gate: gate("paint", 66), interface: "active", mentor: null },
  { id: "rim_rush", branch: "paint", tier: 1, chain: "paint-speed", requires: null, gate: gate("paint", 50), interface: "active", mentor: null },
  { id: "giant_stride", branch: "paint", tier: 2, chain: "paint-speed", requires: "rim_rush", gate: gate("paint", 58), interface: "active", mentor: null },
  { id: "coast_to_coast", branch: "paint", tier: 3, chain: "paint-speed", requires: "giant_stride", gate: gate("paint", 66), interface: "active", mentor: null },
  { id: "teardrop", branch: "paint", tier: 1, chain: "paint-craft", requires: null, gate: gate("paint", 50), interface: "active", mentor: null },
  { id: "euro_step", branch: "paint", tier: 2, chain: "paint-craft", requires: "teardrop", gate: gate("paint", 58), interface: "active", mentor: null },
  { id: "dream_shake", branch: "paint", tier: 3, chain: "paint-craft", requires: "euro_step", gate: gate("paint", 66), interface: "active", mentor: null },
  { id: "high_floater", branch: "paint", tier: 1, chain: "paint-touch", requires: null, gate: gate("paint", 50), interface: "active", mentor: null },
  { id: "lob_finisher", branch: "paint", tier: 2, chain: "paint-touch", requires: "high_floater", gate: gate("paint", 58), interface: "active", mentor: null },
  { id: "rim_wrecker", branch: "paint", tier: 3, chain: "paint-touch", requires: "lob_finisher", gate: gate("paint", 66), interface: "active", mentor: null },
  { id: "uncle_drew", branch: "paint", tier: 1, chain: "paint-handle", requires: null, gate: gate("paint", 50), interface: "active", mentor: null },
  { id: "big_dipper", branch: "paint", tier: 2, chain: "paint-handle", requires: "uncle_drew", gate: gate("paint", 58), interface: "active", mentor: null },
  // 中距离 Mid — mid-range scoring (zone: mid; one_leg_fade has no zone in the catalogue, it is a fadeaway — mid)
  { id: "lean_in_jumper", branch: "mid", tier: 1, chain: "mid-create", requires: null, gate: gate("mid", 50), interface: "active", mentor: null },
  { id: "crossover", branch: "mid", tier: 2, chain: "mid-create", requires: "lean_in_jumper", gate: gate("mid", 58), interface: "active", mentor: null },
  { id: "midrange_assassin", branch: "mid", tier: 3, chain: "mid-create", requires: "crossover", gate: gate("mid", 66), interface: "active", mentor: null },
  { id: "bank_45", branch: "mid", tier: 1, chain: "mid-post", requires: null, gate: gate("mid", 50), interface: "active", mentor: null },
  { id: "skyhook", branch: "mid", tier: 2, chain: "mid-post", requires: "bank_45", gate: gate("mid", 58), interface: "active", mentor: null },
  { id: "dirk_fade", branch: "mid", tier: 3, chain: "mid-post", requires: "skyhook", gate: gate("mid", 66), interface: "active", mentor: null },
  { id: "slowmo", branch: "mid", tier: 1, chain: "mid-fade", requires: null, gate: gate("mid", 50), interface: "active", mentor: null },
  // fadeaway's awakening gate is mid >= 64 (signatureAwakening.js ZONE_MOVES): the tree matches it, so the two paths agree.
  { id: "fadeaway", branch: "mid", tier: 2, chain: "mid-fade", requires: "slowmo", gate: gate("mid", 64), interface: "active", mentor: null },
  { id: "one_leg_fade", branch: "mid", tier: 3, chain: "mid-fade", requires: "fadeaway", gate: gate("mid", 66), interface: "active", mentor: null },
  { id: "soft_touch", branch: "mid", tier: 1, chain: "mid-touch", requires: null, gate: gate("mid", 50), interface: "active", mentor: null },
  // 外线 Three — three-point scoring (zone: three)
  { id: "splash_spot", branch: "three", tier: 1, chain: "three-catch", requires: null, gate: gate("three", 45), interface: "active", mentor: null },
  // stepback's awakening gate is three >= 56 and handle/off-dribble >= 56: the tree matches it.
  { id: "stepback", branch: "three", tier: 2, chain: "three-catch", requires: "splash_spot", gate: Object.freeze([{ attr: "three", min: 56 }, { any: Object.freeze(["handle", "offDribble"]), min: 56 }]), interface: "active", mentor: null },
  { id: "logo_range", branch: "three", tier: 3, chain: "three-catch", requires: "stepback", gate: gate("three", 65), interface: "active", mentor: null },
  { id: "big_shot", branch: "three", tier: 1, chain: "three-clutch", requires: null, gate: gate("three", 45), interface: "active", mentor: null },
  { id: "dame_time", branch: "three", tier: 2, chain: "three-clutch", requires: "big_shot", gate: gate("three", 55), interface: "active", mentor: null },
  // 组织 Playmaking — pass / organize passives, used through the AS5 organize seam, not the shot seam
  { id: "clean_dime", branch: "playmaking", tier: 1, chain: "play-dime", requires: null, gate: gate("pass", 50), interface: "organize", mentor: null },
  { id: "blind_pass", branch: "playmaking", tier: 2, chain: "play-dime", requires: "clean_dime", gate: gate("pass", 58), interface: "organize", mentor: null },
  { id: "pnr_master", branch: "playmaking", tier: 3, chain: "play-dime", requires: "blind_pass", gate: gate("pass", 66), interface: "organize", mentor: null },
  // screen_master's awakening gate is strength >= 60; the tree's T1 floor is 55 (a head node is easier to start than to prove).
  { id: "screen_master", branch: "playmaking", tier: 1, chain: "play-screen", requires: null, gate: gate("strength", 55), interface: "organize", mentor: null },
  // 防守 Defense — block / steal procs (the engine's own defensive interface, never an offensive finisher)
  { id: "glove", branch: "defense", tier: 1, chain: "def-glove", requires: null, gate: gate("steal", 50), interface: "defense", mentor: null },
  { id: "death_wrap", branch: "defense", tier: 2, chain: "def-glove", requires: "glove", gate: gate("steal", 60), interface: "defense", mentor: null },
  { id: "chase_down_block", branch: "defense", tier: 3, chain: "def-glove", requires: "death_wrap", gate: gate("block", 65), interface: "defense", mentor: null },
  { id: "not_in_my_house", branch: "defense", tier: 1, chain: "def-rim", requires: null, gate: gate("block", 55), interface: "defense", mentor: null },
  // 篮板 Rebound — rebound procs
  // board_man's awakening gate is rebound >= 62: the tree matches it.
  { id: "board_man", branch: "rebound", tier: 1, chain: "reb-glass", requires: null, gate: gate("rebound", 62), interface: "rebound", mentor: null },
  { id: "rebound_maniac", branch: "rebound", tier: 2, chain: "reb-glass", requires: "board_man", gate: gate("rebound", 70), interface: "rebound", mentor: null },
]);

export const SKILL_TREE_BY_ID = Object.freeze(Object.fromEntries(SKILL_TREE.map((n) => [n.id, n])));
