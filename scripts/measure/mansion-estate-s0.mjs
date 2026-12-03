// Mansion / Estate Center (B115①) S0: what property prices, maintenance fees and
// furniture buffs can be set against — all on real code, nothing re-implemented.
//
//   (A) Coin income: weekly/seasonal gold for a casual and a regular player
//       profile — pure arithmetic over the real constants (ranked pay, hosted
//       taper + weekly cap, ranked milestone, Gold Challenge payout). Reborn
//       seasons pay 0 gold (#14 audit) and the coach-cash economy (salary 5
//       base, renewal 4-20/season) is priced separately: the two wallets are
//       different units and the estate design must pick one (Q1).
//   (B) Perturbation cap: what a fatigue -50% / morale team buff would do to
//       game outcomes, measured on REAL paired-seed GameSim games (CHI 1996
//       vs SEA 1996, N=40 per arm, same seed string per game index across
//       arms). Two real levers exist, so no re-implementation:
//         - morale: team morale is initialised as 55 + coach.buffs.morale
//           (sim.js:3239), so coach { buffs: { morale: +35 } } gives 90
//           (the cap) and { morale: -25 } gives 30. Every arm carries the
//           SAME baseline coach object { buffs: { morale: 0 } } unless the
//           arm changes it: a bare coach object alone moves the game
//           (coach-presence effect, documented by the nocoach arm), so the
//           control must carry it too or the morale delta is confounded.
//         - fatigue: there is NO direct -50% toggle — the engine resets
//           fatigue to 0 at tip-off (sim.js:3169) and accumulates it
//           internally (fatigueAccumFactor / skillFatigueMult). The closest
//           real lever is the stamina_monster skill (burn x0.4, skills.js:3324;
//           also an elite accum factor + later thresholds, so this arm is an
//           UPPER BOUND on a pure -50% buff, not the buff itself). The arm
//           grants stamina_monster to every home player who lacks a stamina
//           skill; players who already hold iron_lungs (x0.36) are untouched.
//       Also measured: the end-of-game fatigue distribution of the home
//       starters in control games, so the owner can see whether fatigue even
//       reaches the ~60 soft threshold (sim.js:4031) in a normal game.
//   (C) Furniture vs income: every Lifestyle Shop furniture piece (8 items,
//       shopCatalog.js) priced against both profiles — weeks to buy each
//       piece and the full set; plus what a maintenance fee would cost in
//       coach-salary terms.
//
// Usage: node scripts/measure/mansion-estate-s0.mjs [gamesPerArm=200]
// Deterministic: same args print the same totals (checksum at the end).
import { readFileSync } from "node:fs";
import { realTeam } from "../../tests/helpers/realGame.js";
import { GameSim } from "../../js/engine/sim.js";
import { hashSeed, seededStream } from "../../js/core/seededRandom.js";
import { SHOP_ITEMS } from "../../js/data/shopCatalog.js";
import { HOUSE_TIERS, COACH_BASE_SALARY } from "../../js/career/balance.js";

const N = Number(process.argv[2] || 200);
const STAMINA_SKILLS = ["iron_lungs", "stamina_monster", "motor_engine"];
const avg = (xs) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : 0);
const sd = (xs) => Math.sqrt(avg(xs.map((x) => (x - avg(xs)) ** 2)));
const f1 = (v) => (Math.round(v * 10) / 10).toFixed(1);
const f2 = (v) => (Math.round(v * 100) / 100).toFixed(2);

/** One real game, paired by seed string. `mutate` edits the cloned home team. */
function playOne(i, mutate) {
  const home = realTeam("CHI", 1996);
  const away = realTeam("SEA", 1996);
  if (mutate) mutate(home);
  const sim = new GameSim({
    home: structuredClone(home),
    away: structuredClone(away),
    youSide: "home",
    injuries: false,
    speed: 3,
    lang: "en",
    rng: seededStream(hashSeed(`mansion-s0|g${i}`)),
  });
  const snap = sim.runFast() || sim.snapshot();
  const starters = [...(snap.home?.roster || [])]
    .sort((a, b) => (b.stats?.min || 0) - (a.stats?.min || 0))
    .slice(0, 5);
  return {
    hs: snap.score.home,
    as: snap.score.away,
    margin: snap.score.home - snap.score.away,
    homeWin: snap.score.home > snap.score.away,
    starterFatigue: starters.map((p) => p.fatigue ?? 0),
    starterFatigueMax: Math.max(0, ...starters.map((p) => p.fatigue ?? 0)),
    onCourtFatigue: (snap.home?.onCourt || []).map((p) => p.fatigue ?? 0),
  };
}

