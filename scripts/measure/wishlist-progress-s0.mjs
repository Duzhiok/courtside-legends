// B115(8) wishlist synthesis progress S0: what the wishlist + crafting
// economy actually gives a progress bar to show — all on real code,
// except the pull loop (see the fast-pull note below): real goldForPull /
// craftCost / bandOf over the real 23,448-card roster pool, standard
// banner, seeded RNG.
//
//   (A) Wishlist hits: for one real person per band (the bref with the most
//       cards in that band), pulls to the FIRST wishHit of any of his season
//       cards, and pulls to the SPECIFIC target season card (the one you
//       would otherwise craft). The redirect is band-conditional: any pull
//       landing in a band holding one of his cards has a 30% redirect, so
//       "any season" and "that season" are very different numbers.
//   (B) Saving for the craft: from 0 gold, refunds only (common 20 /
//       rotation 10 per pull), pulls to afford each band's craft price.
//       Ranked-milestone gold is a separate, deterministic对照 (C), not
//       mixed into the pull loop.
//   (C) Realistic pace: 1 pull/day + 20 ranked games/week at 50% win rate
//       (milestone ¤50/10 wins = ¤2.5/game) -> weeks to craft per band.
//
// Fast-pull note: the real pullCard re-filters the whole 23,448-card pool
// twice per pull (banner pool + cardsNearBand) — measured ~8.5 ms/pull, and
// this S0 needs ~400k pulls, about an hour per run. The 09:35 loop run
// timed out on it and the re-launch died in a runtime restart. So the
// measurement uses a line-for-line replica of pullCard with the per-pull
// filters hoisted to precomputed band lists (B174 precedent): same RNG
// consumption order, same candidate order, same pick. validateReplica()
// below proves it — 0 mismatches vs the real pullCard over 3,000 pulls on
// identical seeded streams — and the S0 aborts if the replica ever drifts.
//
// Determinism: every trial stream is seeded from
// `wishlist-progress-s0|<arm>|<trial>`; run twice, checksums must match.
// Pity is gone (user 2026-11-07): nothing here counts pulls toward a
// forced hit — the progress bar this prices is gold-saved / craft-cost,
// never pulls-since-last-hit.
import { readFileSync } from "node:fs";
import { cardForRow, overall } from "../../js/data/players.js";
import {
  RATE_TABLE,
  bandOf,
  craftCost,
  freshGachaState,
  goldForPull,
  pullCard,
} from "../../js/data/gacha.js";
import { seededStream } from "../../js/core/seededRandom.js";

const ROWS = JSON.parse(
  readFileSync(new URL("../../js/data/roster.json", import.meta.url), "utf8"),
).players;
const POOL = ROWS.map(cardForRow);
console.log(`pool: ${POOL.length} cards`);

const TRIALS_COMMON = 500; // bands where the wait is short
const TRIALS_RARE = 300; // myth / legend target-card waits are long
const CAP_HIT = 20000; // pulls cap for a target-card chase (censored, reported)
const CAP_GOLD = 3000; // pulls cap for saving up (myth mean is ~268, far below)

function median(xs) {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
}
function p90(xs) {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(s.length * 0.9))];
}
function mean(xs) {
  return xs.reduce((a, b) => a + b, 0) / xs.length;
}

// One representative wish person per band: the bref with the most cards in
// that band (most favourable to the redirect — the bar's best case).
const byBand = new Map(RATE_TABLE.map((b) => [b.id, []]));
for (const card of POOL) byBand.get(bandOf(overall(card)).id).push(card);
const reps = RATE_TABLE.map((band) => {
  const cards = byBand.get(band.id);
  const byBref = new Map();
  for (const c of cards) byBref.set(c.bref, [...(byBref.get(c.bref) || []), c]);
  let best = null;
  for (const [bref, list] of byBref) {
    if (!best || list.length > best.list.length) best = { bref, list };
  }
  const target = [...best.list].sort((a, b) => overall(b) - overall(a))[0];
  return { band, bref: best.bref, name: target.name, inBand: best.list.length, bandSize: cards.length, target };
});

for (const r of reps) {
  console.log(
    `${r.band.id} (${r.band.label} ${r.band.min}–${r.band.max}, rate ${(r.band.p * 100).toFixed(1)}%, ` +
      `craft ¤${craftCost(overall(r.target))}): wish=${r.name} (${r.bref}), ` +
      `${r.inBand} cards in band of ${r.bandSize}, target ${r.target.season} OVR ${overall(r.target)}`,
  );
}

