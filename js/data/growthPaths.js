/**
 * 本命养成 growth paths. Shared by account.js (applying growth to a card) and
 * accountProgress.js (earning it), so neither has to import the other.
 */
export const GROWTH_PATHS = {
  shooter: { label: "射手", attrs: ["three", "mid", "scoring"] },
  playmaker: { label: "组织", attrs: ["pass", "iq", "clutch"] },
  defender: { label: "防守", attrs: ["defense", "steal", "block"] },
  inside: { label: "内线", attrs: ["paint", "rebound", "strength"] },
};

export const MAX_GROWTH_LEVEL = 10;
export const XP_PER_LEVEL = 100;
/** A favourite may outgrow their best real season, but only by this much. */
export const GROWTH_OVR_HEADROOM = 8;

/** Mutates a cloned card: +levels on each attribute of the chosen path. */
export function applyGrowth(player, growth) {
  // Corrupt-input guards (B397): prototype keys ("constructor", "__proto__", ...) are not
  // paths, coerced levels ("5", true, Infinity, 2.5) fabricate no growth, coerced ratings
  // ("90", true, Infinity, NaN) are left untouched, and a non-record/frozen/throwing card
  // is returned unchanged with no partial write. Valid inputs are unchanged.
  try {
    if (!player || typeof player !== "object" || Array.isArray(player)) return player;
    const pathName = growth?.path;
    const path = typeof pathName === "string" && Object.hasOwn(GROWTH_PATHS, pathName)
      ? GROWTH_PATHS[pathName] : null;
    const rawLevels = growth?.levels;
    if (!path || !Number.isInteger(rawLevels)) return player;
    const levels = Math.min(MAX_GROWTH_LEVEL, Math.max(0, rawLevels));
    if (!levels) return player;
    const writes = [];
    for (const key of path.attrs) {
      const value = player[key];
      if (value == null) continue;
      if (typeof value !== "number" || !Number.isFinite(value) || value < 0) continue;
      writes.push([key, Math.min(100, Math.round(value) + levels)]);
    }
    // Preflight every write (attrs + growthLevel) so a frozen/sealed/accessor card
    // refuses whole instead of throwing halfway through.
    for (const [key] of [...writes, ["growthLevel"]]) {
      const desc = Object.getOwnPropertyDescriptor(player, key);
      if (desc ? !("value" in desc && desc.writable) : !Object.isExtensible(player)) return player;
    }
    for (const [key, value] of writes) player[key] = value;
    player.growthLevel = levels;
    return player;
  } catch {
    return player;
  }
}
