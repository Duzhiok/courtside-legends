// Gold Challenge economy measurement (READ-ONLY, product review P0-4). Nothing here changes a price or a reward.
//   node scripts/measure/gold-challenge-economy.mjs
// The question the owner has to sign: what should a title buy, and where does late gold go?
// Inputs are the game's own numbers: playerPrice (intangibles.js), careerResultReward (careerEconomy.js), the 32 -> 16 -> 8 -> 4 -> final ladder (careerBracket.js),
// skillPackShopPrice / careerCoachPrice, MARKET_REFRESH_COST 50 (app.js). The ladder is MODELLED, not simulated: in a 4-team pod a surviving path is ~2 wins per
// stage (opener + winners match, or one loss + revival + decider), the final is first to 2. "stumble" = one extra loss (40) in every stage.
import { readFileSync } from "node:fs";
import { seasonToCard, overall } from "../../js/data/players.js";
import { playerPrice } from "../../js/data/intangibles.js";
import { careerResultReward } from "../../js/engine/careerEconomy.js";
import { SKILL_PACKS, skillPackShopPrice } from "../../js/data/skills.js";
import { COACHES } from "../../js/data/coaches.js";
import { careerCoachPrice } from "../../js/career/coachMarket.js";

const START_GOLD = 600;          // careerTeams.js makeRandomCareerTeam / historical field: isYou ? 600
const MARKET_REFRESH = 50;
const STAGES = [[1, "32→16"], [2, "16→8"], [3, "8→4"], [4, "4→2"], [5, "Final"]];   // c.round per stage
const WINS_PER_STAGE = 2;
const pct = (arr, q) => { const s = [...arr].sort((a, b) => a - b); return s.length ? s[Math.min(s.length - 1, Math.floor(q * s.length))] : null; };
const f = (n) => (n == null ? "-" : String(Math.round(n)));

// PLAYERS is built lazily in the browser, so build the same cards straight from the roster rows (every season, as the shop pool does).
const ROWS = JSON.parse(readFileSync(new URL("../../js/data/roster.json", import.meta.url), "utf8")).players;
const pool = ROWS.map((r) => { const c = seasonToCard(r); return { ovr: overall(c), price: playerPrice(c) }; });
console.log(`player-seasons priced: ${pool.length}\n`);

console.log("== price by overall band (¤)");
const BANDS = [["<70", (o) => o < 70], ["70-74", (o) => o >= 70 && o < 75], ["75-79", (o) => o >= 75 && o < 80], ["80-84", (o) => o >= 80 && o < 85],
  ["85-89", (o) => o >= 85 && o < 90], ["90-94", (o) => o >= 90 && o < 95], ["95+", (o) => o >= 95]];
for (const [name, ok] of BANDS) {
  const ps = pool.filter((x) => ok(x.ovr)).map((x) => x.price);
  console.log(`  ${name.padEnd(6)} n ${String(ps.length).padStart(5)}  p10 ${f(pct(ps, 0.1)).padStart(4)}  median ${f(pct(ps, 0.5)).padStart(4)}  p90 ${f(pct(ps, 0.9)).padStart(4)}  max ${f(Math.max(...ps, 0)).padStart(4)}`);
}

console.log(`\n== income (start ¤${START_GOLD}); reward = 120+40*round per win, ¤40 per loss, title 400+100*round`);
const winAt = (r) => careerResultReward({ youWin: true, round: r });
let clean = START_GOLD, stumble = START_GOLD;
const entering = [];
for (const [r, label] of STAGES) {
  entering.push({ r, label, clean, stumble });
  clean += WINS_PER_STAGE * winAt(r);
  stumble += WINS_PER_STAGE * winAt(r) + careerResultReward({ youWin: false, round: r });
}
const title = careerResultReward({ champion: true, round: 5 });
console.log(`  win reward by round: ${STAGES.map(([r]) => `r${r} ¤${winAt(r)}`).join("  ")};  loss ¤${careerResultReward({ round: 1 })};  title (r5) ¤${title}`);
console.log(`  whole run, clean: ¤${START_GOLD} + ¤${clean - START_GOLD} in games + ¤${title} title = ¤${clean + title}; with one loss per stage ¤${stumble + title - 0}`);
console.log("  gold on hand ENTERING each stage if nothing was spent (upper bound of what can be saved):");
for (const e of entering) console.log(`    ${e.label.padEnd(6)} clean ¤${String(e.clean).padStart(5)}   stumble ¤${String(e.stumble).padStart(5)}`);

console.log("\n== what that gold reaches: share of each OVR band priced at or under the gold entering a stage (clean run)");
const star = (min) => pool.filter((x) => x.ovr >= min);
for (const e of entering) {
  const row = [85, 90, 95].map((m) => { const s = star(m); return `${m}+ ${String(Math.round((s.filter((x) => x.price <= e.clean).length / s.length) * 100)).padStart(3)}%`; });
  console.log(`  ${e.label.padEnd(6)} (¤${String(e.clean).padStart(5)}): ${row.join("   ")}`);
}

console.log("\n== wins needed to pay for ONE player from zero, at the average win reward of the stage you are in (median / p90 price of the band)");
for (const [name, ok] of BANDS.slice(3)) {
  const ps = pool.filter((x) => ok(x.ovr)).map((x) => x.price);
  const row = STAGES.map(([r]) => `r${r}: ${Math.ceil(pct(ps, 0.5) / winAt(r))}/${Math.ceil(pct(ps, 0.9) / winAt(r))}`);
  console.log(`  ${name.padEnd(6)} ${row.join("   ")}   (median ¤${f(pct(ps, 0.5))}, p90 ¤${f(pct(ps, 0.9))})`);
}

console.log("\n== sinks other than players");
const packs = Object.values(SKILL_PACKS).filter((p) => p && p.id);
const byPrice = {};
for (const p of packs) { const k = skillPackShopPrice(p); byPrice[k] = (byPrice[k] || 0) + 1; }
console.log(`  skill packs: ${packs.length}, price -> count ${JSON.stringify(byPrice)}; skill-shop refresh ¤25`);
const coachPrices = COACHES.map((c) => careerCoachPrice(c));
console.log(`  coaches: ${COACHES.length}, price min ${f(Math.min(...coachPrices))} median ${f(pct(coachPrices, 0.5))} max ${f(Math.max(...coachPrices))}; coach-market refresh ¤30, player-market refresh ¤${MARKET_REFRESH} (free under 8 players)`);
console.log(`  refreshing the player market 5 times a stage costs ¤${5 * MARKET_REFRESH}, i.e. ${Math.round((5 * MARKET_REFRESH / (WINS_PER_STAGE * winAt(3))) * 100)}% of a mid-run stage's income`);
