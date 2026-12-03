// B115(2) Soul Awakening — price calibration for the owner's initial prices
// (common 3 / elite 5 / all-star 8 / legend 12 souls, "to calibrate against
// real soul inventory and income").
//
// (A) Roster arithmetic for the PROPOSED tier mapping (design doc §9):
//     common  = common band; elite = rotation + starter;
//     allstar = allstar + superstar; legend = legend + myth.
//     Cards, distinct people (tiers overlap — one person has cards in several
//     bands), and people by best-card tier (disjoint partition).
// (B) Simulation per band x two targets: BEST case (most-versioned person,
//     same targets and seed streams as the S0 — the best-case column must
//     reproduce the S0 §6 table exactly) and WORST case (a 1-version person,
//     the 39% of people with near-zero soul bonus). For each: draws to own
//     the target card, draws to ★5, souls left at ★5, and draws from ★5 to
//     the tier price. Same account rules as the S0 (same-card -> star,
//     new version -> +1 soul, max-star dup -> +2 souls, 3 souls auto-spent
//     to star the target as soon as banked).
// (C) Calibration verdict per tier: souls held at ★5 vs the price, and the
//     extra draws needed to cover the price from ★5.
//
// Fast-pull replica: same validated replica of pullCard as the S0 (real
// pullCard re-filters the 23,448-card pool twice per pull, ~8.5 ms/pull;
// this run needs ~1M pulls). validateReplica() proves 0 mismatches vs the
// real pullCard over 3,000 pulls on identical seeded streams; aborts on drift.
//
// Determinism: every trial stream is seeded from
// `soul-breakthrough-calib|B|<band>|<case>|<trial>` (best case reuses the
// S0 namespace so its numbers reproduce the S0 exactly); run twice,
// checksums must match.
import { readFileSync } from "node:fs";
import { cardForRow, overall } from "../../js/data/players.js";
import {
  MAX_STARS,
  RATE_TABLE,
  SOULS_PER_STAR,
  bandOf,
  freshGachaState,
  pullCard,
} from "../../js/data/gacha.js";
import { seededStream } from "../../js/core/seededRandom.js";

const ROWS = JSON.parse(
  readFileSync(new URL("../../js/data/roster.json", import.meta.url), "utf8"),
).players;
const POOL = ROWS.map(cardForRow);
console.log(`pool: ${POOL.length} cards`);

// --- Proposed tier mapping (PROPOSAL — see design doc §9) ---
const TIERS = {
  common: { price: 3, bands: ["common"], zh: "普通", en: "Common" },
  elite: { price: 5, bands: ["rotation", "starter"], zh: "精英", en: "Elite" },
  allstar: { price: 8, bands: ["allstar", "superstar"], zh: "全明星", en: "All-Star" },
  legend: { price: 12, bands: ["legend", "myth"], zh: "传奇", en: "Legend" },
};
const TIER_OF_BAND = {};
for (const [tierId, t] of Object.entries(TIERS)) {
  for (const b of t.bands) TIER_OF_BAND[b] = tierId;
}

function median(xs) {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
}
function p90(xs) {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(s.length * 0.9))];
}

// --- (A) roster arithmetic ---
const byBand = new Map(RATE_TABLE.map((b) => [b.id, []]));
for (const card of POOL) byBand.get(bandOf(overall(card)).id).push(card);
const byBref = new Map();
for (const c of POOL) byBref.set(c.bref, [...(byBref.get(c.bref) || []), c]);
const bestTierOfPerson = new Map(); // disjoint partition by the person's best card
for (const [bref, list] of byBref) {
  const best = [...list].sort((a, b) => overall(b) - overall(a))[0];
  bestTierOfPerson.set(bref, TIER_OF_BAND[bandOf(overall(best)).id]);
}
for (const [tierId, t] of Object.entries(TIERS)) {
  const cards = t.bands.flatMap((b) => byBand.get(b));
  const people = new Set(cards.map((c) => c.bref));
  const bestInTier = [...bestTierOfPerson.values()].filter((x) => x === tierId).length;
  const versions = [...people].map((b) => byBref.get(b).length);
  console.log(
    `tier ${tierId} (${t.zh}, price ${t.price} souls, bands ${t.bands.join("+")}): ` +
      `${cards.length} cards, ${people.size} distinct people ` +
      `(best-card partition: ${bestInTier} people), versions/person median ${median(versions)}`,
  );
}
for (const band of RATE_TABLE) {
  const cards = byBand.get(band.id);
  const people = new Set(cards.map((c) => c.bref));
  const oneVersion = [...people].filter((b) => byBref.get(b).length === 1).length;
  console.log(
    `band ${band.id}: ${cards.length} cards, ${people.size} people, ` +
      `1-version people ${oneVersion} (${(100 * oneVersion / people.size).toFixed(0)}%)`,
  );
}

