/**
 * Soul Awakening S1 — card-face breakthrough readout, derived only.
 *
 * Pure module: it reads the account and the card and returns facts. It
 * stores nothing, spends nothing, grants nothing, and never changes an OVR.
 * The view (paintCollectionGrid) calls breakthroughFootHtml() only when
 * `?exp=breakthrough` is on; with the switch off the wall HTML is
 * byte-for-byte what it was (the helper returns "" — see the paired test).
 *
 * What the readout shows, per owned card:
 *   1. stars — merges / ★5, from account.cardMods[cardId].merges;
 *   2. souls — that person's banked souls vs the tier price, from
 *      account.gacha.souls[bref] (person-locked, stable bref only);
 *   3. cultivation — what the save can actually verify (see
 *      cultivationRecord): the last <=5 ranked games' form lines, 本命
 *      growth levels, training evidence, epiphany skills. Anything the
 *      save does not record is shown as "no record", never backfilled
 *      (an old save with no form / no training / no growth is "no record",
 *      not zeros presented as history).
 *
 * Tier mapping: PROPOSAL (design doc §9), not decided. Change
 * BREAKTHROUGH_TIERS only — the mapping is one table.
 *
 * S2 (shipped 2026-12-03): the breakthrough itself — per-card state in
 * `cardMods[id].breakthrough` (+ `mod.breakthroughSkill`, the independent
 * soul-signature slot), tiered soul cost, the cultivation condition, the
 * skill grant, atomic + idempotent settlement, and the wall button behind
 * the same `?exp=breakthrough` flag. No OVR change, no 6th star, no gold
 * buys breakthrough. See the design doc §5.3 for the exact rules.
 *
 * S3 (shipped 2026-12-03): the three-tier grant (exclusive → style-shared
 * → compatible pool, gift pool only as the last resort), the Q7 migration
 * (an already-owned grant moves out of `mod.skills` into the independent
 * breakthrough slot and frees the regular slot — including lazy migration
 * of S2 cards on resolve), and the full pre-breakthrough preview (tier /
 * source label, effect, price, souls-after, slot consequence, migration
 * flag) shown in the wall confirm dialog. See the design doc §5.4.
 */
import { bandOf, MAX_STARS } from "./gacha.js";
import { overall, PLAYERS } from "./players.js";
import { resolvePlayers, saveAccount } from "./account.js";
import { learnableSkills } from "./accountRecycle.js";
import {
  AURA_HOLDERS,
  SEASON_SIGNATURE_SKILLS,
  SIGNATURE_SKILLS,
  SKILL_PACKS,
  canRetainSkill,
  skillDesc,
  traitSkillsOf,
} from "./skills.js";
import { BRANCH_ORDER, SKILL_TREE } from "./skillTree.js";
import { skillNameL, TL } from "../i18n.js";

/** Owner's four tiers -> the existing gacha bands. PROPOSAL — see §9. */
export const BREAKTHROUGH_TIERS = Object.freeze({
  common: { price: 3, bands: ["common"], zh: "普通", en: "Common" },
  elite: { price: 5, bands: ["rotation", "starter"], zh: "精英", en: "Elite" },
  allstar: { price: 8, bands: ["allstar", "superstar"], zh: "全明星", en: "All-Star" },
  legend: { price: 12, bands: ["legend", "myth"], zh: "传奇", en: "Legend" },
});
const TIER_OF_BAND = {};
for (const [tierId, t] of Object.entries(BREAKTHROUGH_TIERS)) {
  for (const b of t.bands) TIER_OF_BAND[b] = tierId;
}

/** The tier a card belongs to, by its band (OVR). Unknown band -> common. */
export function tierOfCard(card, ovrOf) {
  const band = bandOf(ovrOf(card));
  return TIER_OF_BAND[band?.id] || "common";
}

export function tierPrice(tierId) {
  return BREAKTHROUGH_TIERS[tierId]?.price ?? BREAKTHROUGH_TIERS.common.price;
}

/** Souls banked for that person (bref = the stable person id). Missing -> 0. */
export function soulsOf(account, bref) {
  if (!bref) return 0;
  const n = account?.gacha?.souls?.[bref];
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}

/** Stars on that card (merges 0..5). Missing mod -> 0. */
export function starsOf(account, cardId) {
  const merges = account?.cardMods?.[cardId]?.merges || 0;
  return Math.min(MAX_STARS, Math.max(0, Math.floor(merges) || 0));
}

// Pool lookups, cached per pool array (the wall calls this per card).
const _poolIndex = new WeakMap();
function poolIndex(pool) {
  let hit = _poolIndex.get(pool);
  if (!hit) {
    const brefById = new Map(pool.map((p) => [p.id, p.bref]));
    const totalByBref = new Map();
    for (const p of pool) totalByBref.set(p.bref, (totalByBref.get(p.bref) || 0) + 1);
    hit = { brefById, totalByBref };
    _poolIndex.set(pool, hit);
  }
  return hit;
}

