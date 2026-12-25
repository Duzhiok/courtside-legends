/**
 * Gold League premium market (E2, owner-approved 2026-12-05). Pure state functions, no DOM, no `state`.
 *
 * The model (owner 2026-12-06, supersedes the Dec-5 "two guaranteed cards in the panel" and the Dec-6
 * "one-card swap" slices): a premium refresh is an ORDINARY refresh PLUS one extra guaranteed card.
 * Pay the fee and the ordinary 8-card shelf is re-rolled exactly as a ¤50 refresh would re-roll it
 * (same budget, same distribution — the premium fee buys nothing off the ordinary shelf), then one
 * extra card of the band is added in a FEATURED slot at the top of the market. The featured card is
 * picked from the whole band before the shelf is built, so the "short" blocker already guarantees it
 * is affordable after the full fee; the shelf build then excludes it (and its person). Coaches and
 * skills still use the old per-kind offer (their featured turn comes next); their shelf is untouched
 * by a player refresh, and an ordinary refresh never touches a featured card.
 *
 * Six kinds: all-star / legend players, famous / legend coaches, premium / legend skill packs (legend skills = legendary + mythic).
 *
 * Buying power after the refresh is part of the contract: a refresh that cannot show you anything you could afford is
 * refused BEFORE it charges (`short`), and when only some cards are affordable the rest are shown at their price,
 * flagged `affordable: false`, so the player sees what to save for.
 *
 * FEES AND BANDS BELOW ARE OWNER-CALIBRATED (2026-12-06): legend players ¤300, all-stars ¤100; the bands are
 * OVR 85-92 / 93+ (owner 2026-12-06 — a 92 is an all-star, a legend starts at 93, matching the gacha legend band).
 * They are one table on purpose: change them here only.
 */
import { PLAYERS, overall } from "../data/players.js";
import { playerPrice } from "../data/intangibles.js";
import { COACHES, isLegendCoach } from "../data/coaches.js";
import { careerCoachPrice } from "./coachMarket.js";
import { listBuyableSkillPacks, skillPackShopPrice, skillRarity } from "../data/skills.js";
import { buildAffordableShop, CAREER_SHOP_SIZE, MARKET_REFRESH_COST, careerRefreshCost } from "../engine/careerEconomy.js";

// `isLegendCoach` is true for EVERY named (real) coach in the data (Doc, Nurse and Bud included), so it cannot tell a famous
// coach from a legend: the split is the hidden tier. Legend = hall of fame and up (today: Jackson x2, Popovich).
const LEGEND_COACH_TIERS = new Set(["hof", "nba50"]);
const isNamedCoach = (x) => isLegendCoach(x);

/** domain, how many cards the guarantee shows, the fee, and the band test. Players show ONE featured card. */
export const PREMIUM_KINDS = Object.freeze({
  player_allstar: { domain: "player", count: 1, fee: 100, zh: "全明星球员", en: "All-Star players", inBand: (p) => overall(p) >= 85 && overall(p) < 93 },
  player_legend: { domain: "player", count: 1, fee: 300, zh: "传奇球员", en: "Legend players", inBand: (p) => overall(p) >= 93 },
  coach_famous: { domain: "coach", count: 1, fee: 30, zh: "名帅", en: "Famous coaches", inBand: (x) => isNamedCoach(x) && !LEGEND_COACH_TIERS.has(x.hiddenTier) },
  coach_legend: { domain: "coach", count: 1, fee: 60, zh: "传奇教练", en: "Legend coaches", inBand: (x) => isNamedCoach(x) && LEGEND_COACH_TIERS.has(x.hiddenTier) },
  skill_premium: { domain: "skill", count: 2, fee: 25, zh: "高级技能", en: "Premium skills", inBand: (x) => skillRarity(x) === "epic" },
  skill_legend: { domain: "skill", count: 2, fee: 50, zh: "传奇技能", en: "Legend skills", inBand: (x) => ["legendary", "mythic"].includes(skillRarity(x)) },
});

export const PREMIUM_KIND_IDS = Object.freeze(Object.keys(PREMIUM_KINDS));

const idSet = (v) => new Set(v instanceof Set ? v : Array.isArray(v) ? v : []);

// Own-key only: PREMIUM_KINDS["constructor"] is the inherited constructor
// (truthy, no domain/fee), which used to throw deep in bandPool instead of
// taking each function's unknown-kind path (B324).
const kindOf = (kind) => (Object.hasOwn(PREMIUM_KINDS, kind) ? PREMIUM_KINDS[kind] : undefined);
const asArray = (v) => (Array.isArray(v) ? v : []);
const goldOf = (c) => (Number.isFinite(c?.gold) ? c.gold : 0);

function priceOf(domain, item) {
  if (domain === "player") return playerPrice(item);
  if (domain === "coach") return careerCoachPrice(item);
  return skillPackShopPrice(item);
}

