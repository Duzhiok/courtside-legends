/**
 * B115① mansion/estate, S1 first slice (?exp=estate).
 *
 * Net worth as a pure derived readout: the house (HOUSE_TIERS price for the
 * coach's housing tier) + owned furniture (current shop catalog prices
 * summed) + coach cash. All three inputs already exist; nothing is stored,
 * nothing is settled, no money moves. The sum adds the two wallets' ¤
 * figures exactly as the design's S1 specifies (design §3: "三数相加就是净
 * 资产") — which wallet a future purchase uses is Q1, for S2, not this
 * slice.
 *
 * Honest defaults, same discipline as reborn/reputation.js and
 * reborn/endorsement.js: no house / an unknown tier id reads as ¤0 for that
 * leg, never a crash; a furniture id missing from the catalog reads as ¤0;
 * no career at all omits the house and cash legs (a furniture-only
 * readout), never a fabricated coach. An old save missing a field reads as
 * the honest default, never a crash. Read-only: this module never writes to
 * `coach` or to the account.
 *
 * NOT in this slice: multi-property, maintenance, furniture bonuses (S2),
 * one room per property, the butler (S3) — all wait on the owner Q1–Q8.
 */
import { HOUSE_TIERS } from "./balance.js";
import { ownedFurnitureIds } from "../data/shop.js";
import { SHOP_ITEMS } from "../data/shopCatalog.js";

/** English house-tier labels — mirrors js/ui/timeTravel/copy.js's HOUSE_LABELS_EN, kept here so career/ never imports ui/. */
const HOUSE_LABEL_EN = { apartment: "Apartment", house: "Villa", mansion: "Mansion" };

/** Current catalog price per furniture id (furnitureId -> ¤). Built once from the catalog that sells the pieces, never hardcoded. */
const FURNITURE_PRICES = new Map(
  SHOP_ITEMS.filter((item) => item.effect?.type === "furniture").map((item) => [item.effect.furnitureId, item.price]),
);

/** Current catalog price of one furniture piece; an id missing from the catalog reads as 0, never a crash. */
const furniturePrice = (id) => FURNITURE_PRICES.get(id) ?? 0;

/**
 * The furniture leg over an explicit id list: how many pieces, and their
 * current catalog prices summed. An id missing from the catalog contributes
 * ¤0 (catalog drift) but still counts as an owned piece.
 */
export function furnitureLeg(ids) {
  // Owned furniture is a set: a duplicated id in a corrupt save is one piece,
  // counted and valued once (B324).
  // Only string ids are furniture; a corrupt non-string entry is not a piece.
  const list = [...new Set((Array.isArray(ids) ? ids : []).filter((id) => typeof id === "string"))];
  let value = 0;
  for (const id of list) value += furniturePrice(id);
  return { count: list.length, value };
}

const houseTierOf = (tierId) => (Object.hasOwn(HOUSE_TIERS, tierId) ? HOUSE_TIERS[tierId] : undefined);
const legValue = (v) => (Number.isFinite(v) ? v : 0);

/**
 * The net-worth readout: the three legs separately plus the total.
 * `coach` is the career coach profile (root.coach) or null when no career
 * is active; `account` is the My Team account (or null for a guest).
 * With no career the house and cash legs are null — omitted, not zeroed —
 * so the total is honestly furniture-only.
 */
export function netWorthReadout(coach, account) {
  const hasCareer = coach != null && typeof coach === "object" && !Array.isArray(coach);
  const tier = hasCareer ? houseTierOf(coach.housing) : null;
  const house = hasCareer ? { tierId: tier ? coach.housing : null, value: tier?.cost ?? 0 } : null;
  const furniture = furnitureLeg(ownedFurnitureIds(account));
  const cash = hasCareer ? { value: Number.isFinite(coach.cash) ? coach.cash : 0 } : null;
  return {
    house,
    furniture,
    cash,
    total: (house?.value ?? 0) + furniture.value + (cash?.value ?? 0),
    hasCareer,
  };
}

/**
 * One line for the mounts: the total, then only the legs that exist. A
 * career coach with a mansion reads "净资产：¤892（豪宅 ¤150 · 家具 ×3 ¤700 ·
 * 现金 ¤42）"; no career at all reads furniture-only, "净资产：¤700（家具
 * ×3 ¤700）".
 */
export function netWorthLine(readout, lang = "zh") {
  const r = readout ?? { house: null, furniture: { count: 0, value: 0 }, cash: null, total: 0 };
  const furniture = r.furniture ?? { count: 0, value: 0 };
  const total = Number.isFinite(r.total) ? r.total : 0;
  const en = lang === "en";
  const parts = [];
  // Only real leg objects render: a truthy corrupt leg ("x") is omitted,
  // never shown as a fabricated ¤0 house/cash leg.
  const isLeg = (leg) => leg != null && typeof leg === "object" && !Array.isArray(leg);
  if (isLeg(r.house)) {
    const tier = r.house.tierId ? houseTierOf(r.house.tierId) : null;
    const label = tier
      ? (en ? HOUSE_LABEL_EN[r.house.tierId] || r.house.tierId : tier.label)
      : (en ? "No house" : "无住房");
    parts.push(`${label} ¤${legValue(r.house.value)}`);
  }
  // Pieces are whole: a corrupt fractional count (x2.5) truncates, never displays.
  const furnitureCount = Number.isFinite(furniture.count) && furniture.count > 0 ? Math.floor(furniture.count) : 0;
  parts.push(en
    ? `Furniture${furnitureCount > 0 ? ` ×${furnitureCount}` : ""} ¤${legValue(furniture.value)}`
    : `家具${furnitureCount > 0 ? ` ×${furnitureCount}` : ""} ¤${legValue(furniture.value)}`);
  if (isLeg(r.cash)) parts.push(en ? `Cash ¤${legValue(r.cash.value)}` : `现金 ¤${legValue(r.cash.value)}`);
  const bracket = parts.length ? (en ? ` (${parts.join(" · ")})` : `（${parts.join(" · ")}）`) : "";
  return (en ? "Net worth: " : "净资产：") + `¤${total}` + bracket;
}
