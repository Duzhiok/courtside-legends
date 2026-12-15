// B236 B+C joint long-run league acceptance: does the generated league hold its distribution over
// 20 seasons once attrition/selection exists (the slice B/C cohorts had neither)? Read-only measurement:
// production generator v2 + ceilings (slice B) + type-aware declineWithoutHistory (slice C), no parameter
// is tuned here. Same yardstick as prospect-league-s3.mjs / prospect-potential-b.mjs / prospect-ageing-c.mjs:
// formula OVR of the 14 ratings (lib/prospectMetrics.mjs), real rotation 2015-2024 = mean 64.3, sd 6.4,
// 7% >= 75 (rotation = >=30 gp, >=15 mpg seasons; the better half of a league).
//
// League model (explicit, and deliberately simple):
//   - 30 teams x 15 roster spots = cap 450 (assumed league size; the measurement is per-league-shape,
//     and the cap sensitivity below covers 12/18-man rosters). Each summer 60 generated prospects enter:
//     the production Career draft is 2 rounds (js/modes/leagueCareer.js rounds: 2) and round 2 draws a
//     FRESH full pool (advanceDraftRoundIfNeeded), not the round-1 leftovers, so inflow is two full
//     classes a year, not one class split in two. Drawn here as one class of 60 (same distribution;
//     rookieClassForYear players [] -> all generated, as in the earlier scripts; draft years 2026+,
//     era shape frozen at 2024 by the generator).
//   - Ageing is the production path: advancePlayerOneYear -> declineWithoutHistory with ceilings.
//   - Attrition/selection: hard retirement at age 40; after each draft the league keeps the top-450
//     by formula OVR and cuts the rest (no contracts, no position quotas, no injuries, no minutes model).
//   - "Rotation" for the yardstick comparison = the top 270 by OVR (30 x 9), the generated analogue of
//     the real >=15 mpg set. Full-league numbers are reported alongside; the real column is rotation-only.
//   - Initial league: generated cohorts only, as in every earlier B236 script. 15 warm-up summers of
//     inflow+ageing+selection build the season-1 stock, so season 1 is already a mature age structure,
//     not a rookie league; "initial" below = that warm-up stock, "inflow" = men who entered from
//     season 1 on. At inflow 60 the cap binds throughout warm-up, so season 1 is at steady state;
//     seasons 5/10/20 test for drift from there.
//   - Sensitivity: cap 360 (30x12) and 540 (30x18) at inflow 60, and inflow 30/yr at cap 450 (a
//     one-round draft). The verdict must not hinge on these choices.
// Usage: node scripts/measure/prospect-league-bc.mjs [leagues=20] [seasons=20]
import { readFileSync } from "node:fs";
import { buildCareerSpanIndex } from "../../js/data/careerArc.js";
import { completeProspectCard } from "../../js/data/prospectCard.js";
import { advancePlayerOneYear } from "../../js/engine/develop.js";
import { rookieClassForYear, PROSPECT_GENERATOR } from "../../js/engine/leagueDraft.js";
import { ovr } from "./lib/prospectMetrics.mjs";
import { seededStream } from "./lib/prospectModel.mjs";
import { realPopulations } from "./lib/prospectCandidate.mjs";

const ROWS = JSON.parse(readFileSync(new URL("../../js/data/roster.json", import.meta.url), "utf8")).players;
buildCareerSpanIndex(ROWS);
const LEAGUES = Number(process.argv[2]) || 20, SEASONS = Number(process.argv[3]) || 20;
const WARMUP = 15, RETIRE_AGE = 40, ROTATION = 270;
const AT = [1, 5, 10, 20].filter((s) => s <= SEASONS);

const mean = (xs) => xs.reduce((s, x) => s + x, 0) / Math.max(1, xs.length);
const sd = (xs) => { const m = mean(xs); return Math.sqrt(mean(xs.map((x) => (x - m) ** 2))); };
const pct = (xs, p) => { const s = [...xs].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))]; };
const share = (xs, f) => 100 * xs.filter(f).length / Math.max(1, xs.length);