/** { owned, total } season versions of that person. Owned counts this binder. */
export function versionsOf(account, bref, pool) {
  const { brefById, totalByBref } = poolIndex(pool);
  let owned = 0;
  for (const id of account?.playerIds || []) {
    if (brefById.get(id) === bref) owned += 1;
  }
  return { owned, total: totalByBref.get(bref) || 0 };
}

// Per-game contribution stats a form line carries (epiphany.js formLine).
const CULT_STATS = ["pts", "reb", "ast", "stl", "blk"];
const CULT_LABEL = {
  pts: ["得分", "scoring"],
  reb: ["篮板", "rebounding"],
  ast: ["组织", "playmaking"],
  stl: ["抢断", "steals"],
  blk: ["盖帽", "blocks"],
};

/**
 * The cultivation evidence the save can verify for one card — nothing else.
 * form: the last <=5 ranked games (epiphany.js FORM_KEEP), with per-game
 *   averages and the strongest contribution (no threshold here — S2 sets the
 *   per-role thresholds; S1 only surfaces what is recorded).
 * growth: 本命 growth levels (0 when the card is not the favourite).
 * trained: any training bonus / learned training skill / study progress on
 *   the card, or a completed training log entry for it (log keeps the last
 *   12 — a lower bound, never a lifetime count), or a session in flight.
 * epiphany: skills learned through epiphany (0..2).
 * hasRecord: false exactly when the save holds nothing at all for the card
 *   (old saves, or a card never played / trained / grown).
 */
export function cultivationRecord(account, cardId) {
  const mod = account?.cardMods?.[cardId] || null;
  const empty = {
    hasRecord: false, games: 0, perGame: null, topStat: null,
    growthLevels: 0, trained: false, trainingLog: 0, epiphany: 0,
  };
  if (!mod) return empty;
  const form = Array.isArray(mod.form) ? mod.form : [];
  let perGame = null;
  let topStat = null;
  if (form.length) {
    perGame = {};
    for (const k of CULT_STATS) {
      perGame[k] = form.reduce((s, g) => s + (Number(g[k]) || 0), 0) / form.length;
    }
    const best = CULT_STATS.reduce((a, b) => (perGame[b] > perGame[a] ? b : a), CULT_STATS[0]);
    if (perGame[best] > 0) topStat = { key: best, perGame: perGame[best] };
  }
  const training = mod.training || {};
  const trainedAttrs = Object.values(training.attrs || {}).some((n) => (Number(n) || 0) > 0);
  const trainedSkills = (training.skills || []).length > 0;
  const trainedProgress = Object.keys(training.progress || {}).length > 0;
  const trainingLog = (account?.training?.log || []).filter((e) => e.playerId === cardId).length;
  const trainingNow = (account?.training?.sessions || []).some((s) => s.playerId === cardId);
  const trained = trainedAttrs || trainedSkills || trainedProgress || trainingLog > 0 || trainingNow;
  const growthLevels = Math.max(0, Math.floor(mod.growth?.levels || 0));
  const epiphany = (mod.epiphany || []).length;
  const hasRecord = form.length > 0 || growthLevels > 0 || trained || epiphany > 0;
  return { hasRecord, games: form.length, perGame, topStat, growthLevels, trained, trainingLog, epiphany };
}

/**
 * The full readout for one owned card. Pure derive — no stored state, no
 * spending, no granting. `pool` is the catalog (PLAYERS); `ovrOf` the OVR
 * function the caller already uses.
 */
export function breakthroughReadout(account, card, { pool, ovrOf }) {
  const tier = tierOfCard(card, ovrOf);
  const price = tierPrice(tier);
  const souls = soulsOf(account, card.bref);
  const stars = starsOf(account, card.id);
  const { owned, total } = versionsOf(account, card.bref, pool);
  const cultivation = cultivationRecord(account, card.id);
  return {
    cardId: card.id,
    bref: card.bref,
    tier,
    tierLabel: BREAKTHROUGH_TIERS[tier],
    price,
    souls,
    soulsShort: Math.max(0, price - souls),
    stars,
    maxStars: MAX_STARS,
    versionsOwned: owned,
    versionsTotal: total,
    cultivation,
    legs: {
      stars: stars >= MAX_STARS,
      souls: souls >= price,
      cultivation: cultivation.hasRecord ? "recorded" : "none",
    },
  };
}

function fmt1(n) {
  return (Math.round(n * 10) / 10).toString();
}

