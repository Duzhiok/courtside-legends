// E2/B218 premium-market coach/skill fee calibration measurement (READ-ONLY).
//   node scripts/measure/premium-coach-skill-fees.mjs
// Player tiers were owner-calibrated 2026-12-06 (all-star fee 100, legend 300; ordinary shelf + 1 featured).
// Coach/skill fees are still first-version (30/60/25/50). This script ONLY measures, from the real modules:
// PREMIUM_KINDS bands/fees, careerCoachPrice, skillPackShopPrice, playerPrice, premiumBlocker, and the real
// ordinary shop builders (rollCareerCoachShop, rollSkillShopOffers). No price/band logic is re-implemented.
// PLAYERS is lazily built in the browser, so player cards are built from roster.json via seasonToCard (the
// same pool the shop draws from) and passed to premiumMarket through its `pool` override.
// Ordinary refresh costs / skill shelf size live unexported in js/app.js (COACH_REFRESH_COST 30,
// SKILL_REFRESH_COST 25, SKILL_SHOP_SIZE 1); the values are cited here, not re-derived.
// Sampling is seeded (seededStream): skill rolls go through withRng (js/core/rng.js); the coach builder's
// shuffle reads Math.random directly, so Math.random is swapped for the seeded stream during that sample.
import { readFileSync } from "node:fs";
import { PREMIUM_KINDS, premiumBlocker, bandCheapest } from "../../js/career/premiumMarket.js";
import { COACHES } from "../../js/data/coaches.js";
import { careerCoachPrice, rollCareerCoachShop, CAREER_COACH_SHOP_SIZE } from "../../js/career/coachMarket.js";
import { listBuyableSkillPacks, skillPackShopPrice, skillRarity, rollSkillShopOffers } from "../../js/data/skills.js";
import { seasonToCard } from "../../js/data/players.js";
import { playerPrice } from "../../js/data/intangibles.js";
import { MARKET_REFRESH_COST } from "../../js/engine/careerEconomy.js";
import { seededStream } from "../../js/core/seededRandom.js";
import { withRng } from "../../js/core/rng.js";

const COACH_REFRESH_COST = 30; // js/app.js (unexported)
const SKILL_REFRESH_COST = 25; // js/app.js (unexported)
const SKILL_SHOP_SIZE = 1;     // js/app.js (unexported)
// Gold levels: 600 = challenge start (careerTeams.js isYou ? 600); 1000/2000/3000 span the unspent
// stage-entry anchors 920/1320/1800/2360 and the 3900 all-wins whole-run total
// (docs/implementation/gold-challenge-economy-measurement.md).
const GOLD_LEVELS = [600, 1000, 2000, 3000];
const SAMPLES = 20000;