function draftClass(league, season, size, origin) {
  const year = 2025 + season; // season 1 drafts in 2026; warm-up seasons are <= 0 -> still post-data years
  return rookieClassForYear(Math.max(2026, year), {
    seed: `bc-${league}-${season}`, minimumSize: size, players: [], generator: PROSPECT_GENERATOR,
  }).map((w) => ({ card: completeProspectCard(structuredClone(w.player)), origin, entered: season }));
}

// One league: returns snapshots at AT seasons plus exit ages during the reported window.
function runLeague(league, { cap, inflow }) {
  const rng = seededStream(`bc-ageing-${league}-${cap}-${inflow}`);
  let roster = [];
  const exits = []; // {age, seasons} for men leaving during seasons 1..SEASONS
  const snapshots = {};
  for (let season = 1 - WARMUP; season <= SEASONS; season++) {
    roster = [...roster, ...draftClass(league, season, inflow, season < 1 ? "initial" : "inflow")];
    roster.sort((a, b) => ovr(b.card) - ovr(a.card));
    const cut = roster.splice(cap);
    if (season >= 1) for (const p of cut) exits.push({ age: p.card.age ?? 20, seasons: season - p.entered, cut: true });
    if (AT.includes(season)) snapshots[season] = roster.map((p) => ({ ...p, card: structuredClone(p.card) }));
    if (season === SEASONS) break;
    const aged = [];
    for (const p of roster) {
      const card = advancePlayerOneYear(p.card, { rng });
      if ((card.age ?? 0) >= RETIRE_AGE) {
        if (season >= 1) exits.push({ age: card.age, seasons: season + 1 - p.entered, cut: false });
      } else aged.push({ ...p, card });
    }
    roster = aged;
  }
  return { snapshots, exits };
}

function describe(label, players) {
  const ovrs = players.map((p) => ovr(p.card));
  const ages = players.map((p) => p.card.age ?? 20);
  return {
    label, n: players.length,
    mean: mean(ovrs), sd: sd(ovrs),
    ge75: share(ovrs, (x) => x >= 75), ge85: share(ovrs, (x) => x >= 85), lt45: share(ovrs, (x) => x < 45),
    p90: pct(ovrs, 90), max: Math.max(...ovrs),
    ageMean: mean(ages), ageP10: pct(ages, 10), ageP90: pct(ages, 90),
    young: share(ages, (a) => a <= 23), prime: share(ages, (a) => a >= 25 && a <= 29), old: share(ages, (a) => a >= 33),
    inflowShare: share(players, (p) => p.origin === "inflow"),
  };
}

const fmt = (d) =>
  `${d.label.padEnd(22)} n=${String(d.n).padStart(5)} mean ${d.mean.toFixed(1)} sd ${d.sd.toFixed(1)} ` +
  `>=75 ${d.ge75.toFixed(1)}% >=85 ${d.ge85.toFixed(2)}% <45 ${d.lt45.toFixed(1)}% p90 ${d.p90} max ${d.max} | ` +
  `age ${d.ageMean.toFixed(1)} (p10 ${d.ageP10} p90 ${d.ageP90}) <=23 ${d.young.toFixed(0)}% 25-29 ${d.prime.toFixed(0)}% >=33 ${d.old.toFixed(0)}% | inflow ${d.inflowShare.toFixed(0)}%`;