/** Cards/coaches/packs of the band the team does not already have (one card per real person for players). */
function bandPool(kind, c, pool) {
  const k = kindOf(kind);
  // Corrupt shapes (non-array rosters/shops/inventories, null entries, a
  // non-array pool) read as empty, never throw on the market screen (B324).
  const poolOf = (fallback) => (pool === undefined ? fallback : asArray(pool));
  if (k.domain === "player") {
    const used = idSet(c?.used);
    const mine = asArray(c?.team?.players).filter((p) => p && typeof p === "object");
    const people = new Set(mine.map((p) => p.bref).filter(Boolean));
    const ids = new Set(mine.map((p) => p.id));
    return poolOf(PLAYERS).filter((p) => p && !used.has(p.id) && !ids.has(p.id) && !(p.bref && people.has(p.bref)) && k.inBand(p));
  }
  if (k.domain === "coach") {
    const blocked = idSet(c?.hiredCoachIds);
    for (const id of [c?.team?.coach?.id, c?.team?.assistant?.id]) if (id) blocked.add(id);
    for (const x of asArray(c?.coachShop)) if (x?.id) blocked.add(x.id); // the ordinary shelf already offers him, at its own price (B227)
    return poolOf(COACHES).filter((x) => x?.id && !blocked.has(x.id) && k.inBand(x));
  }
  // already on a player, or already bought into the skill library (the ordinary shelf puts those straight into the library)
  const owned = new Set([
    ...asArray(c?.team?.players).flatMap((p) => asArray(p?.skills)),
    ...asArray(c?.skillInventory).map((x) => x?.id),
  ]);
  return poolOf(listBuyableSkillPacks()).filter((x) => x?.id && !owned.has(x.id) && k.inBand(x));
}

/** One per real person for players (a pick may not put two seasons of one man on the shelf). */
function takeRandom(list, n, rng, keyOf) {
  const left = [...list];
  const out = [], seen = new Set();
  while (out.length < n && left.length) {
    // An out-of-range rng must not splice past the end into undefined.
    const [x] = left.splice(Math.min(left.length - 1, Math.max(0, Math.floor(rng() * left.length) || 0)), 1);
    const key = keyOf(x);
    if (key && seen.has(key)) continue;
    if (key) seen.add(key);
    out.push(x);
  }
  return out;
}

/**
 * Pick up to `n` cards from a priced band: affordable ones first (random among themselves), then the cheapest of
 * the rest so the player sees what to save for. One per real person for players (`keyOf` = bref).
 */
function pickBandCards(band, n, left, rng, keyOf) {
  const affordable = band.filter((x) => x.price <= left);
  const picked = takeRandom(affordable, n, rng, keyOf);
  if (picked.length < n) {
    const taken = new Set(picked.map((x) => x.item.id));
    const people = new Set(picked.map((x) => keyOf(x)).filter(Boolean));
    const dearer = band.filter((x) => x.price > left && !taken.has(x.item.id)).sort((a, b) => a.price - b.price);
    for (const x of dearer) {
      if (picked.length >= n) break;
      const key = keyOf(x);
      if (key && people.has(key)) continue;
      if (key) people.add(key);
      picked.push(x);
    }
  }
  return picked;
}

/**
 * What the refresh WOULD show after paying `fee` out of `gold`. Pure.
 *   items: [{ id, item, price, affordable }]  -- affordable ones first (random among themselves), then the cheapest of
 *   the band to fill up to `count`, flagged affordable:false.
 *   guarantee: { wanted, count, met, affordableCount, reason } -- `met` is false only when the band itself ran out.
 */
export function previewPremium(kind, c, { rng = Math.random, pool } = {}) {
  const k = kindOf(kind);
  if (!k) throw new Error(`unknown premium kind: ${kind}`);
  const left = Math.max(0, goldOf(c) - k.fee);
  const band = bandPool(kind, c, pool).map((item) => ({ item, price: priceOf(k.domain, item) }));
  const keyOf = (x) => (k.domain === "player" ? x.item.bref : null);
  const picked = pickBandCards(band, k.count, left, rng, keyOf);
  const items = picked.map((x) => ({ id: x.item.id, item: x.item, price: x.price, affordable: x.price <= left }));
  const affordableCount = items.filter((x) => x.affordable).length;
  const met = items.length >= k.count;
  return {
    kind,
    fee: k.fee,
    items,
    guarantee: { wanted: k.count, count: items.length, met, affordableCount, reason: met ? "ok" : "band-exhausted" },
  };
}

/** Cheapest item the band still has for this career (null when it has none): the number a "you cannot afford it" message needs. */
export function bandCheapest(kind, c, { pool } = {}) {
  const k = kindOf(kind);
  if (!k) return null;
  const prices = bandPool(kind, c, pool).map((x) => priceOf(k.domain, x));
  return prices.length ? Math.min(...prices) : null;
}

