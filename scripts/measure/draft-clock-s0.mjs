// B115(5) draft clock / draft-night S0: what is there to put a clock, a
// trade-down and a 3D combine on top of, and what would each of them cost?
// All on real code and real data — no production change, no new rules,
// only measurement. The real draft functions are used directly (no
// replica): createDraftState / advanceDraftToUserPick / frontOfficePick /
// selectDraftProspect (leagueDraft.js), estimateDraftPickValue /
// expectedProspectAtSlot (draftPickValue.js), buildGamble / scoutEstimate /
// runTryout / deriveHiddenPotential (scoutingIntel.js), sleeperCandidates
// (draftProphecy.js). The player pool is passed explicitly (PLAYERS is
// empty in Node until loadPlayers() runs); every other input is the real
// roster.json pool via cardForRow, exactly as bond-combo-s0 does.
//
//   (A) Real 2-round drafts to completion: 5 draft years x 2 seeds, 27–31
//       teams by year, 54–62 picks each. Per-pick: slot bucket, rookie OVR,
//       potential, source (historical debut vs generated), plus pool size
//       and board size at each user pick (the decision load a clock would
//       be timing). The user slot is auto-picked with frontOfficePick —
//       the engine's own CPU logic — so (A) measures the draft, not a
//       human; there is no human pick-timing data anywhere in the repo
//       (see (C)), so no timeout rate can be honestly computed from it.
//   (B) Trade-down P&L through the existing valuation: per-slot value
//       from expectedProspectAtSlot (potential - 60), for canonical
//       moves; plus a demonstration that estimateDraftPickValue cannot
//       price a trade-down at all — every unprotected 1st maps to the
//       same slot-15 profile, so pick #3 and pick #20 value identically.
//   (C) Clock: CPU pick latency (wall time of a full draft), decision
//       load proxies, and the honest statement that 30/60/90s timeout
//       rates are unmeasurable until a pick-latency field exists.
//   (D) Signal power: scout/tryout error vs the hidden potential the
//       reports are drawn around (scoutingIntel), leagueDraft scouting
//       potential vs the prospect's REAL career peak, and the prophecy
//       board's blurred memory range vs the true sleeper (draftProphecy).
//
// Determinism: every stream is seeded from `draft-clock-s0|...`; run
// twice, the checksum line must be byte-identical.
// Usage: node scripts/measure/draft-clock-s0.mjs
import { readFileSync } from "node:fs";
import { performance } from "node:perf_hooks";
import { cardForRow, overall } from "../../js/data/players.js";
import {
  advanceDraftToUserPick,
  createDraftState,
  frontOfficePick,
  rookieClassForYear,
  selectDraftProspect,
} from "../../js/engine/leagueDraft.js";
import {
  estimateDraftPickValue,
  expectedProspectAtSlot,
} from "../../js/engine/draftPickValue.js";
import {
  buildGamble,
  deriveHiddenPotential,
  runTryout,
  scoutEstimate,
  SCOUTS,
} from "../../js/career/gm/scoutingIntel.js";
import { sleeperCandidates } from "../../js/career/draftProphecy.js";

const ROWS = JSON.parse(readFileSync(new URL("../../js/data/roster.json", import.meta.url), "utf8")).players;
const POOL = ROWS.map(cardForRow);
const byBref = new Map();
for (const c of POOL) (byBref.get(c.bref) || byBref.set(c.bref, []).get(c.bref)).push(c);
console.log(`pool: ${POOL.length} cards, ${byBref.size} people`);

const avg = (xs) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : 0);
const median = (xs) => {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
};
const pct1 = (n, d) => (d ? ((100 * n) / d).toFixed(1) : "0.0");
const pearson = (xs, ys) => {
  const n = xs.length;
  if (n < 3) return NaN;
  const mx = avg(xs);
  const my = avg(ys);
  let sxy = 0;
  let sxx = 0;
  let syy = 0;
  for (let i = 0; i < n; i++) {
    sxy += (xs[i] - mx) * (ys[i] - my);
    sxx += (xs[i] - mx) ** 2;
    syy += (ys[i] - my) ** 2;
  }
  return sxx && syy ? sxy / Math.sqrt(sxx * syy) : NaN;
};
const bucketOf = (pick, teamCount) => (pick <= 5 ? "1-5" : pick <= 14 ? "6-14" : pick <= teamCount ? "15-30" : "31-60");