/** One readout line for the card foot, or "" when the switch is off. */
export function breakthroughFootHtml(account, card, { pool, ovrOf, on = false, lang = "zh" } = {}) {
  if (!on) return "";
  const r = breakthroughReadout(account, card, { pool, ovrOf });
  const en = lang === "en";
  const t = (zh, e) => TL(lang, zh, e);
  const stars = r.legs.stars
    ? t(`★${r.stars} 已满`, `★${r.stars} maxed`)
    : t(`★${r.stars}/${r.maxStars}`, `★${r.stars}/${r.maxStars}`);
  const souls = r.legs.souls
    ? t(`球魂 ${r.souls}/${r.price}`, `Souls ${r.souls}/${r.price}`)
    : t(`球魂 ${r.souls}/${r.price}（还差 ${r.soulsShort}）`, `Souls ${r.souls}/${r.price} (need ${r.soulsShort} more)`);
  const versions = t(`版本 ${r.versionsOwned}/${r.versionsTotal}`, `Versions ${r.versionsOwned}/${r.versionsTotal}`);
  const tierName = en ? r.tierLabel.en : r.tierLabel.zh;
  const line1 = `${t("突破", "Breakthrough")} · ${tierName} ${r.price}${t("球魂", " souls")}：${stars} · ${souls} · ${versions}`;
  const c = r.cultivation;
  let line2;
  const broken = breakthroughOf(account, card.id);
  if (broken) {
    const pack = SKILL_PACKS[broken.skillId];
    const skillName = pack ? skillNameL(pack.name, lang) : broken.skillId;
    line2 = t(`✦ 已突破 · 获得「${skillName}」`, `✦ Broken through · gained ${skillName}`);
  } else if (!c.hasRecord) {
    line2 = t("培养：无记录（打排位、训练或设为本命会留下记录）", "Growth: no record yet (ranked games, training, or setting a favourite leaves one)");
  } else {
    const bits = [];
    if (c.games) {
      const pg = c.perGame;
      bits.push(t(`最近${c.games}场 场均 ${fmt1(pg.pts)}分 ${fmt1(pg.reb)}板 ${fmt1(pg.ast)}助`, `Last ${c.games} games: ${fmt1(pg.pts)} pts / ${fmt1(pg.reb)} reb / ${fmt1(pg.ast)} ast`));
      if (c.topStat) {
        const [zh, e] = CULT_LABEL[c.topStat.key];
        bits.push(t(`最强：${zh}`, `Strongest: ${e}`));
      }
    }
    if (c.growthLevels) bits.push(t(`本命 Lv.${c.growthLevels}`, `Favourite Lv.${c.growthLevels}`));
    if (c.trained) bits.push(t("已训练", "Trained"));
    if (c.epiphany) bits.push(t(`领悟 ${c.epiphany} 技`, `Epiphany ×${c.epiphany}`));
    line2 = `${t("培养", "Growth")}：${bits.join(" · ")}`;
  }
  return `<div class="breakthrough-readout"><div>${line1}</div><div class="tiny">${line2}</div></div>`;
}

/* ------------------------------------------------------------------ */
/* S2 — the breakthrough itself (design doc §5.3).                     */
/*                                                                     */
/* State (per CARD id, never per bref — one person's season cards each */
/* carry their own breakthrough; old cards simply have no field, no    */
/* backfill):                                                          */
/*   cardMods[id].breakthrough = { at, skillId, tier, price }         */
/*   cardMods[id].breakthroughSkill = skillId   (independent soul-     */
/*     signature slot — see applyCardMods; never counted toward the    */
/*     7 regular slots, never stored in mod.skills)                    */
/*   account.breakthroughLog = [{ cardId, bref, skillId, tier, price, */
/*     at }] — the permanent record; it survives the card being        */
/*     recycled (recycling deletes cardMods[id], like the codex).      */
/*                                                                     */
/* Cultivation condition (EXACT rule, Q1/Q8): the card meets it iff   */
/* ANY ONE of these verifiable records exists — a form record (last    */
/* <=5 ranked games), a growth record (本命), a training record, or    */
/* an epiphany record. That is exactly cultivationRecord().hasRecord.  */
/* No per-role thresholds, no lifetime accumulator, no minimum games:  */
/* the 5-game window is never used to fake lifetime totals, and a     */
/* missing record is "no record", never zero history. Q8: every       */
/* verifiable history is honoured, so a veteran can break through on  */
/* day one. (Calibration note, design doc §9.2: the soul price alone   */
/* does not carry the legend tier's chase — 172–958 souls banked at   */
/* ★5 vs a 12-soul price — so for legend cards the cultivation        */
/* condition is the chase, as the Q1 ruling intends; this slice does   */
/* NOT invent a stricter grind gate to compensate.)                    */
/*                                                                     */
/* Skill grant (Q3/Q7): a real exclusive signature first — season     */
/* signature, then the person's signature, then aura — else the ★5    */
/* gift pool (learnable, common/rare/epic). Additive: the ★5 gift is  */
/* kept, nothing already owned is overwritten or deleted, and the      */
/* same skill never takes effect twice (applyCardMods dedupes). If     */
/* the card already holds every candidate signature (named-kit cards  */
/* are built with their signatures), the first candidate is still     */
/* recorded as the breakthrough skill — it is already effective.       */
/* S3 replaced this grant with the three-tier match (exclusive →       */
/* style-shared → compatible pool, gift pool only as the last resort)  */
/* and does the Q7 stored-slot migration (see the S3 block below).     */
/*                                                                     */
/* Settlement is one in-memory mutation + one saveAccount call; a     */
/* second call for the same card returns the stored result and spends  */
/* nothing, so double-clicks and refresh/re-settle are safe.          */
/* ------------------------------------------------------------------ */

