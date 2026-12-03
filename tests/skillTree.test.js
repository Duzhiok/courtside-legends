/**
 * Skill tree + Build — S1 data + S2 unlock rules (design docs/implementation/skill-tree-design.md, APPROVED P0).
 * Pure rules: synthetic cards + synthetic reborn states, no sim, no DOM. Prices are the owner's Q2 ruling
 * (T1 = 2, T2 = 4, T3 = 8), not the doc's provisional 2 / 5 / 10.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { SKILL_PACKS } from "../js/data/skills.js";
import { BRANCH_ORDER, SKILL_TREE, SKILL_TREE_BY_ID, TIER_COST } from "../js/data/skillTree.js";
import {
  canUnlock,
  deriveBuild,
  evidenceBlockedSkillIds,
  gateMet,
  nodeCost,
  ownedTreeSkillIds,
  recordEvidenceUnlock,
  treeSkillIds,
  treeStateOf,
  unlock,
} from "../js/reborn/skillTree.js";
import { createAwakeningState, recordGame } from "../js/career/player/signatureAwakening.js";
import { settleSkills } from "../js/reborn/skillSettle.js";

/** Athletic enough to retain every tree node (see SKILL_ATHLETE_GATES): speed 80, strength 88, block 80, ath ~79. */
const ATHLETE = {
  skills: [], age: 22, heightCm: 211, speed: 80, stamina: 85, steal: 65, block: 80, strength: 88,
  paint: 72, mid: 68, three: 70, pass: 70, defense: 70, rebound: 72, handle: 70, offDribble: 70,
  intangibles: { motor: 75 },
};
const card = (over = {}) => ({ ...ATHLETE, skills: [], ...over });
const reborn = (balance = 0, extra = {}) => ({
  player: {
    seasonYear: 1997,
    fragments: { balance, history: [] },
    awakening: createAwakeningState(1997),
    loadout: { equipped: [] },
    ...extra,
  },
});

// ---- S1: the data table ------------------------------------------------------------------------------------------

test("S1: the 39 non-exclusive, non-passive signatures are assigned exactly once, by branch", () => {
  const inScope = Object.values(SKILL_PACKS)
    .filter((p) => p.signature && !p.exclusive && p.id !== "iron_lungs" && p.id !== "positionless")
    .map((p) => p.id);
  assert.equal(inScope.length, 39, "43 signatures − 2 exclusive − 2 passive traits = 39 in scope");
  assert.equal(SKILL_TREE.length, 39);
  assert.deepEqual([...SKILL_TREE.map((n) => n.id)].sort(), [...inScope].sort());
  assert.equal(new Set(SKILL_TREE.map((n) => n.id)).size, 39, "no node assigned twice");
  const perBranch = {};
  for (const n of SKILL_TREE) perBranch[n.branch] = (perBranch[n.branch] || 0) + 1;
  assert.deepEqual(perBranch, { paint: 14, mid: 10, three: 5, playmaking: 4, defense: 4, rebound: 2 });
  assert.deepEqual([...new Set(SKILL_TREE.map((n) => n.branch))].sort(), [...BRANCH_ORDER].sort());
  for (const id of ["god_mode", "high_tower", "iron_lungs", "positionless"]) assert.equal(SKILL_TREE_BY_ID[id], undefined, `${id} stays out of v1`);
});

test("S1: chains are linear, tiers are chain positions, no cycles, every node has a gate and a real interface", () => {
  const byChain = {};
  for (const n of SKILL_TREE) (byChain[n.chain] = byChain[n.chain] || []).push(n);
  for (const [chain, nodes] of Object.entries(byChain)) {
    const heads = nodes.filter((n) => !n.requires);
    assert.equal(heads.length, 1, `${chain} has exactly one head`);
    assert.equal(heads[0].tier, 1);
    const sorted = [...nodes].sort((a, b) => a.tier - b.tier);
    for (let i = 0; i < sorted.length; i++) {
      assert.equal(sorted[i].tier, i + 1, `${chain} tier ${i + 1} is ${sorted[i].id}`);
      if (i > 0) assert.equal(sorted[i].requires, sorted[i - 1].id, `${sorted[i].id} requires the previous node`);
      assert.equal(sorted[i].branch, sorted[0].branch, "a chain never crosses branches");
      assert.ok(Array.isArray(sorted[i].gate) && sorted[i].gate.length > 0, `${sorted[i].id} has an ability gate`);
      assert.ok(sorted[i].interface, `${sorted[i].id} has a real execution interface`);
      assert.equal(sorted[i].mentor, null, "mentorship seam reserved, no mentor data in v1");
    }
    assert.ok(sorted.length <= 3, `${chain} is at most three tiers`);
  }
  assert.deepEqual(TIER_COST, { 1: 2, 2: 4, 3: 8 }, "owner Q2 prices, superseding the provisional 2 / 5 / 10");
  assert.equal(nodeCost(SKILL_TREE_BY_ID.poster_slam), 8);
  assert.equal(nodeCost(SKILL_TREE_BY_ID.poster_slam, "mentor"), 0, "mentorship is fragment-free");
  assert.equal(nodeCost(SKILL_TREE_BY_ID.poster_slam, "evidence"), 0, "evidence awakening is free");
});

