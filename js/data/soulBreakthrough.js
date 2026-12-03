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
 */
import { bandOf, MAX_STARS } from "./gacha.js";
import { TL } from "../i18n.js";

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
  if (!c.hasRecord) {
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
