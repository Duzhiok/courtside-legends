// B115(2) soul / max-star breakthrough S0: what the star + soul economy
// actually gives a "break through ★5" feature to price — all on real code,
// except the pull loop (see the fast-pull note below): real bandOf /
// overall / goldForPull over the real 23,448-card roster pool, standard
// banner, seeded RNG. The duplicate / soul rules are modelled line-for-line
// from js/data/accountGacha.js applyPlayerPull + starUpWithSouls:
//   - same card pulled & owned & stars < 5 -> +1 star on that card
//   - same card pulled & owned & stars = 5 -> +2 souls
//   - same person, other season, not owned -> card joins + 1 soul
//   - same person, other season, already owned -> +1 star on THAT card
//     (not a soul — the +1 soul only fires while the version is new)
//   - 3 souls -> +1 star on any owned card of that person (auto-spent here:
//     the fastest path to ★5, i.e. the best case for the feature)
// Pity is gone (user 2026-11-07): nothing here counts pulls toward a
// forced hit. Pulls are the daily draw only (1/day, 20% coach share —
// modelled from drawOneCard's COACH_SHARE = 0.2); there is no gold pull.
//
//   (A) Roster facts: versions/person, band sizes, skill-count histogram
//       (is a "5th skill slot" still meaningful?), signature coverage.
//   (B) Per band, one representative target (the bref with the most cards
//       in that band, wishlisted — best case): pulls to first own it,
//       pulls to ★5, souls left at ★5, pulls from ★5 to +3 souls (the
//       breakthrough price in the Stitch brief), versions owned at ★5.
//   (C) Realistic pace: 1 draw/day -> years to ★5 / breakthrough.
//
// Fast-pull note: same validated replica as wishlist-progress-s0 (B115(8)):
// the real pullCard re-filters the whole 23,448-card pool twice per pull
// (~8.5 ms/pull); this S0 needs millions of pulls. The replica hoists the
// per-pull filters to precomputed band lists (B174 precedent): same RNG
// consumption order, same candidate order, same pick. validateReplica()
// proves it — 0 mismatches vs the real pullCard over 3,000 pulls on
// identical seeded streams — and the S0 aborts if the replica ever drifts.
// The 20% coach share is an extra modelled layer on top (one rng() draw
// per day, matching drawOneCard's order: coach roll first, then pullCard).
import { readFileSync } from "node:fs";
import { cardForRow, overall } from "../../js/data/players.js";
import {
  AURA_HOLDERS,
  SEASON_SIGNATURE_SKILLS,
  SIGNATURE_SKILLS,
} from "../../js/data/skills.js";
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

// --- (A) roster facts ---
const byBref = new Map();
for (const c of POOL) byBref.set(c.bref, [...(byBref.get(c.bref) || []), c]);
const people = byBref.size;
const versions = [...byBref.values()].map((l) => l.length);
const vHist = { 1: 0, 2: 0, "3-5": 0, "6-10": 0, "11+": 0 };
for (const v of versions) {
  if (v === 1) vHist[1] += 1;
  else if (v === 2) vHist[2] += 1;
  else if (v <= 5) vHist["3-5"] += 1;
  else if (v <= 10) vHist["6-10"] += 1;
  else vHist["11+"] += 1;
}
console.log(
  `people: ${people}; versions/person 1:${vHist[1]} 2:${vHist[2]} 3-5:${vHist["3-5"]} 6-10:${vHist["6-10"]} 11+:${vHist["11+"]} (max ${Math.max(...versions)})`,
);
const byBand = new Map(RATE_TABLE.map((b) => [b.id, []]));
for (const card of POOL) byBand.get(bandOf(overall(card)).id).push(card);
for (const b of RATE_TABLE) {
  const cards = byBand.get(b.id);
  const persons = new Set(cards.map((c) => c.bref)).size;
  console.log(`band ${b.id} (${b.label} ${b.min}-${b.max}, ${(b.p * 100).toFixed(1)}%): ${cards.length} cards, ${persons} people`);
}

// Skill-count histogram: cards are built by seasonToCard -> assignSkillPacks,
// so (card.skills || []).length is the real at-birth count (MAX_SKILL_SLOTS = 7).
const skillHist = {};
let zeroSkills = 0;
for (const c of POOL) {
  const n = (c.skills || []).length;
  skillHist[n] = (skillHist[n] || 0) + 1;
  if (n === 0) zeroSkills += 1;
}
console.log(
  `skills/card histogram: ${Object.entries(skillHist).sort((a, b) => a[0] - b[0]).map(([k, v]) => `${k}:${v}`).join(" ")}`,
);
const atLeast5 = Object.entries(skillHist).filter(([k]) => Number(k) >= 5).reduce((a, [, v]) => a + v, 0);
console.log(
  `zero-skill cards: ${zeroSkills} (${(100 * zeroSkills / POOL.length).toFixed(1)}%); >=5 skills: ${atLeast5} (${(100 * atLeast5 / POOL.length).toFixed(1)}%); at cap 7: ${skillHist[7] || 0}`,
);

// Signature coverage: brefs with a named signature / season signature / aura.
const covered = new Set([
  ...Object.keys(SIGNATURE_SKILLS),
  ...Object.keys(SEASON_SIGNATURE_SKILLS).map((k) => k.split(":")[0]),
  ...Object.keys(AURA_HOLDERS),
]);
console.log(
  `named signature/aura coverage: ${covered.size} of ${people} people (${(100 * covered.size / people).toFixed(1)}%) have a named signature or aura in the exported maps (SIGNATURE_SKILLS ${Object.keys(SIGNATURE_SKILLS).length} brefs, SEASON ${Object.keys(SEASON_SIGNATURE_SKILLS).length} keys, AURA ${Object.keys(AURA_HOLDERS).length} brefs; TRAIT_SKILLS is module-private so the trait fallback is not counted — this is a lower bound)`,
);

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