// ---- S2: canUnlock -------------------------------------------------------------------------------------------------

test("S2: a T1 node is available when the gate is met and the fragments are there; short of fragments it is not", () => {
  const r = reborn(2);
  assert.equal(canUnlock(r, card(), "bully_step"), null);
  assert.equal(canUnlock(reborn(1), card(), "bully_step"), "short");
  assert.equal(canUnlock(r, card(), "no_such_skill"), "unknown");
});

test("S2: ability gates bite — a center with 35 three cannot buy deep threes", () => {
  const big = card({ three: 35, paint: 80, rebound: 80 });
  assert.equal(canUnlock(reborn(10), big, "splash_spot"), "gate");
  assert.equal(gateMet(big, SKILL_TREE_BY_ID.splash_spot), false);
  assert.equal(canUnlock(reborn(10), big, "bully_step"), null, "the same card can buy paint");
  const noHandle = card({ three: 70, handle: 40, offDribble: 40, skills: ["splash_spot"] });
  assert.equal(canUnlock(reborn(10), noHandle, "stepback"), "gate", "stepback also needs handle or off-dribble");
  assert.equal(canUnlock(reborn(10), card({ three: 70, handle: 40, offDribble: 60 }), "stepback"), "prerequisite", "the handle side passes; the chain is what blocks it now");
});

test("S2: the chain prerequisite binds — no jumping to T2/T3, and an awakened skill satisfies it", () => {
  const r = reborn(20);
  assert.equal(canUnlock(r, card(), "mountain_slam"), "prerequisite");
  assert.equal(canUnlock(r, card(), "poster_slam"), "prerequisite");
  const afterT1 = unlock(r, card(), "bully_step");
  assert.equal(canUnlock(afterT1, card(), "mountain_slam"), null);
  assert.equal(canUnlock(afterT1, card({ skills: ["teardrop"] }), "euro_step"), null, "owning the prerequisite on the card (awakened) counts");
  assert.equal(canUnlock(r, card({ skills: ["teardrop"] }), "dream_shake"), "prerequisite", "owning T1 does not skip T2");
});

test("S2: a T3 with no real interface stays locked instead of being forced into a finisher", () => {
  const nodes = SKILL_TREE.map((n) => (n.id === "poster_slam" ? { ...n, interface: null } : n));
  const owned = reborn(20, { skillTree: { version: 1, unlocked: [{ skillId: "bully_step", source: "tree" }, { skillId: "mountain_slam", source: "tree" }] } });
  assert.equal(canUnlock(owned, card(), "poster_slam", { nodes }), "no-interface");
  assert.equal(canUnlock(owned, card(), "poster_slam"), null, "with its real interface it unlocks");
});

test("S2: retention and skill slots — buying must guarantee the skill lands on the card", () => {
  const slow = card({ speed: 50, stamina: 60, steal: 40, block: 70, strength: 60, intangibles: { motor: 50 } });
  const owned = reborn(20, { skillTree: { version: 1, unlocked: [{ skillId: "glove", source: "tree" }, { skillId: "death_wrap", source: "tree" }] } });
  assert.equal(canUnlock(owned, slow, "chase_down_block"), "retain", "a slow defender cannot keep a chase-down block");
  const full = card({ skills: ["a", "b", "c", "d", "e", "f", "g"] });
  assert.equal(canUnlock(reborn(20), full, "bully_step"), "slots-full");
});

// ---- S2: unlock ----------------------------------------------------------------------------------------------------