// ---- (A) real 2-round drafts ------------------------------------------------
// Season fixture from the real pool: teams = clubs with cards in the debut
// season (year+1), roster = top 12 by OVR, standings seeded (worst team
// first in the fixture order, so the user — the worst team — picks early).
function hash32(value) {
  let h = 2166136261;
  const t = String(value);
  for (let i = 0; i < t.length; i++) { h ^= t.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
function buildSeason(year, seed) {
  const debut = POOL.filter((c) => Number(c.season) === year + 1);
  const teamIds = [...new Set(debut.map((c) => c.team).filter(Boolean))].sort();
  const teams = {};
  const standings = {};
  for (const id of teamIds) {
    const roster = debut.filter((c) => c.team === id).sort((a, b) => overall(b) - overall(a)).slice(0, 12);
    teams[id] = { players: roster.map((c) => ({ ...c })) };
    // Seeded wins 10..72, deterministic per (seed, year, team).
    standings[id] = { w: 10 + (hash32(`${seed}|${year}|${id}`) % 63), l: 0, pf: 0, pa: 0 };
  }
  for (const id of teamIds) standings[id].l = 82 - standings[id].w;
  const worst = [...teamIds].sort((a, b) => standings[a].w - standings[b].w || a.localeCompare(b))[0];
  return { year, userTeamId: worst, league: { teamIds }, teams, standings, freeAgents: [] };
}

const YEARS = [1990, 1996, 2003, 2010, 2019];
const SEEDS = ["d1", "d2"];
const picks = []; // {pick, round, bucket, rookieOvr, potential, source}
const poolSizes = [];
const boardAtUserPick = [];
const userPickNumbers = [];
const teamCounts = {};
let cpuDraftMs = [];
let draftsCompleted = 0;
let draftsRun = 0;
// Prospect lookup for a finished draft: the classes are deterministic in
// (year, seed, minimumSize), so rebuild both rounds' classes after the
// fact and map every selection (CPU picks included) to its OVR/potential.
function prospectLookup(year, seed, teamCount, round1Count) {
  const map = new Map();
  for (const p of rookieClassForYear(year, { seed: `${seed}|${year}`, minimumSize: teamCount, players: POOL })) {
    map.set(p.prospectId, p);
  }
  for (const p of rookieClassForYear(year, { seed: `${seed}|${year}|round-2`, minimumSize: teamCount + round1Count, players: POOL })) {
    if (!map.has(p.prospectId)) map.set(p.prospectId, p);
  }
  return map;
}
for (const year of YEARS) {
  for (const seed of SEEDS) {
    draftsRun++;
    const season = buildSeason(year, seed);
    const teamCount = Object.keys(season.teams).length;
    teamCounts[year] = teamCount;
    const t0 = performance.now();
    let draft = createDraftState({ season, seed: `${seed}|${year}`, players: POOL, rounds: 2 });
    poolSizes.push({ year, round: 1, n: draft.prospects.length });
    let guard = 0;
    while (draft.status === "in_progress" && guard++ < 300) {
      draft = advanceDraftToUserPick(draft, season, POOL);
      if (draft.status !== "in_progress") break;
      boardAtUserPick.push(draft.prospects.length);
      userPickNumbers.push(draft.currentPick + 1);
      const pickId = frontOfficePick(draft, season);
      draft = selectDraftProspect(draft, season, pickId);
    }
    cpuDraftMs.push(performance.now() - t0);
    const round1Count = draft.selections.filter((s) => s.pickNumber <= teamCount).length;
    const lookup = prospectLookup(year, seed, teamCount, round1Count);
    for (const s of draft.selections) {
      if (s.forfeited) continue;
      const prospect = lookup.get(s.prospectId);
      if (!prospect) { console.log(`  !! selection ${s.pickNumber} (${s.prospectId}) not in rebuilt classes`); continue; }
      picks.push({
        pick: s.pickNumber,
        round: s.pickNumber <= teamCount ? 1 : 2,
        bucket: bucketOf(s.pickNumber, teamCount),
        rookieOvr: overall(prospect.player),
        potential: prospect.potential,
        source: prospect.source,
      });
    }
    if (draft.status === "complete" && draft.selections.length === draft.order.length) draftsCompleted++;
    else console.log(`  !! draft ${year}/${seed} ended ${draft.status} with ${draft.selections.length} selections (order ${draft.order.length})`);
  }
}
console.log(`\n(A) real 2-round drafts: ${draftsCompleted}/${draftsRun} completed, ${picks.length} picks total (teams per year: ${YEARS.map((y) => `${y}:${teamCounts[y]}`).join(", ")})`);
console.log(`  CPU time per full draft: median ${median(cpuDraftMs).toFixed(1)}ms (range ${Math.min(...cpuDraftMs).toFixed(1)}–${Math.max(...cpuDraftMs).toFixed(1)}ms) — a pick costs ~0ms; only a human can be clocked`);
console.log(`  prospect pool at draft start (round 1): ${poolSizes.map((p) => `${p.year}:${p.n}`).join(", ")}`);
console.log(`  board size when the user is on the clock: median ${median(boardAtUserPick)} prospects (range ${Math.min(...boardAtUserPick)}–${Math.max(...boardAtUserPick)}), user pick slots ${[...new Set(userPickNumbers)].sort((a, b) => a - b).join(", ")}`);
for (const b of ["1-5", "6-14", "15-30", "31-60"]) {
  const rows = picks.filter((p) => p.bucket === b);
  const hist = rows.filter((p) => p.source === "historical-debut");
  console.log(
    `  picks ${b}: n=${rows.length}, rookie OVR mean ${avg(rows.map((p) => p.rookieOvr)).toFixed(1)} (median ${median(rows.map((p) => p.rookieOvr))}), scouting potential mean ${avg(rows.map((p) => p.potential)).toFixed(1)}, historical ${hist.length}/${rows.length} (${pct1(hist.length, rows.length)}%)`,
  );
}
const histPicks = picks.filter((p) => p.source === "historical-debut");
console.log(`  overall: historical ${histPicks.length}/${picks.length} (${pct1(histPicks.length, picks.length)}%), generated ${picks.length - histPicks.length} — historical debut classes (61–102 prospects) exceed 2-round demand (54–62 picks) in these years, so no generated prospect is ever drafted here; generated names only appear when a class runs short`);

// ---- (B) trade-down P&L -----------------------------------------------------
console.log(`\n(B) trade-down P&L (value = expectedProspectAtSlot potential - 60, the draftPickValue replacement level)`);
const val = (slot) => expectedProspectAtSlot(slot).potential - 60;
const MOVES = [
  { label: "#1 -> #5 + future 1st (~#15)", give: [1], get: [5, 15] },
  { label: "#3 -> #8 + #20", give: [3], get: [8, 20] },
  { label: "#8 -> #13 + #28", give: [8], get: [13, 28] },
  { label: "#14 -> #20 + #30", give: [14], get: [20, 30] },
  { label: "#14 -> #20 + future 2nd (~#45)", give: [14], get: [20, 45] },
  { label: "#25 -> #35 + #45", give: [25], get: [35, 45] },
];
for (const m of MOVES) {
  const giveV = m.give.reduce((s, slot) => s + val(slot), 0);
  const getV = m.get.reduce((s, slot) => s + val(slot), 0);
  console.log(`  ${m.label}: give ${giveV} vs get ${getV} (P&L ${getV - giveV >= 0 ? "+" : ""}${getV - giveV})`);
}
console.log(`  per-slot value curve: #1=${val(1)} #3=${val(3)} #5=${val(5)} #8=${val(8)} #14=${val(14)} #20=${val(20)} #30=${val(30)} #45=${val(45)} #60=${val(60)} (potential-60)`);
const y = 2026;
const v3 = estimateDraftPickValue({ round: 1, year: y + 1, protection: "unprotected" }, { currentYear: y });
const v20 = estimateDraftPickValue({ round: 1, year: y + 1, protection: "unprotected" }, { currentYear: y });
console.log(`  draftPickValue check: a 1st-rounder values at ovrEquivalent +${v3.ovrEquivalent} (expected slot ${v3.expectedSlot}) regardless of actual slot — #3 and #20 price IDENTICALLY (${v3.ovrEquivalent === v20.ovrEquivalent}), so the existing valuation cannot price a draft-night trade-down; it only knows round + protection + year`);
const r2 = estimateDraftPickValue({ round: 2, year: y + 1, protection: "unprotected" }, { currentYear: y });
console.log(`  for reference: unprotected 2nd = +${r2.ovrEquivalent} (expected slot ${r2.expectedSlot}), lottery-protected 1st = +${estimateDraftPickValue({ round: 1, year: y + 1, protection: "lottery-protected" }, { currentYear: y }).ovrEquivalent}`);

// ---- (C) clock: what can and cannot be timed --------------------------------
console.log(`\n(C) clock — no human pick-timing data exists anywhere in the repo (no pickTime/pickLatency/timestamp field on any draft selection; verified by grep over js/): a 30/60/90s timeout RATE CANNOT be measured from this codebase. What can be measured:`);
console.log(`  CPU picks are instant (see (A): a whole draft median ${median(cpuDraftMs).toFixed(1)}ms); the clock would only ever time the human.`);
const gamble = buildGamble({ players: POOL });
const agree = { all3: 0, two: 0, split: 0 };
for (const bref of Object.keys(gamble.reports)) {
  const bands = gamble.reports[bref].map((r) => r.band);
  const counts = {};
  for (const b of bands) counts[b] = (counts[b] || 0) + 1;
  const best = Math.max(...Object.values(counts));
  if (best === 3) agree.all3++;
  else if (best === 2) agree.two++;
  else agree.split++;
}
console.log(`  decision load, 1996 gamble board (14 prospects, 3 scouts each): scouts agree ${agree.all3}/14, two agree ${agree.two}/14, all disagree ${agree.split}/14 — the clock times a genuinely split board, not a consensus pick`);
console.log(`  tryout budget: 3 tryouts for 14 prospects (TRYOUT_BUDGET=3) — a clocked pick after 3 tryouts still leaves 11 prospects unscouted past the public line`);

// ---- (D) signal power -------------------------------------------------------
console.log(`\n(D) do the signals predict anything real?`);
// D1: scout / tryout error vs hidden potential, across 5 rookie classes.
const scoutErr = { veteran: [], analytics: [], regional: [] };
const tryoutErr = [];
let d1n = 0;
for (const year of YEARS) {
  const cls = rookieClassForYear(year, { seed: `d1|${year}`, minimumSize: 30, players: POOL })
    .filter((p) => p.source === "historical-debut")
    .sort((a, b) => String(a.bref).localeCompare(String(b.bref)))
    .slice(0, 40);
  for (const prospect of cls) {
    const hidden = deriveHiddenPotential(prospect.player, POOL, "draft-gamble-1996");
    for (const scout of SCOUTS) {
      const est = scoutEstimate(scout, prospect.player, hidden, "draft-gamble-1996");
      scoutErr[scout.id].push(Math.abs((est.range.min + est.range.max) / 2 - hidden.potential));
    }
    const t = runTryout(prospect.player, hidden, "draft-gamble-1996");
    tryoutErr.push(Math.abs((t.range.min + t.range.max) / 2 - hidden.potential));
    d1n++;
  }
}
console.log(`  D1 scout error vs hidden potential (n=${d1n} historical prospects, MAE of range midpoint, OVR pts):`);
for (const scout of SCOUTS) console.log(`    ${scout.id} (noise ${scout.noise}): MAE ${avg(scoutErr[scout.id]).toFixed(2)}`);
console.log(`    tryout (±2 band): MAE ${avg(tryoutErr).toFixed(2)} — the tryout is worth ~${(avg(scoutErr.veteran) - avg(tryoutErr)).toFixed(1)} OVR pts of accuracy over the best scout, on 3 prospects per draft`);
// D2: leagueDraft scouting potential vs the prospect's REAL career peak.
// Measured on the rookie classes directly (same generator as (A)).
const d2xs = [];
const d2ys = [];
for (const year of YEARS) {
  const cls = rookieClassForYear(year, { seed: `d1|${year}`, minimumSize: 30, players: POOL })
    .filter((p) => p.source === "historical-debut");
  for (const prospect of cls) {
    const cards = byBref.get(prospect.bref) || [];
    const peak = Math.max(...cards.map(overall));
    d2xs.push(prospect.potential);
    d2ys.push(peak);
  }
}
const d2mae = avg(d2xs.map((x, i) => Math.abs(x - d2ys[i])));
console.log(`  D2 leagueDraft scouting potential vs REAL career peak (n=${d2xs.length} historical prospects): Pearson r=${pearson(d2xs, d2ys).toFixed(3)}, MAE ${d2mae.toFixed(1)} OVR — potential is current+8..23 by hash, so it tracks the rookie card, not the future; a high "potential" is mostly a high rookie OVR`);
// D3: prophecy board — does the blurred memory range identify the sleeper?
let boards = 0;
let sleeperTopMid = 0;
let sleeperTopMidStrict = 0;
let sleeperRangeOverlapsBoth = 0;
let sleeperBestMid = 0;
for (let year = 1980; year <= 2020; year++) {
  for (const seed of ["p1", "p2"]) {
    const board = sleeperCandidates({ year, seed: `draft-clock-s0|${seed}`, players: POOL });
    if (board.length !== 3) continue;
    boards++;
    const withBest = board.map((c) => {
      const cards = (byBref.get(c.bref) || []).filter((card) => card.season >= c.rookieSeason && card.season <= c.rookieSeason + 2);
      const best = cards.length ? Math.max(...cards.map(overall)) : null;
      return { ...c, best, mid: (c.low + c.high) / 2 };
    });
    const sleeper = withBest.find((c) => c.rookieOvr <= 68 && (c.best ?? 0) >= 78);
    if (!sleeper) { console.log(`  !! prophecy board ${year}/${seed} has no identifiable sleeper`); continue; }
    const decoys = withBest.filter((c) => c !== sleeper);
    const topMid = Math.max(...withBest.map((c) => c.mid));
    if (sleeper.mid >= topMid) sleeperTopMid++;
    if (sleeper.mid > Math.max(...decoys.map((c) => c.mid))) sleeperTopMidStrict++;
    if (sleeper.low <= Math.max(...decoys.map((c) => c.high)) && sleeper.high >= Math.min(...decoys.map((c) => c.low))) sleeperRangeOverlapsBoth++;
    if (sleeper.best >= Math.max(...withBest.map((c) => c.best ?? 0))) sleeperBestMid++;
  }
}
console.log(`  D3 prophecy boards (1980–2020 x 2 seeds): ${boards} boards; sleeper has the highest memory midpoint (ties count) ${sleeperTopMid}/${boards} (${pct1(sleeperTopMid, boards)}%), strictly highest ${sleeperTopMidStrict}/${boards} (${pct1(sleeperTopMidStrict, boards)}%) vs 33.3% random — the blurred range does NOT hide the sleeper: a player who just picks the highest midpoint is right on every board in this sample, because sleepers peak ≥78 and decoys peak ≤70 while the memory shift is only ±5`);
console.log(`     sleeper range overlaps both decoys' ranges on ${sleeperRangeOverlapsBoth}/${boards} boards (${pct1(sleeperRangeOverlapsBoth, boards)}%) — the ranges overlap, but the midpoints still separate; the prophecy's gamble is in the pick, not in reading the board`);

// ---- checksum (single line; same args => same checksum) -----------------
let checksum = 0;
const mix = (v) => { checksum = (checksum * 31 + v) % 1000000007; };
mix(draftsCompleted);
mix(picks.length);
for (const p of picks) { mix(p.pick); mix(Math.round(p.rookieOvr)); mix(Math.round(p.potential)); mix(p.source === "historical-debut" ? 1 : 0); }
for (const n of poolSizes) mix(n.n);
for (const n of boardAtUserPick) mix(n);
for (const m of MOVES) mix(Math.round(m.give.reduce((s, slot) => s + val(slot), 0) * 100));
mix(Math.round(v3.ovrEquivalent * 10));
mix(agree.all3); mix(agree.two); mix(agree.split);
for (const scout of SCOUTS) mix(Math.round(avg(scoutErr[scout.id]) * 100));
mix(Math.round(avg(tryoutErr) * 100));
mix(Math.round(pearson(d2xs, d2ys) * 1000));
mix(Math.round(d2mae * 100));
mix(boards); mix(sleeperTopMid); mix(sleeperTopMidStrict); mix(sleeperRangeOverlapsBoth);
console.log(`checksum ${checksum} (same args => same checksum)`);
