// Academy D1 step 4: the WHOLE account gold economy, to put a price on training equipment (owner: not from hosted income alone).
// Read-only. Every number comes from a real constant or a real function; the only assumptions are the play patterns, listed in the output.
//
//   Sources: ranked (real recordRankedResult), the 10-win milestone (dailyTasks), My Team seasons (seasonRewards table),
//            hosted league (real settleHosted via lib/hostedIncome.mjs). One-time: level-2 reward, recycling dead copies.
//            Daily tasks pay XP and a free card, NOT gold (only the ranked milestone pays gold): checked in dailyTasks.js.
//   Sinks:   training burn (DURATIONS, per slot), crafting a wished card (CRAFT_COST), the shop's price range.
//
// Usage: node scripts/measure/academy-d1-account-economy.mjs
import { createMemoryStorage } from "../../tests/helpers/memoryStorage.js";
import { hostedGoldPerDay } from "./lib/hostedIncome.mjs";

globalThis.localStorage = globalThis.localStorage || createMemoryStorage();
const { recordRankedResult } = await import("../../js/data/account.js");
const { MILESTONE_GOLD, MILESTONE_WINS } = await import("../../js/data/dailyTasks.js");
const { MY_TEAM_GOLD } = await import("../../js/myteam/seasonRewards.js");
const { DURATIONS, EQUIPMENT, INITIAL_SLOTS } = await import("../../js/data/trainingRules.js");
const { craftCost } = await import("../../js/data/gacha.js");
const { recycleValue } = await import("../../js/data/accountRecycle.js");
const { loadSampleRoster } = await import("../../tests/helpers/sampleRoster.js");
const { overall } = await import("../../js/data/players.js");

// ---- real pays ----------------------------------------------------------------------------------------------------
const payOf = (won) => {
  const acc = { id: "pay-probe", gold: 0, playerIds: [] };
  recordRankedResult(acc, won);
  return acc.gold;
};
const RANKED = { win: payOf(true), loss: payOf(false) };
const rankedPerGame = (winRate) => winRate * RANKED.win + (1 - winRate) * RANKED.loss;
const milestonePerGame = (winRate) => (winRate * MILESTONE_GOLD) / MILESTONE_WINS;
const seasonGold = (variant, wins, losses, { playoffs, champion }) => {
  const t = MY_TEAM_GOLD[variant];
  return wins * t.win + losses * t.loss + t.completion + (playoffs ? t.playoffs : 0) + (champion ? t.champion : 0);
};

console.log(`REAL PAYS  ranked win ¤${RANKED.win} / loss ¤${RANKED.loss} (no daily cap in code); milestone ¤${MILESTONE_GOLD} per ${MILESTONE_WINS} ranked wins; daily tasks: XP + a free card, no gold`);
console.log("\n1. Gold per GAME PLAYED (what a player trades their time for)");
for (const winRate of [0.4, 0.5, 0.6]) {
  console.log(`   ranked at ${winRate * 100}% wins: ¤${(rankedPerGame(winRate) + milestonePerGame(winRate)).toFixed(1)} (¤${rankedPerGame(winRate).toFixed(1)} + milestone ¤${milestonePerGame(winRate).toFixed(1)})`);
}
const q = seasonGold("quick", 12, 8, { playoffs: true, champion: false });
const qc = seasonGold("quick", 14, 6, { playoffs: true, champion: true });
const f = seasonGold("full", 50, 32, { playoffs: true, champion: false });
console.log(`   My Team 20-game season, 12-8, playoffs: ¤${q} = ¤${(q / 20).toFixed(1)}/game; champion at 14-6: ¤${qc} = ¤${(qc / 20).toFixed(1)}/game`);
console.log(`   My Team 82-game season, 50-32, playoffs: ¤${f} = ¤${(f / 82).toFixed(1)}/game`);

// ---- patterns -----------------------------------------------------------------------------------------------------
const hosted = hostedGoldPerDay(0.5);
console.log(`\n2. Gold per DAY by play pattern (ranked at 50% wins + milestone + hosted ¤${hosted.toFixed(1)}/day, which needs no play)`);
const PATTERNS = [
  { name: "casual (3 ranked games/day, the daily-task amount)", short: "casual", games: 3 },
  { name: "regular (10 ranked games/day)", short: "regular", games: 10 },
  { name: "heavy (25 ranked games/day)", short: "heavy", games: 25 },
];
const income = {};
for (const p of PATTERNS) {
  income[p.name] = p.games * (rankedPerGame(0.5) + milestonePerGame(0.5)) + hosted;
  console.log(`   ${p.name.padEnd(52)} ¤${income[p.name].toFixed(0).padStart(4)}/day`);
}

// ---- burn ---------------------------------------------------------------------------------------------------------
const burnPerSlotDay = (id) => (DURATIONS[id].cost * 24 * 3600e3) / DURATIONS[id].ms;
console.log("\n3. What training burns per slot per day (the gold only matters if a player can't fund it)");
for (const id of Object.keys(DURATIONS)) console.log(`   ${id.padEnd(10)} ¤${burnPerSlotDay(id).toFixed(0).padStart(3)}/slot/day   ¤${(DURATIONS[id].xp / DURATIONS[id].cost).toFixed(2)} XP per gold`);
const burnFullDay = burnPerSlotDay("fullDay");
console.log("   share of the burn each pattern funds, every slot busy on full-day camps:");
for (const p of PATTERNS) {
  const cells = [2, 3, 4].map((slots) => `${slots} slots ${Math.round((100 * income[p.name]) / (slots * burnFullDay)).toString().padStart(3)}%`);
  console.log(`   ${p.short.padEnd(8)} ${cells.join(" | ")}`);
}

// ---- one-time stock + shop scale --------------------------------------------------------------------------------
const roster = await loadSampleRoster();
const junk = roster.filter((c) => overall(c) < 80);
const values = junk.map((c) => recycleValue(c).gold).sort((a, b) => a - b);
console.log(`\n4. Scale: recycling a card under 80 OVR pays ¤${values[Math.floor(values.length / 2)]} median (¤${values[0]}-${values[values.length - 1]}, n=${values.length}); crafting a wished card ¤60 (common) to ¤${craftCost(95)} (95 OVR); the shop sells items from ¤50 to ¤800`);

// ---- equipment price anchors --------------------------------------------------------------------------------------
console.log("\n5. Days of gross income an item costs (income not spent on anything else; real players spend, so read as a floor)");
const ids = Object.keys(EQUIPMENT);
console.log(`   ${"item".padEnd(8)} price  ${PATTERNS.map((p) => p.short.padStart(8)).join("")}`);
for (const id of ids) {
  console.log(`   ${id.padEnd(8)} ${String(EQUIPMENT[id].price).padStart(5)}  ${PATTERNS.map((p) => (EQUIPMENT[id].price / income[p.name]).toFixed(1).padStart(8)).join("")}`);
}
const total = ids.reduce((sum, id) => sum + EQUIPMENT[id].price, 0);
console.log(`   ${"WHOLE SET".padEnd(8)} ${String(total).padStart(5)}  ${PATTERNS.map((p) => (total / income[p.name]).toFixed(1).padStart(8)).join("")}`);
console.log(`\n   (2 base slots on full-day camps burn ¤${INITIAL_SLOTS * burnFullDay}/day; each bay adds ¤${burnFullDay}/day of running cost on top of its price)`);