test("S2: unlock spends fragments, records provenance, is idempotent, and never mutates its input", () => {
  const r = reborn(10);
  const bought = unlock(r, card(), "bully_step");
  assert.equal(bought.player.fragments.balance, 8, "T1 costs 2");
  assert.deepEqual(treeSkillIds(bought), ["bully_step"]);
  assert.deepEqual(treeStateOf(bought).unlocked[0].source, "tree");
  assert.equal(r.player.fragments.balance, 10, "input untouched");
  assert.equal(treeSkillIds(r).length, 0);
  const again = unlock(bought, card(), "bully_step");
  assert.equal(again, bought, "already owned: the same state back, no second charge");
  const t2 = unlock(bought, card(), "mountain_slam");
  assert.equal(t2.player.fragments.balance, 4, "T2 costs 4");
  assert.deepEqual(treeSkillIds(t2), ["bully_step", "mountain_slam"]);
  assert.throws(() => unlock(r, card(), "mountain_slam"), /prerequisite/);
  assert.throws(() => unlock(reborn(1), card(), "bully_step"), /short/);
});

test("S2: mentorship is fragment-free but still needs the prerequisite and the gate (seam only, no mentor data)", () => {
  const r = reborn(0);
  assert.throws(() => unlock(r, card(), "mountain_slam", { via: "mentor" }), /prerequisite/);
  const taught = unlock(r, card(), "bully_step", { via: "mentor" });
  assert.equal(taught.player.fragments.balance, 0, "no fragments spent");
  assert.equal(treeStateOf(taught).unlocked[0].source, "mentor");
  assert.throws(() => unlock(reborn(0), card({ paint: 30 }), "bully_step", { via: "mentor" }), /gate/);
});

test("S2: an old save without a tree ledger reads as empty and unlocks fine", () => {
  const old = { player: { fragments: { balance: 5, history: [] } } };
  assert.deepEqual(treeStateOf(old), { version: 1, unlocked: [] });
  assert.deepEqual(treeStateOf({}), { version: 1, unlocked: [] });
  const bought = unlock(old, card(), "bully_step");
  assert.equal(bought.player.fragments.balance, 3);
});

// ---- evidence: free AND prerequisite-bound ------------------------------------------------------------------------

test("S2: evidence awakening is recorded free with provenance, once", () => {
  const r = reborn(0);
  const rec = recordEvidenceUnlock(r, "board_man", { game: 3, season: 1997 });
  assert.equal(rec.source, "evidence");
  assert.deepEqual(treeSkillIds(r), ["board_man"]);
  assert.equal(r.player.fragments.balance, 0, "evidence costs nothing");
  assert.equal(recordEvidenceUnlock(r, "board_man"), null, "recorded once");
  assert.equal(recordEvidenceUnlock(r, "god_mode"), null, "not a tree node");
  const funded = { ...r, player: { ...r.player, fragments: { balance: 10, history: [] } } };
  assert.equal(canUnlock(funded, card(), "rebound_maniac"), null, "evidence satisfies the prerequisite for the next node");
});

test("S2: evidenceBlockedSkillIds lists exactly the nodes whose chain head is not owned", () => {
  const blocked = evidenceBlockedSkillIds(reborn(0), card());
  assert.equal(blocked.has("mountain_slam"), true);
  assert.equal(blocked.has("bully_step"), false, "a head node is never blocked");
  assert.equal(blocked.has("board_man"), false);
  const withT1 = reborn(0, { skillTree: { version: 1, unlocked: [{ skillId: "bully_step", source: "tree" }] } });
  assert.equal(evidenceBlockedSkillIds(withT1, card()).has("mountain_slam"), false);
});

const ev = (game, over = {}) => ({ game, season: 1997, min: 30, blk: 0, reb: 0, ast: 0, tov: 0, clutchMade: false, clutchGameWinner: false, ...over });
const dreamEvidence = [ev(1, { paintSelfMade: 2 }), ev(2, { paintSelfMade: 2 }), ev(3, { paintSelfMade: 2 }), ev(4, { paintSelfMade: 3 })];
const dreamCard = card({ playPos: "C", paint: 70, strength: 60 });