/** Why a refresh cannot be bought now, or null. `short` = you could not afford anything in the band after the fee. */
export function premiumBlocker(kind, c, { pool } = {}) {
  const k = kindOf(kind);
  if (!k) return "unknown";
  if (c?.kind !== "career") return "not-career";
  if (goldOf(c) < k.fee) return "fee";
  const left = goldOf(c) - k.fee;
  const band = bandPool(kind, c, pool);
  if (!band.length) return "band-exhausted";
  if (!band.some((x) => priceOf(k.domain, x) <= left)) return "short";
  return null;
}

/** Ids of the stored featured (coach-kind) offers: the ordinary coach shelf must never stock them (B227). */
export function featuredCoachIds(c) {
  const ids = new Set();
  for (const [kind, k] of Object.entries(PREMIUM_KINDS)) {
    if (k.domain !== "coach") continue;
    for (const x of asArray(c?.premium?.[kind]?.items)) if (x?.id) ids.add(x.id);
  }
  return ids;
}

/** Ids of the stored featured (player-kind) cards: the ordinary shelf must never stock them. */
export function featuredPlayerIds(c) {
  const ids = new Set();
  for (const [kind, k] of Object.entries(PREMIUM_KINDS)) {
    if (k.domain !== "player") continue;
    for (const x of asArray(c?.premium?.[kind]?.items)) if (x?.id) ids.add(x.id);
  }
  return ids;
}

/**
 * Pay the fee once and store the offer on the career (`c.premium[kind]`), so a reload shows the same cards instead of
 * re-rolling for free. Mutates `c`. Returns { ok, error?, offer? }.
 *
 * Players (owner 2026-12-06): a premium refresh is an ordinary refresh PLUS one featured card. The featured card is
 * picked first, from the whole band (the `short` blocker above already guarantees one is affordable after the full
 * fee); then the ordinary shelf is re-rolled exactly as an ordinary refresh would re-roll it — the base refresh cost
 * (free while the roster is under 8, else ¤50) is deducted first so the shelf budget sees the same gold a plain
 * refresh would leave, the featured card is excluded from the new shelf, and the rest of the fee is deducted after.
 * Coaches and skills keep the old behaviour (the whole stored offer is re-rolled; their featured turn comes next).
 * Staff shops and the scout offer are untouched by a player refresh; an ordinary refresh never touches a featured card.
 */
export function refreshPremium(c, kind, opts = {}) {
  const why = premiumBlocker(kind, c, opts);
  if (why) return { ok: false, error: why };
  const k = kindOf(kind);
  const saved = c?.premium?.[kind];
  const refreshes = Number.isInteger(saved?.refreshes) && saved.refreshes >= 0 ? saved.refreshes + 1 : 1;
  const premiumBase = c?.premium && typeof c.premium === "object" && !Array.isArray(c.premium) ? c.premium : {};
  if (k.domain === "player") {
    const offer = previewPremium(kind, c, opts);
    if (!offer.items.length) return { ok: false, error: "band-exhausted" };
    const featured = offer.items[0];
    const base = careerRefreshCost(c, MARKET_REFRESH_COST);
    c.gold = goldOf(c) - base;
    c.shop = buildAffordableShop(c, CAREER_SHOP_SIZE, new Set([featured.id]));
    c.gold = goldOf(c) - (offer.fee - base);
    c.premium = { ...premiumBase, [kind]: { items: offer.items.map((x) => ({ id: x.id, price: x.price })), refreshes } };
    return { ok: true, offer };
  }
  const offer = previewPremium(kind, c, opts);
  c.gold = goldOf(c) - offer.fee;
  c.premium = { ...premiumBase, [kind]: { items: offer.items.map((x) => ({ id: x.id, price: x.price })), refreshes } };
  return { ok: true, offer };
}

/** The stored offer re-hydrated from the live pools (an item that has since been bought or hired drops out). */
export function storedPremium(c, kind, { pool } = {}) {
  const saved = c?.premium?.[kind];
  const k = kindOf(kind);
  if (!saved || !k) return null;
  const live = new Map(bandPool(kind, c, pool).map((x) => [x.id, x]));
  // A corrupt/imported save may hold a non-array items or null entries; read those as
  // no offer instead of throwing on every market screen that calls this (B265).
  const savedItems = Array.isArray(saved.items) ? saved.items : [];
  // A corrupt stored price (negative/NaN/string) falls back to the live
  // price: a negative price bought downstream would mint gold (B324).
  const items = savedItems.filter((x) => x && live.has(x.id)).map((x) => {
    const item = live.get(x.id);
    const price = Number.isFinite(x.price) && x.price >= 0 ? x.price : priceOf(k.domain, item);
    return { id: x.id, item, price, affordable: price <= goldOf(c) };
  });
  return { kind, items, refreshes: saved.refreshes };
}

/** Call after the caller has actually bought/hired `id`: it leaves the stored offer. Mutates `c`. */
export function takePremium(c, kind, id) {
  const saved = c?.premium?.[kind];
  if (!saved || !Array.isArray(saved.items)) return false;
  const before = saved.items.length;
  saved.items = saved.items.filter((x) => x?.id !== id);
  return saved.items.length < before;
}
