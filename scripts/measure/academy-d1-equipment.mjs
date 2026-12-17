// Academy D1 (ACADEMY-PHASE0-AUDIT.md section 3): would training EQUIPMENT amplify the gold -> growth economy (B47)?
// Read-only. Nothing here changes a game rule; the equipment scenarios are hypotheticals that do not exist in the game.
//
//   A. Income: the REAL settleHosted() with a fake match result (win probability p), so the real taper and
//      the real weekly paid-game cap decide the gold. Averaged over many accounts and 8 weeks.
//   B. Cost: gold to spend a card's WHOLE tier budget (TIER_BUDGETS) from the real xpRequired() ladder, at each
//      duration's XP-per-gold. The budget is the hard cap on growth, so it is the most a card can ever buy.
//   C. Equipment: more slots / shorter sessions / more XP per session, against A and B.
//
// Usage: node scripts/measure/academy-d1-equipment.mjs
import { hostedGoldPerDay } from "./lib/hostedIncome.mjs";

const { DURATIONS, INITIAL_SLOTS, TIER_BUDGETS, xpRequired } = await import("../../js/data/trainingRules.js");

const DAY = 86400000;
const incomePerDay = {};
console.log("A. hosted-league gold income (real settleHosted, real taper + weekly cap; scripts/measure/lib/hostedIncome.mjs)");
for (const winRate of [0.3, 0.5, 0.7, 0.9]) {
  incomePerDay[winRate] = hostedGoldPerDay(winRate);
  console.log(`   win ${String(winRate * 100).padStart(3)}%: ¤${(incomePerDay[winRate] * 7).toFixed(0).padStart(4)} / week = ¤${incomePerDay[winRate].toFixed(1).padStart(5)} / day  (200 accounts x 8 weeks)`);
}

// ---- B. cost to spend a whole tier budget -------------------------------------------------------------------------
// Typical rating of a card in that tier BEFORE training; spend the budget +1 at a time, always on the cheapest attribute
// that still has room under perAttr (a player buying the cheapest growth first is the cheapest way to reach the cap).
const BASE_RATING = { common: 60, good: 68, allstar: 76, superstar: 84, legend: 90 };
function xpToSpendBudget(tier) {
  const { perAttr, total } = TIER_BUDGETS[tier];
  const attrs = Array.from({ length: 12 }, () => BASE_RATING[tier]); // 4 camps x 3 attributes
  const bought = attrs.map(() => 0);
  let xp = 0;
  for (let point = 0; point < total; point += 1) {
    const open = attrs.map((v, i) => i).filter((i) => bought[i] < perAttr);
    const i = open.reduce((best, k) => (attrs[k] < attrs[best] ? k : best));
    xp += xpRequired(attrs[i]);
    attrs[i] += 1;
    bought[i] += 1;
  }
  return xp;
}
const xpPerGold = (id) => DURATIONS[id].xp / DURATIONS[id].cost;
console.log("\nB. XP and gold to spend one card's WHOLE growth budget (the most it can ever buy)");
console.log("   tier        pts    XP     gold @ warmup | regular | fullDay | intensive | elite");
for (const tier of Object.keys(TIER_BUDGETS)) {
  const xp = xpToSpendBudget(tier);
  const gold = Object.keys(DURATIONS).map((id) => `¤${(xp / xpPerGold(id)).toFixed(0).padStart(5)}`).join(" | ");
  console.log(`   ${tier.padEnd(10)} ${String(TIER_BUDGETS[tier].total).padStart(3)} ${String(xp).padStart(6)}   ${gold}`);
}

// ---- C. hypothetical equipment ------------------------------------------------------------------------------------
// slots: parallel cards. time: session length multiplier. xp: XP per session multiplier. Gold price per session unchanged.
const SCENARIOS = [
  { name: "no equipment (shipped)", slots: INITIAL_SLOTS, time: 1, xp: 1 },
  { name: "+1 slot", slots: INITIAL_SLOTS + 1, time: 1, xp: 1 },
  { name: "+2 slots", slots: INITIAL_SLOTS + 2, time: 1, xp: 1 },
  { name: "sessions 25% shorter", slots: INITIAL_SLOTS, time: 0.75, xp: 1 },
  { name: "+10% XP per session", slots: INITIAL_SLOTS, time: 1, xp: 1.1 },
  { name: "+1 slot, -25% time, +10% XP", slots: INITIAL_SLOTS + 1, time: 0.75, xp: 1.1 },
];
const SQUAD = 8;
const squadXp = SQUAD * xpToSpendBudget("good");
const camp = DURATIONS.fullDay;
console.log(`\nC. equipment, one squad of ${SQUAD} 'good' cards, full-day camps (¤${camp.cost}, ${camp.xp} XP, ${camp.ms / 3600000}h)`);
console.log("   scenario                          burn/day  XP/day  days to cap squad  gold to cap squad  hosted(50%) covers");
const baseGold = squadXp / xpPerGold("fullDay");
for (const s of SCENARIOS) {
  const sessionsPerDay = s.slots / (camp.ms / DAY * s.time);
  const burn = sessionsPerDay * camp.cost;
  const xpDay = sessionsPerDay * camp.xp * s.xp;
  const gold = squadXp / s.xp / xpPerGold("fullDay");
  console.log(
    `   ${s.name.padEnd(33)} ¤${burn.toFixed(0).padStart(5)}  ${xpDay.toFixed(0).padStart(6)}  ${(squadXp / xpDay).toFixed(1).padStart(17)}  ` +
    `¤${gold.toFixed(0).padStart(6)} (${(100 * gold / baseGold).toFixed(0)}%)  ${(100 * incomePerDay[0.5] / burn).toFixed(0).padStart(5)}% of burn`,
  );
}
