// The pre-B401 talk/contract rule, frozen here as a COMPARISON BASELINE for measurements only (production reads roleGap now): a man ranked N-th by overall
// expects a fixed table of minutes (top 5: 24, ranks 6-8: 16, a young development-minded man outside: 12) and is "short" under a fixed trigger (17 / 10 / 6).
import { resolvedAge } from "../../../js/data/playerAge.js";
import { standsOutFor } from "../../../js/engine/playerNeeds.js";

export function minutesGap(season, player, rank) {
  const tier = rank < 5 ? { expect: 24, trigger: 17 } : rank < 8 ? { expect: 16, trigger: 10 }
    : resolvedAge(player) <= 22 && standsOutFor(player, "development") ? { expect: 12, trigger: 6, kid: true } : null;
  if (!tier) return null;
  const stats = season?.playerSeason?.[`${season?.userTeamId}:${player?.id}`]?.stats;
  const games = Number(stats?.gp) || 0;
  const actual = games > 0 ? (Number(stats?.min) || 0) / games : 0;
  return { wanted: tier.expect, actual, short: actual < tier.trigger, kid: tier.kid === true };
}