// One representative target per band: the bref with the most cards in that
// band (most favourable to soul income — the breakthrough's best case).
const reps = RATE_TABLE.map((band) => {
  const cards = byBand.get(band.id);
  const byB = new Map();
  for (const c of cards) byB.set(c.bref, [...(byB.get(c.bref) || []), c]);
  let best = null;
  for (const [bref, list] of byB) {
    if (!best || list.length > best.list.length) best = { bref, list };
  }
  const target = [...best.list].sort((a, b) => overall(b) - overall(a))[0];
  return {
    band,
    bref: best.bref,
    name: target.name,
    versions: byBref.get(best.bref).length,
    inBand: best.list.length,
    bandSize: cards.length,
    target,
    hasSignature: covered.has(best.bref),
  };
});
for (const r of reps) {
  console.log(
    `${r.band.id}: target=${r.name} (${r.bref}), ${r.target.season} OVR ${overall(r.target)}, ` +
      `${r.inBand} cards in band of ${r.bandSize}, ${r.versions} versions total, named signature: ${r.hasSignature ? "yes" : "no"}`,
  );
}

// --- Fast pull: validated replica of pullCard (gacha.js) ---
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
    const rngA = seededStream(`soul-breakthrough-s0|validate|${wish}`);
    const rngB = seededStream(`soul-breakthrough-s0|validate|${wish}`);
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

// --- (B) pull sim: draws (days) to own -> ★5 -> +3 souls for breakthrough ---
const CAP_DRAWS = 12000; // ~33 years at 1 draw/day; censored beyond this
const SOULS_AT_MAX_STAR = 2;
let checksum = 0;

for (const r of reps) {
  const trials = r.band.id === "myth" || r.band.id === "legend" ? 100 : r.band.id === "superstar" ? 150 : 200;
  const fastPull = makeFastPull(r.bref);
  const toOwn = [];
  const toStar5 = [];
  const soulsLeftAt5 = [];
  const soulsEarnedAt5 = [];
  const versionsAt5 = [];
  const toBreakthrough = [];
  let censoredOwn = 0;
  let censoredStar5 = 0;
  let censoredBreak = 0;
  for (let t = 0; t < trials; t += 1) {
    const rng = seededStream(`soul-breakthrough-s0|B|${r.band.id}|${t}`);
    let gacha = { ...freshGachaState(), wishlist: r.bref };
    const stars = new Map(); // card id -> merges (0..5)
    let souls = 0;
    let soulsEarned = 0;
    let ownDraw = null;
    let star5Draw = null;
    let breakDraw = null;
    for (let draw = 1; draw <= CAP_DRAWS; draw += 1) {
      if (rng() < 0.2) continue; // coach share: the day's draw is a coach, no card
      const out = fastPull({ gacha, rng });
      gacha = out.gacha;
      const card = out.player;
      if (card.bref !== r.bref) continue;
      if (!stars.has(card.id)) {
        stars.set(card.id, 0);
        souls += 1;
        soulsEarned += 1;
        if (card.id === r.target.id && ownDraw === null) ownDraw = draw;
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
        let ts = stars.get(r.target.id);
        while (ts < MAX_STARS && souls >= SOULS_PER_STAR) {
          souls -= SOULS_PER_STAR;
          ts += 1;
          stars.set(r.target.id, ts);
        }
        if (ts >= MAX_STARS && star5Draw === null) {
          star5Draw = draw;
          soulsLeftAt5.push(souls);
          soulsEarnedAt5.push(soulsEarned);
          versionsAt5.push(stars.size);
        }
        if (star5Draw !== null && souls >= SOULS_PER_STAR && breakDraw === null) {
          breakDraw = draw;
        }
      }
      if (breakDraw !== null) break;
    }
    if (ownDraw === null) censoredOwn += 1;
    if (star5Draw === null) censoredStar5 += 1;
    if (breakDraw === null) censoredBreak += 1;
    toOwn.push(ownDraw ?? CAP_DRAWS);
    toStar5.push(star5Draw ?? CAP_DRAWS);
    toBreakthrough.push(breakDraw ?? CAP_DRAWS);
    checksum += (ownDraw ?? CAP_DRAWS) + (star5Draw ?? CAP_DRAWS) + (breakDraw ?? CAP_DRAWS);
  }
  console.log(
    `${r.band.id}: draws to OWN median ${median(toOwn)} / p90 ${p90(toOwn)} (censored ${censoredOwn}/${trials}); ` +
      `to ★5 median ${median(toStar5)} / p90 ${p90(toStar5)} (censored ${censoredStar5}/${trials}); ` +
      `souls left at ★5 median ${soulsLeftAt5.length ? median(soulsLeftAt5) : "-"} / earned median ${soulsEarnedAt5.length ? median(soulsEarnedAt5) : "-"} / versions owned median ${versionsAt5.length ? median(versionsAt5) : "-"}; ` +
      `★5 -> +3 souls (breakthrough fund) median ${median(toBreakthrough)} / p90 ${p90(toBreakthrough)} (censored ${censoredBreak}/${trials})`,
  );
}

console.log("\n--- (C) realistic pace: 1 draw/day (20% are coaches, so 0.8 player cards/day) ---");
console.log("reads: draws/365 = years at 1 draw/day; level packs (Lv.5 x1, Lv.50 x3) and 2 welcome tickets are one-off, not a pace.");
console.log(`\nCHECKSUM=${checksum}`);
