/**
 * Gold League premium market (E2, owner-approved 2026-12-05). Pure state functions, no DOM, no `state`: a premium refresh
 * is a PAID, GUARANTEED look at the top of a band, next to the ordinary cabinet (which is left alone).
 *
 * Six kinds: all-star / legend players, famous / legend coaches, premium / legend skill packs (legend skills = legendary + mythic).
 *
 * Why a guarantee instead of "better odds": measured on the real engine (docs/implementation/gold-win-ab-e1.md, slices
 * 4-5), a cheap refresh that shows cards of the top band is worth +7..+10 starting-five OVR; more ordinary refreshes are
 * worth nothing. So the contract here is: you pay the fee, you get `count` cards of the band whenever the band still has
 * them. Not luck.
 *
 * Buying power after the refresh is part of the contract: a refresh that cannot show you anything you could afford is
 * refused BEFORE it charges (`short`), and when only some cards are affordable the rest are shown at their price,
 * flagged `affordable: false`, so the player sees what to save for.
 *
 * FEES AND BANDS BELOW ARE OWNER-CALIBRATED (2026-12-06): legend players were too cheap to refresh, so the
 * legend fee is ¤300 and the all-star fee ¤100; a player refresh now swaps ONE card only (see refreshPremium).
 * They are one table on purpose: change them here only.
 */
import { PLAYERS, overall } from "../data/players.js";
import { playerPrice } from "../data/intangibles.js";
import { COACHES, isLegendCoach } from "../data/coaches.js";
import { careerCoachPrice } from "./coachMarket.js";
import { listBuyableSkillPacks, skillPackShopPrice, skillRarity } from "../data/skills.js";

// `isLegendCoach` is true for EVERY named (real) coach in the data (Doc, Nurse and Bud included), so it cannot tell a famous
// coach from a legend: the split is the hidden tier. Legend = hall of fame and up (today: Jackson x2, Popovich).
const LEGEND_COACH_TIERS = new Set(["hof", "nba50"]);
const isNamedCoach = (x) => isLegendCoach(x);

/** domain, how many cards the guarantee shows, the fee, and the band test. */
export const PREMIUM_KINDS = Object.freeze({
  player_allstar: { domain: "player", count: 2, fee: 100, zh: "全明星球员", en: "All-Star players", inBand: (p) => overall(p) >= 85 && overall(p) < 92 },
  player_legend: { domain: "player", count: 2, fee: 300, zh: "传奇球员", en: "Legend players", inBand: (p) => overall(p) >= 92 },
  coach_famous: { domain: "coach", count: 1, fee: 30, zh: "名帅", en: "Famous coaches", inBand: (x) => isNamedCoach(x) && !LEGEND_COACH_TIERS.has(x.hiddenTier) },
  coach_legend: { domain: "coach", count: 1, fee: 60, zh: "传奇教练", en: "Legend coaches", inBand: (x) => isNamedCoach(x) && LEGEND_COACH_TIERS.has(x.hiddenTier) },
  skill_premium: { domain: "skill", count: 2, fee: 25, zh: "高级技能", en: "Premium skills", inBand: (x) => skillRarity(x) === "epic" },
  skill_legend: { domain: "skill", count: 2, fee: 50, zh: "传奇技能", en: "Legend skills", inBand: (x) => ["legendary", "mythic"].includes(skillRarity(x)) },
});

export const PREMIUM_KIND_IDS = Object.freeze(Object.keys(PREMIUM_KINDS));

const idSet = (v) => new Set(v instanceof Set ? v : Array.isArray(v) ? v : []);

function priceOf(domain, item) {
  if (domain === "player") return playerPrice(item);
  if (domain === "coach") return careerCoachPrice(item);
  return skillPackShopPrice(item);
}

/** Cards/coaches/packs of the band the team does not already have (one card per real person for players). */
function bandPool(kind, c, pool) {
  const k = PREMIUM_KINDS[kind];
  if (k.domain === "player") {
    const used = idSet(c?.used);
    const mine = c?.team?.players || [];
    const people = new Set(mine.map((p) => p.bref).filter(Boolean));
    const ids = new Set(mine.map((p) => p.id));
    return (pool || PLAYERS).filter((p) => !used.has(p.id) && !ids.has(p.id) && !(p.bref && people.has(p.bref)) && k.inBand(p));
  }
  if (k.domain === "coach") {
    const blocked = idSet(c?.hiredCoachIds);
    for (const id of [c?.team?.coach?.id, c?.team?.assistant?.id]) if (id) blocked.add(id);
    return (pool || COACHES).filter((x) => x?.id && !blocked.has(x.id) && k.inBand(x));
  }
  // already on a player, or already bought into the skill library (the ordinary shelf puts those straight into the library)
  const owned = new Set([...(c?.team?.players || []).flatMap((p) => p.skills || []), ...(c?.skillInventory || []).map((x) => x.id)]);
  return (pool || listBuyableSkillPacks()).filter((x) => x?.id && !owned.has(x.id) && k.inBand(x));
}