let checkA = 0;
let checkB = 0;
let totalPullsB = 0;
let totalRefundB = 0;
const results = [];

// --- Fast pull: a validated replica of pullCard (gacha.js:197) ---
// Same RNG consumption order (rollBand 1 draw; wish-redirect draw only
// when the band holds a wish card; pickOne 1 draw), same candidate order
// (pool order, per band), same pick, same next-gacha arithmetic. The only
// difference from the real pullCard is that the two per-pull pool filters
// are hoisted to precomputed lists: BAND_LISTS (per band, pool order) and,
// per wish person, wishByBand (that person's cards per band).
const BAND_LISTS = new Map();
for (const band of RATE_TABLE) {
  BAND_LISTS.set(
    band.id,
    POOL.filter((c) => {
      const o = overall(c);
      return o >= band.min && o < band.max;
    }),
  );
}
function bandListFor(band) {
  // Same fallback order as cardsNearBand in gacha.js: the band, then higher
  // bands ascending, then lower bands descending; first non-empty wins.
  const index = RATE_TABLE.indexOf(band);
  const order = [
    index,
    ...RATE_TABLE.slice(index + 1).map((_, i) => index + 1 + i),
    ...RATE_TABLE.slice(0, index).map((_, i) => index - 1 - i),
  ];
  for (const i of order) {
    const list = BAND_LISTS.get(RATE_TABLE[i].id);
    if (list.length) return list;
  }
  return POOL;
}
function rollBandReplica(rng) {
  const eligible = RATE_TABLE;
  const total = eligible.reduce((sum, band) => sum + band.p, 0);
  let roll = rng() * total;
  for (const band of eligible) {
    roll -= band.p;
    if (roll <= 0) return band;
  }
  return eligible.at(-1);
}
function pickOneReplica(list, rng) {
  return list[Math.floor(rng() * list.length)] || list[0];
}
function makeFastPull(wishBref) {
  const wishByBand = new Map(
    RATE_TABLE.map((b) => [b.id, BAND_LISTS.get(b.id).filter((p) => p.bref === wishBref)]),
  );
  return function pullCardFast({ gacha, rng }) {
    const band = rollBandReplica(rng);
    const candidates = bandListFor(band);
    const wishCards = wishBref ? wishByBand.get(band.id) : [];
    const wishHit = wishCards.length > 0 && rng() < 0.3; // WISHLIST_REDIRECT, gacha.js:26
    const player = pickOneReplica(wishHit ? wishCards : candidates, rng);
    const rated = overall(player);
    const realOvr = overall(player);
    const next = {
      ...gacha,
      sinceAllstar: rated >= 85 ? 0 : (gacha.sinceAllstar || 0) + 1,
      sinceLegend: rated >= 93 ? 0 : (gacha.sinceLegend || 0) + 1,
      pulls: (gacha.pulls || 0) + 1,
      hadAllstar: !!gacha.hadAllstar || realOvr >= 85,
    };
    return { player, band: bandOf(rated), wishHit, relative: false, gacha: next };
  };
}
function validateReplica() {
  const wishes = ["jamesle01", "willike02", null];
  let checked = 0;
  let mismatches = 0;
  for (const wish of wishes) {
    const fast = makeFastPull(wish);
    const rngA = seededStream(`wishlist-progress-s0|validate|${wish}`);
    const rngB = seededStream(`wishlist-progress-s0|validate|${wish}`);
    let ga = { ...freshGachaState(), wishlist: wish };
    let gb = { ...freshGachaState(), wishlist: wish };
    for (let i = 0; i < 1000; i += 1) {
      const a = pullCard({ pool: POOL, gacha: ga, rng: rngA, ovrOf: overall });
      const b = fast({ gacha: gb, rng: rngB });
      ga = a.gacha;
      gb = b.gacha;
      checked += 1;
      if (
        a.player.id !== b.player.id ||
        a.band.id !== b.band.id ||
        a.wishHit !== b.wishHit ||
        ga.sinceAllstar !== gb.sinceAllstar ||
        ga.sinceLegend !== gb.sinceLegend ||
        ga.pulls !== gb.pulls ||
        ga.hadAllstar !== gb.hadAllstar
      ) mismatches += 1;
    }
  }
  console.log(`replica check: ${mismatches} mismatches / ${checked} pulls (real pullCard vs fast pull)`);
  if (mismatches) throw new Error("fast-pull replica diverged from pullCard — aborting S0");
}
validateReplica();

