/**
 * Gold Challenge skill pack purchase (pure). Spends the run's own gold
 * (`career.gold`) only, moves the offer from the shelf into the run's skill
 * inventory. Returns { ok, reason?, cost?, offer? }; the caller owns alerts
 * and re-rendering. Never touches account gold or My Team cards.
 *
 * B414 corrupt-input guards: career/options/offer/shelf entries must be real
 * records (arrays/strings/fake `find` objects degrade to the missing-value
 * refusal), the bought id must be a real SKILL_PACKS own key whose offer is
 * the one named (prototype keys, unknown ids and a given offer for a
 * different skill -- e.g. a duo riding an innocent id -- never fabricate an
 * inventory entry), throwing getters are isolated per field, and the
 * gold/inventory/shelf mutation rolls back instead of half-charging when a
 * frozen career/inventory cannot take it. Valid purchases are unchanged.
 */
import { SKILL_PACKS } from "../data/skills.js";

const record = (v) => (v && typeof v === "object" && !Array.isArray(v) ? v : null);
const UNREADABLE = Symbol("unreadable");
const field = (o, k) => {
  try {
    return o[k];
  } catch {
    return UNREADABLE;
  }
};
const readable = (v) => (v === UNREADABLE ? undefined : v);

export function buySkillOffer(career, skillId, options = {}) {
  const run = record(career);
  if (!run || field(run, "kind") !== "career") return { ok: false, reason: "no-career" };
  const shelfRaw = field(run, "skillShop");
  const shelf = Array.isArray(shelfRaw) ? shelfRaw : [];
  // `given` = an offer that is not on the ordinary shelf (a premium-market card): same rules, same price, same library.
  // A corrupt/non-record given offer reads as missing and falls back to the shelf.
  const opts = record(options);
  const given = opts ? record(readable(field(opts, "offer"))) : null;
  if (given && field(given, "id") !== skillId) return { ok: false, reason: "not-on-shelf" };
  const offer =
    given ||
    shelf.find((x) => {
      const entry = record(x);
      return entry !== null && field(entry, "id") === skillId;
    });
  if (!offer) return { ok: false, reason: "not-on-shelf" };
  const pack = typeof skillId === "string" && Object.hasOwn(SKILL_PACKS, skillId) ? SKILL_PACKS[skillId] : null;
  if (!pack || pack.duo || pack.exclusive) return { ok: false, reason: "not-purchasable" };
  // B259: the shelf persists in the save, so a corrupted/imported offer can
  // carry a negative or non-numeric cost — `gold < cost` is then always
  // false and the buy mints coins or bricks gold to NaN. Missing/zero cost
  // keeps the legacy default price; anything else must be finite positive.
  const cost = readable(field(offer, "cost")) || 99;
  if (!Number.isFinite(cost) || cost <= 0) return { ok: false, reason: "bad-cost", offer };
  const goldRaw = field(run, "gold");
  const gold = goldRaw === UNREADABLE ? NaN : goldRaw || 0;
  if (!Number.isFinite(gold)) return { ok: false, reason: "bad-gold", cost, offer };
  if (gold < cost) return { ok: false, reason: "short", cost, gold, offer };
  // Snapshot every offer field before mutating, so a throwing getter cannot
  // land after the gold is deducted.
  const entry = {
    id: readable(field(offer, "id")),
    name: readable(field(offer, "name")),
    desc: readable(field(offer, "desc")),
    rarity: readable(field(offer, "rarity")),
    rarityLabel: readable(field(offer, "rarityLabel")),
    cost,
  };
  const inventoryRaw = field(run, "skillInventory");
  const hadInventory = Array.isArray(inventoryRaw);
  const inventory = hadInventory ? inventoryRaw : [];
  const inventoryLength = inventory.length;
  const nextShelf = shelf.filter((x) => {
    const item = record(x);
    return item === null || field(item, "id") !== skillId;
  });
  try {
    if (!hadInventory) run.skillInventory = inventory;
    run.gold = gold - cost;
    inventory.push(entry);
    run.skillShop = nextShelf;
  } catch {
    // Frozen career/inventory/shelf: roll back best-effort, never half-charge.
    try {
      inventory.length = inventoryLength;
    } catch { /* frozen inventory never took the entry */ }
    try {
      run.gold = gold;
    } catch { /* frozen career never took the charge */ }
    try {
      run.skillShop = shelfRaw;
    } catch { /* frozen career kept its shelf */ }
    return { ok: false, reason: "bad-career", cost, offer };
  }
  return { ok: true, cost, offer };
}