const ARMS = [
  { id: "control", label: "control (coach morale buff 0 -> morale 55)", mutate: (h) => { h.coach = { buffs: { morale: 0 } }; } },
  {
    id: "nocoach",
    label: "no-coach game (documents the coach-presence effect; NOT a baseline)",
    mutate: null,
  },
  {
    id: "morale90",
    label: "morale 90 (coach buffs.morale +35, the cap)",
    mutate: (h) => { h.coach = { buffs: { morale: 35 } }; },
  },
  {
    id: "morale30",
    label: "morale 30 (coach buffs.morale -25)",
    mutate: (h) => { h.coach = { buffs: { morale: -25 } }; },
  },
  {
    id: "fatigueBuff",
    label: "fatigue buff (stamina_monster x0.4 burn, UPPER BOUND on -50%)",
    mutate: (h) => {
      h.coach = { buffs: { morale: 0 } };
      for (const p of h.players) {
        if (!(p.skills || []).some((s) => STAMINA_SKILLS.includes(s))) {
          p.skills = [...(p.skills || []), "stamina_monster"];
        }
      }
    },
  },
];

// How diluted is the fatigue arm? Count CHI 1996 holders before the grant.
const chi = realTeam("CHI", 1996);
const alreadyStamina = chi.players.filter((p) => (p.skills || []).some((s) => STAMINA_SKILLS.includes(s))).length;
const alreadyIron = chi.players.filter((p) => (p.skills || []).includes("iron_lungs")).length;
console.log(`CHI 1996 top-10: ${alreadyStamina}/10 already hold a stamina skill (${alreadyIron} iron_lungs x0.36, untouched by the grant); the rest gain stamina_monster x0.4.`);

let checksum = 0;
const results = {};
for (const arm of ARMS) {
  const games = [];
  for (let i = 0; i < N; i++) games.push(playOne(i, arm.mutate));
  const wins = games.filter((g) => g.homeWin).length;
  const margins = games.map((g) => g.margin);
  const pts = games.map((g) => g.hs);
  const fatMeans = games.map((g) => avg(g.starterFatigue));
  const fatMaxes = games.map((g) => g.starterFatigueMax);
  const over60 = games.flatMap((g) => g.starterFatigue).filter((f) => f >= 60).length;
  const totalStarters = games.length * 5;
  results[arm.id] = { wins, marginMean: avg(margins), ptsMean: avg(pts), fatMean: avg(fatMeans), fatMaxMean: avg(fatMaxes), over60, totalStarters };
  checksum = (checksum + wins * 101 + Math.round(avg(margins) * 100) * 7 + Math.round(avg(fatMeans) * 100) * 3 + over60 * 13) % 1000000007;
  console.log(`${arm.id} (n=${N}): home win ${wins}/${N} (${f1((100 * wins) / N)}%), margin ${f2(avg(margins))} (SD ${f2(sd(margins))}, home pts ${f1(avg(pts))}) | starter fatigue end-of-game mean ${f1(avg(fatMeans))} (max mean ${f1(avg(fatMaxes))}), starters >=60: ${over60}/${totalStarters}`);
}
console.log(`coach-presence effect: no-coach game differs from the identical coach-morale-0 game (wins ${results.nocoach.wins} vs ${results.control.wins}, margin ${f2(results.nocoach.marginMean)} vs ${f2(results.control.marginMean)}, home pts ${f1(results.nocoach.ptsMean)} vs ${f1(results.control.ptsMean)}) — that is why every arm carries the same baseline coach object; morale deltas are read against control, never against nocoach.`);