for (const r of reps) {
  const trials = r.band.id === "myth" || r.band.id === "legend" ? TRIALS_RARE : TRIALS_COMMON;
  const fastPull = makeFastPull(r.bref);
  const toAnyHit = [];
  const toTarget = [];
  let censoredTarget = 0;
  for (let t = 0; t < trials; t += 1) {
    const rng = seededStream(`wishlist-progress-s0|A|${r.band.id}|${t}`);
    let gacha = { ...freshGachaState(), wishlist: r.bref };
    let anyHit = null;
    let targetHit = null;
    for (let pull = 1; pull <= CAP_HIT; pull += 1) {
      const out = fastPull({ gacha, rng });
      gacha = out.gacha;
      if (out.wishHit && anyHit === null) anyHit = pull;
      if (out.player.id === r.target.id && targetHit === null) targetHit = pull;
      if (anyHit !== null && targetHit !== null) break;
    }
    toAnyHit.push(anyHit ?? CAP_HIT);
    if (targetHit === null) censoredTarget += 1;
    toTarget.push(targetHit ?? CAP_HIT);
    checkA += (anyHit ?? CAP_HIT) + (targetHit ?? CAP_HIT);
  }

  const toAfford = [];
  for (let t = 0; t < trials; t += 1) {
    const rng = seededStream(`wishlist-progress-s0|B|${r.band.id}|${t}`);
    let gacha = { ...freshGachaState(), wishlist: r.bref };
    let gold = 0;
    const cost = craftCost(overall(r.target));
    let afford = null;
    for (let pull = 1; pull <= CAP_GOLD; pull += 1) {
      const out = fastPull({ gacha, rng });
      gacha = out.gacha;
      const refund = goldForPull(overall(out.player));
      gold += refund;
      totalRefundB += refund;
      totalPullsB += 1;
      if (gold >= cost && afford === null) {
        afford = pull;
        break;
      }
    }
    toAfford.push(afford ?? CAP_GOLD);
    checkB += afford ?? CAP_GOLD;
  }

  results.push({ r, trials, toAnyHit, toTarget, censoredTarget, toAfford });
  console.log(
    `${r.band.id}: pulls to ANY wishHit median ${median(toAnyHit)} / p90 ${p90(toAnyHit)} / mean ${mean(toAnyHit).toFixed(1)}; ` +
      `to TARGET ${r.target.season} card median ${median(toTarget)} / p90 ${p90(toTarget)} / mean ${mean(toTarget).toFixed(1)} ` +
      `(censored ${censoredTarget}/${trials} at ${CAP_HIT}); ` +
      `pulls to AFFORD craft median ${median(toAfford)} / p90 ${p90(toAfford)} / mean ${mean(toAfford).toFixed(1)}`,
  );
}

const meanRefund = totalRefundB / totalPullsB;
console.log(`\nmean refund per pull (measured): ¤${meanRefund.toFixed(2)} (analytic 0.35*20+0.27*10 = ¤9.70)`);
console.log("--- (C) realistic pace: 1 pull/day + 20 ranked games/week at 50% WR ---");
// Milestone: ¤50 per 10 wins -> ¤5/win -> ¤2.5/game at 50% WR.
const weeklyGold = 7 * meanRefund + 20 * 2.5;
console.log(`weekly gold ≈ 7 pulls x ¤${meanRefund.toFixed(2)} + 20 games x ¤2.50 = ¤${weeklyGold.toFixed(1)}`);
for (const { r, toAfford } of results) {
  const cost = craftCost(overall(r.target));
  const weeks = cost / weeklyGold;
  const pullsOnlyWeeks = mean(toAfford) / 7;
  console.log(
    `${r.band.id}: craft ¤${cost} -> ${weeks.toFixed(1)} weeks at realistic pace; ` +
      `refunds-only ${pullsOnlyWeeks.toFixed(1)} weeks (${mean(toAfford).toFixed(0)} pulls); ` +
      `ranked-only ${((cost / 2.5 / 20)).toFixed(1)} weeks`,
  );
}
console.log(`\nCHECKSUM A=${checkA} B=${checkB}`);