function runVariant(label, opts, { detail = false } = {}) {
  const leagues = Array.from({ length: LEAGUES }, (_, i) => runLeague(i, opts));
  console.log(`\n== ${label} (cap ${opts.cap}, inflow ${opts.inflow}/yr, retire ${RETIRE_AGE}, ${LEAGUES} leagues pooled) ==`);
  for (const s of AT) {
    const all = leagues.flatMap((l) => l.snapshots[s]);
    // rotation = top-270 per league, then pooled
    const rotation = leagues.flatMap((l) => [...l.snapshots[s]].sort((a, b) => ovr(b.card) - ovr(a.card)).slice(0, ROTATION));
    console.log(`season ${s}:`);
    console.log("  " + fmt(describe("full league", all)));
    console.log("  " + fmt(describe("rotation (top 270)", rotation)));
    if (detail) {
      const byPos = {};
      for (const p of rotation) (byPos[p.card.pos] ||= []).push(ovr(p.card));
      console.log("  rotation mean OVR by position: " +
        Object.entries(byPos).sort().map(([pos, xs]) => `${pos} ${mean(xs).toFixed(1)} (n ${xs.length / LEAGUES}/league, >=75 ${share(xs, (x) => x >= 75).toFixed(0)}%)`).join("  "));
      const leagueMeans = leagues.map((l) => mean(l.snapshots[s].map((p) => ovr(p.card))));
      const leagueStars = leagues.map((l) => share(l.snapshots[s].map((p) => ovr(p.card)), (x) => x >= 75));
      console.log(`  per-league spread: full-league mean OVR ${mean(leagueMeans).toFixed(1)} +- ${sd(leagueMeans).toFixed(2)} sd across leagues; >=75 share ${mean(leagueStars).toFixed(1)}% +- ${sd(leagueStars).toFixed(1)}pp`);
    }
  }
  if (detail) {
    const exits = leagues.flatMap((l) => l.exits);
    const cuts = exits.filter((e) => e.cut), retired = exits.filter((e) => !e.cut);
    console.log(`exits during seasons 1-${SEASONS}: ${exits.length} (${cuts.length} cut, ${retired.length} retired at ${RETIRE_AGE}); ` +
      `median exit age ${pct(exits.map((e) => e.age), 50)}, median seasons in league ${pct(exits.map((e) => e.seasons), 50)} ` +
      `(cut median age ${pct(cuts.map((e) => e.age), 50)}); inflow over the window ${LEAGUES * SEASONS * opts.inflow}`);
  }
}

console.log(`B236 B+C long-run league acceptance: generator v${PROSPECT_GENERATOR}, ceilings + type-aware ageing (production path), formula OVR.`);
console.log(`${LEAGUES} leagues x (${WARMUP} warm-up + ${SEASONS}) seasons; selection = keep top-cap by OVR after each draft; retire at ${RETIRE_AGE}.`);

runVariant("MAIN (production inflow)", { cap: 450, inflow: 60 }, { detail: true });
runVariant("SENSITIVITY cap 360", { cap: 360, inflow: 60 });
runVariant("SENSITIVITY cap 540", { cap: 540, inflow: 60 });
runVariant("SENSITIVITY inflow 30", { cap: 450, inflow: 30 });

// the yardstick, recomputed the same way as prospect-league-s3.mjs
const { T } = realPopulations(ROWS);
for (const [label, rows] of [["2015-2024", T.filter((x) => x.year >= 2015 && x.year <= 2024)], ["1986-2024", T.filter((x) => x.year >= 1986 && x.year <= 2024)]]) {
  const xs = rows.map((x) => ovr(x.card));
  console.log(`\nREAL rotation seasons ${label} (n ${xs.length}, >=30gp >=15mpg): mean ${mean(xs).toFixed(1)} sd ${sd(xs).toFixed(1)} ` +
    `>=75 ${share(xs, (x) => x >= 75).toFixed(1)}% >=85 ${share(xs, (x) => x >= 85).toFixed(2)}% <45 ${share(xs, (x) => x < 45).toFixed(1)}% p90 ${pct(xs, 90)} max ${Math.max(...xs)}`);
}
console.log("(real column is rotation-only, the better half of a league; compare it with the generated rotation row, not the full league)");