// --- Targets: best case (most versions in band, S0 rep) + worst case (1 version) ---
function bandTargets(band) {
  const cards = byBand.get(band.id);
  const byB = new Map();
  for (const c of cards) byB.set(c.bref, [...(byB.get(c.bref) || []), c]);
  let best = null;
  for (const [bref, list] of byB) {
    if (!best || list.length > best.list.length) best = { bref, list };
  }
  const bestTarget = [...best.list].sort((a, b) => overall(b) - overall(a))[0];
  // Worst case: first card in roster order whose person has exactly 1 version.
  const worstCard = cards.find((c) => byBref.get(c.bref).length === 1);
  return [
    { kind: "best", bref: best.bref, name: bestTarget.name, target: bestTarget, versions: byBref.get(best.bref).length },
    worstCard
      ? { kind: "worst", bref: worstCard.bref, name: worstCard.name, target: worstCard, versions: 1 }
      : null,
  ].filter(Boolean);
}
const targets = RATE_TABLE.flatMap((band) => bandTargets(band).map((t) => ({ ...t, band })));
for (const t of targets) {
  console.log(
    `${t.band.id} [${t.kind}]: target=${t.name} (${t.bref}), ${t.target.season} OVR ${overall(t.target)}, ` +
      `${t.versions} versions total, tier ${TIER_OF_BAND[t.band.id]} price ${TIERS[TIER_OF_BAND[t.band.id]].price}`,
  );
}

// --- Fast pull: validated replica of pullCard (same as the S0) ---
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
  const total = RATE_TABLE.reduce((sum, band) => sum + band.p, 0);
  let roll = rng() * total;
  for (const band of RATE_TABLE) {
    roll -= band.p;
    if (roll <= 0) return band;
  }
  return RATE_TABLE.at(-1);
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
    const rngA = seededStream(`soul-breakthrough-calib|validate|${wish}`);
    const rngB = seededStream(`soul-breakthrough-calib|validate|${wish}`);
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
  if (mismatches) throw new Error("fast-pull replica diverged from pullCard — aborting calibration");
}
validateReplica();

// --- (B) pull sim: draws to own -> ★5 -> tier price ---
const CAP_DRAWS = 12000; // ~33 years at 1 draw/day; censored beyond this
const SOULS_AT_MAX_STAR = 2;
let checksum = 0;
const byTierPrice = {}; // tier -> { best: {left, extra}, worst: {...} } for the verdict