test("S2: recordGame's canAwaken gate — dream_shake evidence cannot fire without euro_step, and can with it", () => {
  let s = createAwakeningState(1997);
  for (const e of dreamEvidence) s = recordGame(s, { evidence: e, card: dreamCard, canAwaken: (id) => id !== "dream_shake" }).state;
  assert.deepEqual(s.awakened, [], "gated: the evidence accumulates but nothing fires");
  assert.deepEqual(s.ready, [], "gated: the rule cannot even complete");
  let s2 = createAwakeningState(1997);
  for (const e of dreamEvidence) s2 = recordGame(s2, { evidence: e, card: dreamCard, canAwaken: () => true }).state;
  assert.deepEqual(s2.awakened.map((a) => a.skillId), ["dream_shake"]);
});

test("S2: settleSkills with the tree on — a gated awakening never fires, an ungated one lands in the tree ledger", () => {
  const reportFor = (game) => ({
    gameId: `g${game}`, game, year: 1997, won: true, score: { home: 100, away: 90 },
    line: { min: 30, zones: { paint: { sm: game === 4 ? 3 : 2 }, mid: {}, three: {} } },
  });
  const cardFor = () => dreamCard;
  // No prerequisite: four games of dream_shake evidence, nothing fires, nothing is recorded.
  const gated = reborn(0);
  for (let g = 1; g <= 4; g++) settleSkills(gated, reportFor(g), cardFor, { skillTree: true });
  assert.deepEqual(gated.player.awakening.awakened, []);
  assert.deepEqual(treeSkillIds(gated), []);
  // With euro_step owned on the card: the same evidence fires and is recorded as evidence, free.
  const open = reborn(0);
  const cardWithPrereq = () => ({ ...dreamCard, skills: ["euro_step"] });
  for (let g = 1; g <= 4; g++) settleSkills(open, reportFor(g), cardWithPrereq, { skillTree: true });
  assert.deepEqual(open.player.awakening.awakened.map((a) => a.skillId), ["dream_shake"]);
  assert.deepEqual(treeStateOf(open).unlocked.map((u) => [u.skillId, u.source]), [["dream_shake", "evidence"]]);
  assert.equal(open.player.fragments.balance, 0);
  // With the tree off: the gate does not exist — the same evidence fires exactly as before the tree.
  const off = reborn(0);
  for (let g = 1; g <= 4; g++) settleSkills(off, reportFor(g), cardFor, { skillTree: false });
  assert.deepEqual(off.player.awakening.awakened.map((a) => a.skillId), ["dream_shake"]);
  assert.deepEqual(treeSkillIds(off), [], "no tree ledger when the experiment is off");
});

// ---- Build (derived-only label) -----------------------------------------------------------------------------------

test("Build: null until the first node is owned; the branch with the most nodes wins", () => {
  assert.equal(deriveBuild(reborn(0), card()), null);
  const one = unlock(reborn(10), card(), "bully_step");
  assert.deepEqual(deriveBuild(one, card()), { branch: "paint", zh: "禁区巨兽", en: "Paint Beast" });
  const twoPaint = unlock(unlock(reborn(10), card(), "bully_step"), card(), "mountain_slam");
  const mixed = unlock(twoPaint, card(), "splash_spot");
  assert.equal(deriveBuild(mixed, card()).branch, "paint", "2 paint vs 1 three");
});

test("Build: a tie goes to the branch holding the most equipped loadout moves, then to the tryoutType axis", () => {
  const tied = unlock(unlock(reborn(10), card(), "bully_step"), card(), "splash_spot");
  // No loadout: a scorer whose paint (72) beats his three (70) leans paint.
  assert.equal(deriveBuild(tied, card()).branch, "paint");
  // Equip the three: the loadout breaks the tie for three.
  const equipped = { ...tied, player: { ...tied.player, loadout: { equipped: ["splash_spot"] } } };
  assert.equal(deriveBuild(equipped, card()).branch, "three");
  // A defender-typed card with no loadout leans defense on the axis.
  const defender = card({ pos: "PG", scoring: 40, three: 40, mid: 40, paint: 55, pass: 45, handle: 45, defense: 80, perimDef: 80, interiorDef: 70, steal: 70, block: 40 });
  const tiedDef = unlock(unlock(reborn(10), defender, "bully_step"), defender, "glove");
  assert.equal(deriveBuild(tiedDef, defender).branch, "defense", "tryoutType defender breaks the tie");
});

test("Build: owned-by-any-path counts — an awakened node on the card builds the label without a purchase", () => {
  assert.equal(deriveBuild(reborn(0), card({ skills: ["board_man", "rebound_maniac"] })).branch, "rebound");
  assert.deepEqual(ownedTreeSkillIds(reborn(0), card({ skills: ["board_man"] })), ["board_man"]);
});