/** Same pool as the ★5 gift (accountGacha.js STAR_SKILL_RARITIES): common/rare/epic only. Pinned equal by test. */
export const BREAKTHROUGH_FALLBACK_RARITIES = Object.freeze(new Set(["common", "rare", "epic"]));

/** The card's breakthrough state, or null (old cards: absent, never backfilled). */
export function breakthroughOf(account, cardId) {
  const b = account?.cardMods?.[cardId]?.breakthrough;
  return b && typeof b === "object" ? b : null;
}

/** The breakthrough skill id, or null. Reads the independent slot field first. */
export function breakthroughSkillOf(account, cardId) {
  return account?.cardMods?.[cardId]?.breakthroughSkill || breakthroughOf(account, cardId)?.skillId || null;
}

/**
 * The person's real exclusive-signature candidates, in grant order:
 * season signature, then person signature, then aura. Duo skills are
 * never granted (they need a partner on the floor); unknown ids are
 * skipped. TRAIT_SKILLS is deliberately NOT a source here — it is the
 * style-matching原料 for S3's second tier, not a real exclusive.
 */
export function exclusiveCandidates(card) {
  const bref = String(card?.bref || "").toLowerCase();
  const season = Number(card?.season) || 0;
  const ids = [
    ...(SEASON_SIGNATURE_SKILLS[`${bref}:${season}`] || []),
    ...(SIGNATURE_SKILLS[bref] || []),
    ...(AURA_HOLDERS[bref] || []),
  ];
  const seen = new Set();
  const out = [];
  for (const id of ids) {
    if (!id || seen.has(id) || !SKILL_PACKS[id] || SKILL_PACKS[id].duo) continue;
    seen.add(id);
    out.push(id);
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* S3 — three-tier grant + Q7 migration (design doc §5.4, Q3/Q7).     */
/*                                                                     */
/* Tier 1 exclusive (S2, unchanged): the person's real signature —    */
/* season signature, then person signature, then aura.                */
/*                                                                     */
/* Tier 2 style-shared, two sub-steps, both from existing data only:  */
/*  (a) the person's TRAIT_SKILLS entries that ARE signature skills   */
/*      (traitSkillsOf accessor, skills.js) — e.g. `teardrop` for     */
/*      Isiah Thomas, `positionless` for Kukoc. A recorded style      */
/*      trait that happens to be a signature is a style-shared grant. */
/*  (b) branch match: the skill tree (skillTree.js) already assigns   */
/*      every non-exclusive, non-passive signature to one of six       */
/*      branches by the engine effect it already has — no new         */
/*      taxonomy. A branch fits the card when the card meets one of   */
/*      the branch's T1 ability gates (the tree's own numbers —       */
/*      attributes); branches rank by the card's play style           */
/*      (archetype first), then by margin over the gate, then by      */
/*      position (a fixed per-position tie-break) and BRANCH_ORDER.   */
/*      Candidates inside a branch follow SKILL_TREE table order.     */
/* Tier 3 compatible pool: every remaining SKILL_PACKS signature the   */
/* card can retain (canRetainSkill, non-duo), in SKILL_PACKS          */
/* definition order — deterministic first match, no new dice. The     */
/* two M4 star-exclusives (`god_mode`, `high_tower`, `exclusive:     */
/* true`) are NOT in this pool: the skill-tree design says they are   */
/* never earnable outside M4, and tier 1 already grants them to their */
/* real owners. No skill is invented anywhere in tiers 1–3.           */
/*                                                                     */
/* Every tier: must pass canRetainSkill; a skill the card does not    */
/* yet own is preferred, and when the card already holds every        */
/* retainable candidate the first one is still recorded (already      */
/* effective — Q7 migration moves it into the breakthrough slot).     */
/* The ★5 gift pool stays only as the final resort, when no signature */
/* at any tier is retainable, so a breakthrough never returns         */
/* no-skill while a gift exists.                                       */
/* ------------------------------------------------------------------ */

/** Tier-2a: the person's trait ids that are themselves signature skills. */
export function traitSignatureCandidates(card) {
  if (!card) return [];
  const seen = new Set();
  const out = [];
  for (const id of traitSkillsOf(card.bref)) {
    if (!id || seen.has(id)) continue;
    const pack = SKILL_PACKS[id];
    if (!pack?.signature || pack.duo) continue;
    seen.add(id);
    out.push(id);
  }
  return out;
}

function gateAttrValue(card, attr) {
  return Number(card?.[attr]) || 0;
}

/** One skill-tree ability gate: every check must pass. `{ any }` takes the best of several attrs. */
function treeGateMet(card, gate) {
  return (gate || []).every((check) => {
    if (Array.isArray(check.any)) {
      return Math.max(...check.any.map((a) => gateAttrValue(card, a))) >= check.min;
    }
    return gateAttrValue(card, check.attr) >= check.min;
  });
}

/** Margin over a met gate (the smallest check margin) — how far the card clears it. */
function treeGateMargin(card, gate) {
  const margins = (gate || []).map((check) => {
    if (Array.isArray(check.any)) {
      return Math.max(...check.any.map((a) => gateAttrValue(card, a))) - check.min;
    }
    return gateAttrValue(card, check.attr) - check.min;
  });
  return margins.length ? Math.min(...margins) : 0;
}

/** T1 (head) nodes per branch, in SKILL_TREE table order. */
const TREE_T1_BY_BRANCH = (() => {
  const map = new Map();
  for (const node of SKILL_TREE) {
    if (node.tier !== 1) continue;
    if (!map.has(node.branch)) map.set(node.branch, []);
    map.get(node.branch).push(node);
  }
  return map;
})();

/**
 * The card's play style (archetype) → skill-tree branch. Uses the game's
 * own archetype vocabulary (players.js inferArchetype); `connector` and
 * unknown archetypes map to no branch (rank falls back to margins).
 */
export const ARCHETYPE_BRANCH = Object.freeze({
  versatile_scorer: "mid",
  iso_creator: "mid",
  iso_scorer: "mid",
  floor_general: "playmaking",
  playmaking_big: "playmaking",
  pest: "defense",
  two_way_wing: "defense",
  shooter: "three",
  rebounder: "rebound",
  dominant_big: "paint",
});

/**
 * Position tie-break order for branches with equal margins. A fixed
 * deterministic order (bigs live in the paint, guards run the offense);
 * it only ever breaks exact ties — margins and archetype rank first.
 */
export const POSITION_BRANCH_ORDER = Object.freeze({
  C: ["paint", "rebound", "defense", "playmaking", "mid", "three"],
  PF: ["paint", "rebound", "defense", "mid", "playmaking", "three"],
  PG: ["playmaking", "three", "mid", "defense", "paint", "rebound"],
  SG: ["three", "playmaking", "mid", "defense", "paint", "rebound"],
  SF: ["mid", "three", "paint", "defense", "playmaking", "rebound"],
});

/**
 * The skill-tree branches this card's style fits, best first. A branch
 * fits when the card meets one of its T1 ability gates (attributes).
 * Rank: the archetype's branch first (play style), then margin over the
 * met gate, then the position tie-break, then BRANCH_ORDER.
 * Returns [{ branch, margin }] — empty when no branch fits (tier 3's job).
 */
export function styleBranchesOf(card) {
  if (!card) return [];
  const fits = [];
  for (const branch of BRANCH_ORDER) {
    let best = null;
    for (const node of TREE_T1_BY_BRANCH.get(branch) || []) {
      if (!treeGateMet(card, node.gate)) continue;
      const margin = treeGateMargin(card, node.gate);
      if (best === null || margin > best) best = margin;
    }
    if (best !== null) fits.push({ branch, margin: best });
  }
  const archBranch = ARCHETYPE_BRANCH[card.archetype] || null;
  const posOrder = POSITION_BRANCH_ORDER[card.pos] || BRANCH_ORDER;
  fits.sort((a, b) => {
    if (archBranch) {
      if (a.branch === archBranch && b.branch !== archBranch) return -1;
      if (b.branch === archBranch && a.branch !== archBranch) return 1;
    }
    if (b.margin !== a.margin) return b.margin - a.margin;
    const pa = posOrder.indexOf(a.branch);
    const pb = posOrder.indexOf(b.branch);
    if (pa !== pb) return pa - pb;
    return BRANCH_ORDER.indexOf(a.branch) - BRANCH_ORDER.indexOf(b.branch);
  });
  return fits;
}

/** Tier-2b: signature skills in the card's fitting branches, SKILL_TREE order. */
export function styleBranchCandidates(card) {
  if (!card) return [];
  const out = [];
  const seen = new Set();
  for (const { branch } of styleBranchesOf(card)) {
    for (const node of SKILL_TREE) {
      if (node.branch !== branch) continue;
      const id = node.id;
      if (seen.has(id)) continue;
      const pack = SKILL_PACKS[id];
      if (!pack?.signature || pack.duo) continue;
      seen.add(id);
      out.push(id);
    }
  }
  return out;
}

/** Tier-2 candidates in order: trait signatures first, then branch matches. */
export function styleCandidates(card) {
  const trait = traitSignatureCandidates(card);
  const seen = new Set(trait);
  return [...trait, ...styleBranchCandidates(card).filter((id) => !seen.has(id))];
}

/** Tier-3 compatible pool: every non-exclusive SKILL_PACKS signature, definition order. */
export const COMPATIBLE_POOL = Object.freeze(
  Object.keys(SKILL_PACKS).filter((id) => SKILL_PACKS[id]?.signature && !SKILL_PACKS[id]?.duo && !SKILL_PACKS[id]?.exclusive),
);

/** Human label for a grant source (used by the pre-spend preview). */
export function breakthroughSourceLabel(source, lang = "zh") {
  const t = (zh, en) => TL(lang, zh, en);
  switch (source) {
    case "exclusive": return t("专属招牌", "exclusive signature");
    case "style": return t("风格共享招牌", "style-shared signature");
    case "compatible": return t("兼容招牌", "compatible signature");
    default: return t("赠技池技能", "gift-pool skill");
  }
}

/**
 * Pick the first retainable candidate, preferring one the card does not
 * yet own; when every retainable candidate is already owned, the first
 * one (already effective — Q7 migration moves it into the breakthrough
 * slot). `retain` defaults to canRetainSkill; injectable so tests can
 * simulate a card that retains nothing (the gift-pool fallback path).
 */
function pickCandidate(card, candidates, retain) {
  const have = new Set(card.skills || []);
  const keepable = candidates.filter((id) => retain(card, id));
  return keepable.find((id) => !have.has(id)) || keepable[0] || null;
}

/**
 * The skill a breakthrough would grant, before any spend (Q3: the player
 * must see the skill, its effect and the cost before confirming).
 * `card` is the resolved card (applyCardMods output), so its skills already
 * include mod.skills and the ★5 gift. Returns
 * { id, name, nameZh, desc, source: "exclusive"|"style"|"compatible"|"fallback",
 *   tier, alreadyOwned }
 * or null when nothing can be granted (no signature retainable and the
 * gift pool is empty).
 */
export function chooseBreakthroughSkill(card, { rng = Math.random, lang = "zh", retain = canRetainSkill } = {}) {
  if (!card) return null;
  const have = new Set(card.skills || []);
  const tiers = [
    ["exclusive", exclusiveCandidates(card)],
    ["style", styleCandidates(card)],
    ["compatible", COMPATIBLE_POOL],
  ];
  for (const [source, candidates] of tiers) {
    const pick = pickCandidate(card, candidates, retain);
    if (pick) {
      const pack = SKILL_PACKS[pick];
      return { id: pick, name: skillNameL(pack.name, lang), nameZh: pack.name, desc: skillDesc(pack, lang), source, tier: source, alreadyOwned: have.has(pick) };
    }
  }
  const options = learnableSkills(card).filter((s) => BREAKTHROUGH_FALLBACK_RARITIES.has(s.rarity));
  if (!options.length) return null;
  const chosen = options[Math.floor(rng() * options.length)];
  const pack = SKILL_PACKS[chosen.id];
  return { id: chosen.id, name: skillNameL(pack.name, lang), nameZh: pack.name, desc: skillDesc(pack, lang), source: "fallback", tier: "fallback", alreadyOwned: false };
}

export const BREAKTHROUGH_REASONS = Object.freeze({
  already: "already",
  stars: "stars",
  souls: "souls",
  cultivation: "cultivation",
  noSkill: "no-skill",
  notOwned: "not-owned",
  unknownCard: "unknown-card",
});

/** Human-readable reason for a failed eligibility check (alert text). */
export function breakthroughReasonText(reason, { lang = "zh", price = 0, souls = 0 } = {}) {
  const t = (zh, en) => TL(lang, zh, en);
  switch (reason) {
    case "already": return t("这张卡已经突破过了。", "This card already broke through.");
    case "stars": return t("需要先升到 ★5。", "Reach ★5 first.");
    case "souls": return t(`球魂不足（需要 ${price}，现在 ${souls}）。`, `Not enough souls (need ${price}, have ${souls}).`);
    case "cultivation": return t("没有可验证的培养记录（打排位、训练或设为本命会留下记录）。", "No verifiable growth record yet (ranked games, training, or setting a favourite leaves one).");
    case "no-skill": return t("没有可授予的技能。", "No skill available to grant.");
    case "not-owned": return t("未拥有该卡。", "You don't own this card.");
    default: return t("这张卡现在不能突破。", "This card can't break through yet.");
  }
}

/**
 * Full eligibility for one owned card. `resolved` is the applyCardMods
 * output for the card when the caller already has it (the wall does);
 * otherwise it is resolved here. The skill preview is always computed —
 * the confirm dialog shows it before any spend.
 */
export function breakthroughEligibility(account, card, { pool = PLAYERS, ovrOf = overall, resolved = null, rng = Math.random, lang = "zh" } = {}) {
  const r = breakthroughReadout(account, card, { pool, ovrOf });
  const reasons = [];
  if (breakthroughOf(account, card.id)) reasons.push(BREAKTHROUGH_REASONS.already);
  if (!r.legs.stars) reasons.push(BREAKTHROUGH_REASONS.stars);
  if (!r.legs.souls) reasons.push(BREAKTHROUGH_REASONS.souls);
  if (!r.cultivation.hasRecord) reasons.push(BREAKTHROUGH_REASONS.cultivation);
  const live = resolved || resolvePlayers([card.id], account, pool)[0] || null;
  const skill = live ? chooseBreakthroughSkill(live, { rng, lang }) : null;
  if (!skill) reasons.push(BREAKTHROUGH_REASONS.noSkill);
  // S3 Q7: the grant is already owned AND sits in the regular slot list
  // (mod.skills) — settling will move it into the independent breakthrough
  // slot and free that regular slot. Owned only via the base kit (e.g. a
  // named kit's signature) has nothing to move: already effective once.
  const modSkills = account?.cardMods?.[card.id]?.skills || [];
  const willMigrate = Boolean(skill?.alreadyOwned && modSkills.includes(skill.id));
  return {
    ...r,
    eligible: reasons.length === 0,
    reasons,
    skill,
    breakthrough: breakthroughOf(account, card.id),
    soulsAfter: r.souls - r.price,
    willMigrate,
    sourceLabel: skill ? breakthroughSourceLabel(skill.source, lang) : null,
    tierName: lang === "en" ? r.tierLabel.en : r.tierLabel.zh,
  };
}

/**
 * The pre-spend confirmation (Q3 hard requirement): skill, effect and
 * cost, before anything is spent. Returns null when the card already
 * broke through; throws (with alert text) when it is not eligible.
 */
export function breakthroughPreview(account, card, { pool = PLAYERS, ovrOf = overall, resolved = null, rng = Math.random, lang = "zh" } = {}) {
  if (breakthroughOf(account, card.id)) return null;
  if (!(account?.playerIds || []).includes(card.id)) throw new Error(breakthroughReasonText(BREAKTHROUGH_REASONS.notOwned, { lang }));
  const elig = breakthroughEligibility(account, card, { pool, ovrOf, resolved, rng, lang });
  if (!elig.eligible) {
    throw new Error(breakthroughReasonText(elig.reasons[0], { lang, price: elig.price, souls: elig.souls }));
  }
  const t = (zh, en) => TL(lang, zh, en);
  const name = lang === "en" ? card.nameEn || card.name : card.name;
  const slotLine = t(
    "独立球魂招牌槽：不占 7 个普通技能格，不作第 8 个自由槽；不增加每场主动技能使用次数，不绕过冷却与体力。",
    "Independent soul-signature slot: it does not occupy any of the 7 regular skill slots, is not an 8th free slot, adds no active uses per game, and bypasses no cooldown or stamina.",
  );
  const migrateLine = elig.willMigrate
    ? t(
      `「${elig.skill.nameZh}」已在普通技能槽中，突破后将移入独立招牌槽，空出一个普通技能格；技能只生效一次。`,
      `${elig.skill.name} is already in a regular skill slot; breaking through moves it into the independent signature slot, freeing one regular slot. The skill still takes effect exactly once.`,
    )
    : null;
  return {
    title: t("球魂突破", "Soul Breakthrough"),
    acceptLabel: t("突破", "Break Through"),
    message: t(
      `突破 ${name}（${elig.tierName} · ${elig.price} 球魂）？\n将获得${elig.sourceLabel}「${elig.skill.nameZh}」：${elig.skill.desc || ""}\n消耗 ${elig.price} 球魂（${name} 的球魂，突破后剩 ${elig.soulsAfter}）。${slotLine}${migrateLine ? `\n${migrateLine}` : ""}\n★5 赠技保留，同一技能不重复生效。`,
      `Break through ${name} (${elig.tierName} · ${elig.price} souls)?\nYou will gain ${elig.sourceLabel} ${elig.skill.name}: ${elig.skill.desc || ""}\nCosts ${elig.price} souls (souls of ${name}, ${elig.soulsAfter} left after). ${slotLine}${migrateLine ? `\n${migrateLine}` : ""}\nThe ★5 gift skill stays; the same skill never takes effect twice.`,
    ),
    skill: elig.skill,
    price: elig.price,
    tier: elig.tier,
    tierName: elig.tierName,
    source: elig.skill.source,
    sourceLabel: elig.sourceLabel,
    soulsAfter: elig.soulsAfter,
    willMigrate: elig.willMigrate,
  };
}

/**
 * Settle one breakthrough: deduct that person's souls only, grant the
 * skill into the independent slot, write the card state, and append the
 * permanent collection record — one mutation + one save. Idempotent: a
 * card that already broke through returns its stored result and spends
 * nothing. Throws (with alert text) when the card is not eligible.
 * `save` is injectable for tests (defaults to saveAccount).
 */
export function performBreakthrough(account, playerId, { pool = PLAYERS, rng = Math.random, save = saveAccount, now = Date.now } = {}) {
  if (!account) throw new Error("无账号");
  const base = (pool || []).find((p) => p.id === playerId);
  if (!base) throw new Error("卡牌不存在");
  if (!(account.playerIds || []).includes(playerId)) throw new Error(breakthroughReasonText(BREAKTHROUGH_REASONS.notOwned, {}));
  const existing = breakthroughOf(account, playerId);
  if (existing) {
    return { duplicate: true, cardId: playerId, bref: base.bref, skillId: existing.skillId, tier: existing.tier, price: existing.price, at: existing.at, soulsLeft: soulsOf(account, base.bref), migrated: false };
  }
  const elig = breakthroughEligibility(account, base, { pool, ovrOf: overall, rng });
  if (!elig.eligible) {
    throw new Error(breakthroughReasonText(elig.reasons[0], { price: elig.price, souls: elig.souls }));
  }
  const skill = elig.skill;
  const at = now();
  // Atomic: every write below is in-memory; storage sees exactly one save.
  const souls = { ...(account.gacha?.souls || {}) };
  souls[base.bref] = soulsOf(account, base.bref) - elig.price;
  account.gacha = { ...(account.gacha || {}), souls };
  account.cardMods = account.cardMods || {};
  const mod = account.cardMods[playerId] || (account.cardMods[playerId] = { merges: 0, skills: [] });
  // S3 Q7 migration: the granted skill already sits in the regular slot
  // list (mod.skills — e.g. learned via training/epiphany before the
  // breakthrough). Move it into the independent breakthrough slot and
  // free the regular slot; the skill stays effective exactly once
  // (applyCardMods merges the breakthrough slot, deduped). Cards that
  // broke through under S2 with the skill still in mod.skills are
  // migrated lazily on resolve (applyCardMods).
  const migrated = (mod.skills || []).includes(skill.id);
  if (migrated) mod.skills = mod.skills.filter((id) => id !== skill.id);
  mod.breakthrough = { at, skillId: skill.id, tier: elig.tier, price: elig.price };
  mod.breakthroughSkill = skill.id;
  account.breakthroughLog = [
    ...(account.breakthroughLog || []),
    { cardId: playerId, bref: base.bref, skillId: skill.id, tier: elig.tier, price: elig.price, at },
  ];
  save(account);
  return { duplicate: false, cardId: playerId, bref: base.bref, skillId: skill.id, skill, tier: elig.tier, price: elig.price, at, soulsLeft: souls[base.bref], migrated };
}

/**
 * Wall button for one card, or "" when the flag is off, the card is not
 * ★5 yet (the readout above it already shows the progress), or it
 * already broke through (the ✦ mark shows instead). Disabled with the
 * reason left to the confirm step when souls/cultivation are short —
 * the click still explains why instead of silently doing nothing.
 */
export function breakthroughButtonHtml(account, card, { pool = PLAYERS, ovrOf = overall, on = false, lang = "zh", resolved = null } = {}) {
  if (!on) return "";
  if (breakthroughOf(account, card.id)) return "";
  if (starsOf(account, card.id) < MAX_STARS) return "";
  const elig = breakthroughEligibility(account, card, { pool, ovrOf, resolved, lang });
  const t = (zh, en) => TL(lang, zh, en);
  const price = elig.price;
  const label = t(`突破 · ${price}球魂`, `Breakthrough · ${price} souls`);
  return `<button type="button" class="btn small" data-breakthrough="${card.id}" ${elig.eligible ? "" : "disabled"}>${label}</button>`;
}