for (const t of targets) {
  const price = TIERS[TIER_OF_BAND[t.band.id]].price;
  const trials = t.band.id === "myth" || t.band.id === "legend" ? 100 : t.band.id === "superstar" ? 150 : 200;
  // Best case reuses the S0 seed namespace so its numbers reproduce the S0 exactly.
  const seedNs = t.kind === "best" ? "soul-breakthrough-s0" : "soul-breakthrough-calib";
  const fastPull = makeFastPull(t.bref);
  const toOwn = [];
  const toStar5 = [];
  const soulsLeftAt5 = [];
  const soulsEarnedAt5 = [];
  const toPrice = [];
  let censoredOwn = 0;
  let censoredStar5 = 0;
  let censoredPrice = 0;
  for (let n = 0; n < trials; n += 1) {
    const rng = seededStream(`${seedNs}|B|${t.band.id}|${n}`);
    let gacha = { ...freshGachaState(), wishlist: t.bref };
    const stars = new Map();
    let souls = 0;
    let soulsEarned = 0;
    let ownDraw = null;
    let star5Draw = null;
    let priceDraw = null;
    for (let draw = 1; draw <= CAP_DRAWS; draw += 1) {
      if (rng() < 0.2) continue; // coach share: the day's draw is a coach, no card
      const out = fastPull({ gacha, rng });
      gacha = out.gacha;
      const card = out.player;
      if (card.bref !== t.bref) continue;
      if (!stars.has(card.id)) {
        stars.set(card.id, 0);
        souls += 1;
        soulsEarned += 1;
        if (card.id === t.target.id && ownDraw === null) ownDraw = draw;
      } else {
        const st = stars.get(card.id);
        if (st < MAX_STARS) stars.set(card.id, st + 1);
        else {
          souls += SOULS_AT_MAX_STAR;
          soulsEarned += SOULS_AT_MAX_STAR;
        }
      }
      // Fastest path: spend souls on the target the moment 3 are banked.
      if (ownDraw !== null) {
        let ts = stars.get(t.target.id);
        while (ts < MAX_STARS && souls >= SOULS_PER_STAR) {
          souls -= SOULS_PER_STAR;
          ts += 1;
          stars.set(t.target.id, ts);
        }
        if (ts >= MAX_STARS && star5Draw === null) {
          star5Draw = draw;
          soulsLeftAt5.push(souls);
          soulsEarnedAt5.push(soulsEarned);
        }
        if (star5Draw !== null && souls >= price && priceDraw === null) {
          priceDraw = draw;
        }
      }
      if (priceDraw !== null) break;
    }
    if (ownDraw === null) censoredOwn += 1;
    if (star5Draw === null) censoredStar5 += 1;
    if (priceDraw === null) censoredPrice += 1;
    toOwn.push(ownDraw ?? CAP_DRAWS);
    toStar5.push(star5Draw ?? CAP_DRAWS);
    toPrice.push(priceDraw ?? CAP_DRAWS);
    checksum += (ownDraw ?? CAP_DRAWS) + (star5Draw ?? CAP_DRAWS) + (priceDraw ?? CAP_DRAWS);
  }
  const leftMed = soulsLeftAt5.length ? median(soulsLeftAt5) : 0;
  const extraMed = median(toPrice.map((d, i) => d - toStar5[i]));
  console.log(
    `${t.band.id} [${t.kind}] price ${price}: draws to OWN median ${median(toOwn)} (censored ${censoredOwn}/${trials}); ` +
      `to ★5 median ${median(toStar5)} (censored ${censoredStar5}/${trials}); ` +
      `souls left at ★5 median ${leftMed} / earned median ${soulsEarnedAt5.length ? median(soulsEarnedAt5) : "-"}; ` +
      `★5 -> price ${price} median +${extraMed} draws (censored ${censoredPrice}/${trials})`,
  );
  const tierId = TIER_OF_BAND[t.band.id];
  byTierPrice[tierId] = byTierPrice[tierId] || { best: [], worst: [] };
  byTierPrice[tierId][t.kind].push({ leftMed, extraMed, price });
}

// --- (C) calibration verdict per tier (range across the tier's bands) ---
console.log("\n--- (C) calibration verdict (median; best case = most versions, worst = 1 version) ---");
for (const [tierId, t] of Object.entries(TIERS)) {
  const range = (rows, key) => {
    if (!rows?.length) return "-";
    const vs = rows.map((r) => r[key]);
    return vs.length === 1 ? `${vs[0]}` : `${Math.min(...vs)}–${Math.max(...vs)}`;
  };
  const b = byTierPrice[tierId]?.best || [];
  const w = byTierPrice[tierId]?.worst || [];
  const bestLeft = b.length ? Math.min(...b.map((r) => r.leftMed)) : null;
  const verdict = !b.length
    ? "no data"
    : bestLeft >= t.price
      ? `price ${t.price} already covered at ★5 (best case holds ${range(b, "leftMed")}) — souls do not gate this tier; the chase must come from the cultivation condition`
      : `price ${t.price} is a real gate at ★5 (best case holds ${range(b, "leftMed")}, +${range(b, "extraMed")} draws to cover)`;
  console.log(
    `tier ${tierId} (${t.zh}, price ${t.price}): best case souls at ★5 median ${range(b, "leftMed")}, ` +
      `extra draws to price median +${range(b, "extraMed")}; ` +
      `worst case souls at ★5 median ${range(w, "leftMed")}, extra draws +${range(w, "extraMed")} — ${verdict}`,
  );
}
console.log(`\nCHECKSUM=${checksum}`);
