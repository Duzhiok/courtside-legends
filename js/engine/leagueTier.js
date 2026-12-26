/**
 * My Team league strength. A tier only changes WHICH player-seasons the CPU clubs are drawn from (season.js buildCpuTeam takes 12 distinct people at
 * random from the top `pool` player-seasons, by overall, of the club's franchise across all eras). Same GameSim, same rules, no hidden shooting
 * bonus either way, and never adapted to the player's roster: the tier is chosen when a season starts and stays fixed for it.
 *
 * `legends` is the pool the league has always used, so a season created without a tier is a legends season. The other two pools are set from
 * scripts/measure/league-tier.mjs (pool size vs league strength vs what ordinary / developed / collector rosters win).
 */
export const LEAGUE_TIERS = Object.freeze({
  development: Object.freeze({ id: "development", pool: 640 }),
  professional: Object.freeze({ id: "professional", pool: 240 }),
  legends: Object.freeze({ id: "legends", pool: 80 }),
});
export const DEFAULT_TIER = "legends";
export const TIER_ORDER = Object.freeze(["development", "professional", "legends"]);

/** A known tier id, or null (undefined / junk: the legacy league). */
export function normalizeTier(id) {
  return typeof id === "string" && Object.hasOwn(LEAGUE_TIERS, id) ? id : null;
}

/** How many of a franchise's top player-seasons a CPU club may draw from. `override` is for measurement scripts only. */
export function tierPool(id, override = null) {
  // A sub-one override floors to an empty pool no tier has: only a whole player or more overrides.
  if (Number.isFinite(override) && Math.floor(override) >= 1) return Math.floor(override);
  return LEAGUE_TIERS[normalizeTier(id) || DEFAULT_TIER].pool;
}