const median = (xs) => { const s = [...xs].sort((a, b) => a - b); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const pct = (x, d = 1) => `${(x * 100).toFixed(d)}%`;
const f2 = (x) => x.toFixed(2);

const playerCards = JSON.parse(readFileSync(new URL("../../js/data/roster.json", import.meta.url), "utf8")).players.map((r) => seasonToCard(r));
const POOLS = {
  player: { items: playerCards, price: playerPrice, person: (p) => p.bref },
  coach: { items: COACHES, price: careerCoachPrice, person: (x) => x.nameEn || x.name },
  skill: { items: listBuyableSkillPacks(), price: skillPackShopPrice, person: (x) => x.id },
};
const bandOf = (kind) => { const k = PREMIUM_KINDS[kind]; const p = POOLS[k.domain]; return p.items.filter((x) => k.inBand(x)).map((x) => ({ item: x, price: p.price(x) })); };
const KINDS = Object.keys(PREMIUM_KINDS);

console.log("E2/B218 premium coach/skill fee calibration — measurement only, no fee/price changed");
console.log(`player cards built from roster.json: ${playerCards.length}; coaches: ${COACHES.length}; buyable skill packs: ${POOLS.skill.items.length}\n`);

console.log("== 1. Band pool, band price distribution, fee vs median band price (player tiers = owner-calibrated reference)");
console.log("kind            fee count  pool people  price min/med/max      fee%med  fee/item");
for (const kind of KINDS) {
  const k = PREMIUM_KINDS[kind], band = bandOf(kind), prices = band.map((x) => x.price);
  const people = new Set(band.map((x) => POOLS[k.domain].person(x.item))).size;
  console.log(
    `${kind.padEnd(15)} ${String(k.fee).padStart(4)} ${String(k.count).padStart(5)} ${String(band.length).padStart(5)} ${String(people).padStart(6)}` +
    `  ${Math.min(...prices)}/${median(prices)}/${Math.max(...prices)}`.padEnd(22) +
    `${pct(k.fee / median(prices)).padStart(7)}  ${(k.fee / k.count).toFixed(1)}`);
}

console.log("\n== 2. Affordability: minimum gold not `short`-blocked (fee + cheapest band item; verified via premiumBlocker),");
console.log("   and share of the band affordable after the fee at each gold level");
console.log(`kind            minGold  cheapest   ${GOLD_LEVELS.map((g) => `@${g}`.padStart(7)).join("")}`);
for (const kind of KINDS) {
  const k = PREMIUM_KINDS[kind], band = bandOf(kind), prices = band.map((x) => x.price);
  const pool = k.domain === "player" ? playerCards : undefined;
  const career = (gold) => ({ kind: "career", gold, team: { players: [] }, hiredCoachIds: [], coachShop: [], skillInventory: [] });
  const cheapest = bandCheapest(kind, career(0), { pool });
  const minGold = k.fee + cheapest;
  const atMin = premiumBlocker(kind, career(minGold), { pool });
  const belowMin = premiumBlocker(kind, career(minGold - 1), { pool });
  if (atMin !== null || belowMin !== "short") throw new Error(`${kind}: blocker check failed at ${minGold}: ${atMin}/${belowMin}`);
  const shares = GOLD_LEVELS.map((g) => pct(prices.filter((p) => p <= g - k.fee).length / prices.length, 0).padStart(7)).join("");
  console.log(`${kind.padEnd(15)} ${String(minGold).padStart(7)}  ${String(cheapest).padStart(8)}   ${shares}`);
}

console.log("\n== 3. Ordinary-shelf natural hit rate (does an ordinary refresh already show a band item?)");
// Coaches: ordinary shelf is 1 uniform pick from the unblocked pool (shuffle + take CAREER_COACH_SHOP_SIZE).
// Analytic p = band/pool (no exclusions); cross-checked by sampling the real builder with a seeded Math.random.
{
  const famous = bandOf("coach_famous").length, legend = bandOf("coach_legend").length, total = COACHES.length;
  const rng = seededStream("e2-coach-ordinary");
  const realRandom = Math.random;
  Math.random = rng;
  let hitFamous = 0, hitLegend = 0;
  try {
    for (let i = 0; i < SAMPLES; i++) {
      const c = { hiredCoachIds: [], team: {} };
      const [pick] = rollCareerCoachShop(c, CAREER_COACH_SHOP_SIZE);
      if (PREMIUM_KINDS.coach_famous.inBand(pick)) hitFamous++;
      if (PREMIUM_KINDS.coach_legend.inBand(pick)) hitLegend++;
    }
  } finally { Math.random = realRandom; }
  console.log(`coach ordinary shelf: size ${CAREER_COACH_SHOP_SIZE}, refresh ¤${COACH_REFRESH_COST}, pool ${total} (no exclusions; current/hired coaches are excluded in play, shifting p slightly)`);
  for (const [kind, bandN, hits] of [["coach_famous", famous, hitFamous], ["coach_legend", legend, hitLegend]]) {
    const p = bandN / total;
    console.log(`  ${kind}: analytic p=${bandN}/${total}=${pct(p)}; sampled real builder ${hits}/${SAMPLES}=${pct(hits / SAMPLES)};` +
      ` expected ordinary refreshes to see one ${f2(1 / p)} (¤${Math.round(COACH_REFRESH_COST / p)} at ¤${COACH_REFRESH_COST}) vs premium fee ¤${PREMIUM_KINDS[kind].fee} once`);
  }
}
// Skills: ordinary shelf is 1 pack, but rollSkillShopOffers' first (only, at size 1) slot is the "highlight"
// slot: ~28% mythic-first / 42% legendary-first / 30% epic-first (js/data/skills.js), so the ordinary shelf
// is ALWAYS epic-or-better when those tiers are non-empty. Sampled through the real builder, sequentially,
// with app.js's recent-18 soft exclusion (skillShopRecent) and no owned-skill avoid set.
{
  const rng = seededStream("e2-skill-ordinary");
  const counts = {};
  let recent = [], prev = [];
  withRng(rng, () => {
    for (let i = 0; i < SAMPLES; i++) {
      recent = [...new Set([...recent, ...prev])].slice(-18);
      const offers = rollSkillShopOffers(SKILL_SHOP_SIZE, recent, new Set(), "zh");
      prev = offers.map((x) => x.id);
      recent = [...new Set([...recent, ...prev])].slice(-24);
      const r = skillRarity(offers[0].id);
      counts[r] = (counts[r] || 0) + 1;
    }
  });
  console.log(`skill ordinary shelf: size ${SKILL_SHOP_SIZE}, refresh ¤${SKILL_REFRESH_COST}, sequential sample of real builder n=${SAMPLES} (recent-18 soft exclusion as in app.js)`);
  console.log(`  rarity mix: ${Object.entries(counts).sort().map(([r, n]) => `${r} ${pct(n / SAMPLES)}`).join(", ")}`);
  for (const kind of ["skill_premium", "skill_legend"]) {
    const hits = kind === "skill_premium" ? (counts.epic || 0) : (counts.legendary || 0) + (counts.mythic || 0);
    const p = hits / SAMPLES;
    console.log(`  ${kind}: sampled p=${pct(p)}; expected ordinary refreshes to see one ${f2(1 / p)} (¤${Math.round(SKILL_REFRESH_COST / p)} at ¤${SKILL_REFRESH_COST})` +
      ` vs premium fee ¤${PREMIUM_KINDS[kind].fee} once for ${PREMIUM_KINDS[kind].count} guaranteed`);
  }
}

console.log("\n== 4. What the fee buys per kind (count asymmetry)");
console.log(`player kinds: fee includes an ordinary shelf re-roll (worth ¤${MARKET_REFRESH_COST} when roster >= 8, free under 8) + 1 featured card; net over an ordinary refresh ¤${PREMIUM_KINDS.player_allstar.fee - MARKET_REFRESH_COST}/¤${PREMIUM_KINDS.player_legend.fee - MARKET_REFRESH_COST}.`);
console.log("coach kinds: fee buys 1 guaranteed coach, ordinary coach shelf untouched (no re-roll included).");
console.log("skill kinds: fee buys 2 guaranteed packs, ordinary skill shelf untouched (no re-roll included).");
for (const kind of KINDS) {
  const k = PREMIUM_KINDS[kind];
  console.log(`  ${kind}: ¤${k.fee} / ${k.count} guaranteed = ¤${(k.fee / k.count).toFixed(1)} per guaranteed item`);
}

console.log("\n== 5. Band exhaustion: how many premium payouts can ever happen in one run (pool minus owned exclusions)");
console.log("Exclusions (premiumMarket.bandPool): coaches hired this run / current staff / on ordinary shelf leave the band;");
console.log("skills on any roster player or in the skill library leave the band; players bought/used/on roster leave it.");
for (const kind of KINDS) {
  const k = PREMIUM_KINDS[kind], band = bandOf(kind);
  const people = new Set(band.map((x) => POOLS[k.domain].person(x.item))).size;
  console.log(`  ${kind}: pool ${band.length} (${people} distinct ${k.domain === "skill" ? "packs" : "people"}); at most ${band.length} items can ever be taken from the band` +
    ` = ${Math.ceil(band.length / k.count)} fully-paying premium refreshes if every shown item is bought/hired (each also costs its band price).`);
}
console.log("Note: coach bands have no per-person dedupe — coach_legend's 3 cards are 2 people (Phil Jackson x2 + Popovich),");
console.log("so both Jackson cards can be offered/hired in one run; player bands dedupe by bref.");