/** One per real person for players (a pick may not put two seasons of one man on the shelf). */
function takeRandom(list, n, rng, keyOf) {
  const left = [...list];
  const out = [], seen = new Set();
  while (out.length < n && left.length) {
    const [x] = left.splice(Math.floor(rng() * left.length), 1);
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
  const k = PREMIUM_KINDS[kind];
  if (!k) throw new Error(`unknown premium kind: ${kind}`);
  const left = Math.max(0, (c?.gold || 0) - k.fee);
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
  const k = PREMIUM_KINDS[kind];
  if (!k) return null;
  const prices = bandPool(kind, c, pool).map((x) => priceOf(k.domain, x));
  return prices.length ? Math.min(...prices) : null;
}

/** Why a refresh cannot be bought now, or null. `short` = you could not afford anything in the band after the fee. */
export function premiumBlocker(kind, c, { pool } = {}) {
  const k = PREMIUM_KINDS[kind];
  if (!k) return "unknown";
  if (c?.kind !== "career") return "not-career";
  if ((c.gold || 0) < k.fee) return "fee";
  const left = (c.gold || 0) - k.fee;
  const band = bandPool(kind, c, pool);
  if (!band.length) return "band-exhausted";
  if (!band.some((x) => priceOf(k.domain, x) <= left)) return "short";
  return null;
}

/**
 * Pay the fee once and store the offer on the career (`c.premium[kind]`), so a reload shows the same cards instead of
 * re-rolling for free. Mutates `c`. Returns { ok, error?, offer? }.
 *
 * Players (owner 2026-12-06): one refresh swaps ONE card only. The first look still shows the full guarantee
 * (`count` cards); a later refresh keeps the last `count - 1` stored cards and rolls exactly one fresh card from
 * the band, so the offer stays at `count` cards and only one of them is new. Coaches (count 1) already swap one;
 * skill packs still re-roll the whole shelf. When the band has no fresh card left for the swap, the refresh is
 * refused without charging (`band-exhausted`); a stored offer that went stale falls back to a full fresh roll.
 */
export function refreshPremium(c, kind, opts = {}) {
  const why = premiumBlocker(kind, c, opts);
  if (why) return { ok: false, error: why };
  const k = PREMIUM_KINDS[kind];
  const saved = c?.premium?.[kind];
  const stored = saved?.items || [];
  if (k.domain === "player" && stored.length) {
    const left = Math.max(0, (c?.gold || 0) - k.fee);
    const rng = opts.rng || Math.random;
    const band = bandPool(kind, c, opts.pool).map((item) => ({ item, price: priceOf(k.domain, item) }));
    const byId = new Map(band.map((x) => [x.item.id, x]));
    const wantKept = Math.min(stored.length, k.count - 1);
    const kept = (wantKept ? stored.slice(-wantKept) : []).map((s) => byId.get(s.id)).filter(Boolean);
    if (kept.length === wantKept) {
      const keptIds = new Set(kept.map((x) => x.item.id));
      const keptPeople = new Set(kept.map((x) => x.item.bref).filter(Boolean));
      const freshPool = band.filter((x) => !keptIds.has(x.item.id) && !(x.item.bref && keptPeople.has(x.item.bref)));
      const fresh = pickBandCards(freshPool, 1, left, rng, (x) => x.item.bref);
      if (fresh.length) {
        const items = [...kept, ...fresh].map((x) => ({ id: x.item.id, item: x.item, price: x.price, affordable: x.price <= left }));
        const affordableCount = items.filter((x) => x.affordable).length;
        const met = items.length >= k.count;
        const offer = { kind, fee: k.fee, items, guarantee: { wanted: k.count, count: items.length, met, affordableCount, reason: met ? "ok" : "band-exhausted" } };
        c.gold = (c.gold || 0) - offer.fee;
        c.premium = { ...(c.premium || {}), [kind]: { items: offer.items.map((x) => ({ id: x.id, price: x.price })), refreshes: (saved?.refreshes || 0) + 1 } };
        return { ok: true, offer };
      }
      return { ok: false, error: "band-exhausted" };
    }
    // a stored card left the pool since it was offered: fall through to a full fresh roll below
  }
  const offer = previewPremium(kind, c, opts);
  c.gold = (c.gold || 0) - offer.fee;
  c.premium = { ...(c.premium || {}), [kind]: { items: offer.items.map((x) => ({ id: x.id, price: x.price })), refreshes: (saved?.refreshes || 0) + 1 } };
  return { ok: true, offer };
}

/** The stored offer re-hydrated from the live pools (an item that has since been bought or hired drops out). */
export function storedPremium(c, kind, { pool } = {}) {
  const saved = c?.premium?.[kind];
  const k = PREMIUM_KINDS[kind];
  if (!saved || !k) return null;
  const live = new Map(bandPool(kind, c, pool).map((x) => [x.id, x]));
  const items = saved.items.filter((x) => live.has(x.id)).map((x) => ({ id: x.id, item: live.get(x.id), price: x.price, affordable: x.price <= (c.gold || 0) }));
  return { kind, items, refreshes: saved.refreshes };
}

/** Call after the caller has actually bought/hired `id`: it leaves the stored offer. Mutates `c`. */
export function takePremium(c, kind, id) {
  const saved = c?.premium?.[kind];
  if (!saved) return false;
  const before = saved.items.length;
  saved.items = saved.items.filter((x) => x.id !== id);
  return saved.items.length < before;
}