// (A) Gold income profiles — real constants, no sim (sources in the header).
const RANKED_EXPECTED = (40 + 12) / 2; // 26/game at 50% win, account.js:436
const MILESTONE_PER_GAME = 50 / 20; // +50 gold per 10 career wins = per 20 games at 50%
const HOSTED_DAY = 195; // 50% win, B47 measurement
const HOSTED_WEEK_CAP = 650; // 25 rewarded games, #14 S0 §C
const CHALLENGE_TITLE = 2100; // 5-win title, RP S0 §6C
const PROFILES = {
  casual: { label: "casual: 3 ranked games/week, no hosted, no challenge", rankedPerWeek: 3, hostedDaysPerWeek: 0, challengesPerWeek: 0 },
  regular: { label: "regular: 5 ranked + hosted to the weekly cap + 1 challenge title/month", rankedPerWeek: 5, hostedDaysPerWeek: 7, challengesPerWeek: 0.25 },
};
console.log(`\n(A) gold income (real constants): ranked expected ¤${RANKED_EXPECTED}/game + milestone ¤${MILESTONE_PER_GAME}/game; hosted ¤${HOSTED_DAY}/day, weekly cap ¤${HOSTED_WEEK_CAP}; challenge title ¤${CHALLENGE_TITLE}`);
for (const [id, p] of Object.entries(PROFILES)) {
  const ranked = p.rankedPerWeek * (RANKED_EXPECTED + MILESTONE_PER_GAME);
  const hosted = Math.min(p.hostedDaysPerWeek * HOSTED_DAY, HOSTED_WEEK_CAP);
  const challenge = p.challengesPerWeek * CHALLENGE_TITLE;
  const weekly = ranked + hosted + challenge;
  console.log(`  ${id} (${p.label}): ¤${f1(weekly)}/week (ranked ¤${f1(ranked)} + hosted ¤${hosted} + challenge ¤${f1(challenge)}); 4-week season ¤${Math.round(weekly * 4)}; Reborn season ¤0 (no gold emitted in js/reborn)`);
  PROFILES[id].weekly = weekly;
}

// (C) Furniture vs income + coach-cash comparison.
const furniture = SHOP_ITEMS.filter((i) => i.effect?.type === "furniture").sort((a, b) => a.price - b.price);
const furnitureTotal = furniture.reduce((s, i) => s + i.price, 0);
console.log(`\n(C) furniture (8 pieces, shopCatalog.js): cheapest ¤${furniture[0].price} (${furniture[0].zh}), priciest ¤${furniture[furniture.length - 1].price} (${furniture[furniture.length - 1].zh}), full set ¤${furnitureTotal}`);
for (const item of furniture) {
  console.log(`  ${item.zh} ¤${item.price}: casual ${(item.price / PROFILES.casual.weekly).toFixed(1)} weeks, regular ${(item.price / PROFILES.regular.weekly).toFixed(1)} weeks`);
}
console.log(`  full set ¤${furnitureTotal}: casual ${(furnitureTotal / PROFILES.casual.weekly).toFixed(1)} weeks (${(furnitureTotal / PROFILES.casual.weekly / 4).toFixed(1)} 4-week seasons), regular ${(furnitureTotal / PROFILES.regular.weekly).toFixed(1)} weeks`);
console.log(`  coach-cash comparison (different wallet): base salary ${COACH_BASE_SALARY}/season; house tiers ${Object.entries(HOUSE_TIERS).map(([k, t]) => `${k} ${t.cost} (mood +${t.moodBonus})`).join(", ")}; mansion ${HOUSE_TIERS.mansion.cost} = ${(HOUSE_TIERS.mansion.cost / COACH_BASE_SALARY).toFixed(0)} base-salary seasons / ${(HOUSE_TIERS.mansion.cost / 20).toFixed(1)} top-renewal (20/season) seasons; a 1%/season maintenance fee on a mansion = ${(HOUSE_TIERS.mansion.cost * 0.01).toFixed(1)} cash/season = ${((HOUSE_TIERS.mansion.cost * 0.01) / COACH_BASE_SALARY * 100).toFixed(0)}% of base salary`);
console.log(`checksum ${checksum} (same args => same checksum)`);
