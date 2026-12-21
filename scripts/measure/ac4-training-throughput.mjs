// Academy AC4 audit measurement (read-only): does a "Training Load" state have anything left to limit, and does the current
// Training Camp already reward logging in often (the "electronic pet" pull the owner does not want)?
//
// Every number comes from a real constant or function (DURATIONS, xpRequired, TIER_BUDGETS, CAMPS, the real roster sample).
// The only assumptions are the login patterns, printed with the results. Nothing here touches a save or the engine.
//
//   A. Lifetime cap: XP, days, gold to spend a card's WHOLE growth budget (cheapest attrs vs the card's strongest attrs).
//   B. Login premium: one slot, a player who comes back every R hours always restarts the best session. XP/day and gold/XP.
//   C. Does a session-per-card + slots + gold + lifetime budget already cap the load? Utilisation can never pass 100%.
//
// Usage: node scripts/measure/ac4-training-throughput.mjs [rosterStep=5]
import { createMemoryStorage } from "../../tests/helpers/memoryStorage.js";

globalThis.localStorage = globalThis.localStorage || createMemoryStorage();
const { loadSampleRoster } = await import("../../tests/helpers/sampleRoster.js");
const { trainingTier } = await import("../../js/data/trainingCamp.js");
const { CAMPS, DURATIONS, TIER_BUDGETS, xpRequired, ATTR_CEILING } = await import("../../js/data/trainingRules.js");

const STEP = Number(process.argv[2]) || 5;
const roster = await loadSampleRoster(STEP);
const ATTRS = [...new Set(Object.values(CAMPS).flatMap((c) => c.attrs))];
const HOUR = 3600_000;
const median = (a) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];
const pct = (a, p) => [...a].sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(a.length * p))];

// ---- A. lifetime cap ---------------------------------------------------------------------------------------------------
/** XP of the next `points` points of one attribute, in order, never past the cap or 99. */
function stepsOf(base, perAttr) {
  const out = [];
  for (let b = 0; b < perAttr && base + b < ATTR_CEILING; b++) out.push(xpRequired(base + b));
  return out;
}
function budgetXp(card, tier) {
  const { perAttr, total } = TIER_BUDGETS[tier];
  const per = ATTRS.map((a) => ({ base: Math.round(Number(card[a]) || 0), steps: stepsOf(Math.round(Number(card[a]) || 0), perAttr) }));
  // cheapest: the `total` cheapest marginal points anywhere (marginals only rise inside one attribute, so this is reachable).
  const cheapest = per.flatMap((p) => p.steps).sort((a, b) => a - b).slice(0, total).reduce((s, n) => s + n, 0);
  // specialist: fill the card's strongest attributes first, in order.
  let left = total;
  let strongest = 0;
  for (const p of [...per].sort((a, b) => b.base - a.base)) {
    for (const x of p.steps) { if (left <= 0) break; strongest += x; left -= 1; }
  }
  return { cheapest, strongest };
}
const byTier = {};
for (const card of roster) {
  const tier = trainingTier(card);
  (byTier[tier] ||= []).push(budgetXp(card, tier));
}

// ---- B. login premium --------------------------------------------------------------------------------------------------
/** One slot, the player returns every R hours (never earlier) and restarts the best session for that rhythm. */
function bestFor(R, cut = 0) {
  let best = null;
  for (const [id, d] of Object.entries(DURATIONS)) {
    const ms = Math.round(d.ms * (1 - cut));
    const cycle = Math.ceil(ms / (R * HOUR)) * R; // hours until the slot is restarted
    const row = { id, cycle, xpPerDay: (d.xp / cycle) * 24, goldPerDay: (d.cost / cycle) * 24, goldPerXp: d.cost / d.xp, idle: 1 - ms / HOUR / cycle };
    if (!best || row.xpPerDay > best.xpPerDay + 1e-9 || (Math.abs(row.xpPerDay - best.xpPerDay) < 1e-9 && row.goldPerXp < best.goldPerXp)) best = row;
  }
  return best;
}
const RHYTHMS = [["every 2h", 2], ["every 4h", 4], ["twice a day", 12], ["daily", 24], ["every 3 days", 72], ["weekly", 168], ["monthly", 720]];

console.log(`roster sample: ${roster.length} real cards (every ${STEP}th season)`);
console.log("\n=== A. spending a card's WHOLE lifetime growth budget (one card, one slot, the rhythm's best session) ===");
console.log("tier         budget(pts)  XP cheapest/strongest (median)   days at daily / weekly (strongest)   gold at daily (strongest)   cards");
for (const tier of Object.keys(TIER_BUDGETS)) {
  const rows = byTier[tier];
  if (!rows) continue;
  const b = TIER_BUDGETS[tier];
  const cheap = median(rows.map((r) => r.cheapest));
  const strong = median(rows.map((r) => r.strongest));
  const d = bestFor(24), w = bestFor(168);
  console.log(`${tier.padEnd(11)} ${String(b.total).padStart(5)}/${b.perAttr}      ${String(cheap).padStart(6)} / ${String(strong).padStart(6)}                  ${(strong / d.xpPerDay).toFixed(0).padStart(5)}d / ${(strong / w.xpPerDay).toFixed(0).padStart(5)}d                    ¤${Math.round(strong * d.goldPerXp)}           ${rows.length}`);
}

console.log("\n=== B. login premium: one slot, XP/day and gold per XP by how often the player comes back ===");
console.log("rhythm         best session   cycle   XP/day   gold/day   gold/XP   slot idle   vs daily XP   with both time items (-20%): XP/day");
const daily = bestFor(24);
for (const [name, R] of RHYTHMS) {
  const r = bestFor(R), e = bestFor(R, 0.2);
  console.log(`${name.padEnd(14)} ${r.id.padEnd(12)} ${String(r.cycle).padStart(5)}h  ${r.xpPerDay.toFixed(1).padStart(6)}  ${r.goldPerDay.toFixed(0).padStart(8)}  ${r.goldPerXp.toFixed(2).padStart(8)}  ${(r.idle * 100).toFixed(0).padStart(7)}%   ${(r.xpPerDay / daily.xpPerDay).toFixed(2).padStart(8)}x   ${e.xpPerDay.toFixed(1).padStart(8)}`);
}

console.log("\n=== C. is there anything left for a Training Load to limit? ===");
const maxXpPerDay = Math.max(...Object.values(DURATIONS).map((d) => (d.xp / (d.ms / HOUR)) * 24));
const minXpPerDay = Math.min(...Object.values(DURATIONS).map((d) => (d.xp / (d.ms / HOUR)) * 24));
console.log(`one card, one session at a time -> its utilisation is at most 100%. Fastest possible XP/day on a card: ${maxXpPerDay.toFixed(0)} (warm-up, restarted every 2h);`);
console.log(`slowest rhythm that is still a real session: ${minXpPerDay.toFixed(0)} XP/day. Ratio of the two: ${(maxXpPerDay / minXpPerDay).toFixed(2)}x; the max is a hard ceiling on the rate, the lifetime budget is a hard ceiling on the total.`);
console.log("Existing limiters: 1 session per card, 2-4 slots per base, gold per session, per-attribute + total + 99 caps (bankXp). Mood/energy/load would be a 5th and 6th limiter on the SAME quantity (XP rate).");
