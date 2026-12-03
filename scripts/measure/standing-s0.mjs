// Standing S0: what a real multi-season career actually produces, so the
// standing scale (milestones-design.md §1 Tier 3, owner Q3: an independent
// player evaluation system, not the coach's legacyScore) gets thresholds
// that real heroes reach — instead of numbers invented before measuring.
//
// It plays consecutive real seasons (playGame, real GameSim — the
// milestones S0 harness, plus the app's own season-end sequence:
// settleContract then rolloverSeason, rebornView.js:947-956) and reads, at
// each season end, the same pure derives the standing slice will read:
// careerTotals + milestonesFor (milestones.js), the season's OVR
// (buildPlayerCard + overall), trust/role, and the contract outcome.
// Nothing is re-implemented; the script only counts what real play gives.
//
// Heroes: the milestones S0 seeds (ms-s1..s3) at trust 25 (fringe) and
// trust 80 (starter), 5 consecutive seasons each. Same "shooting" weekly
// focus as the milestones S0 harness, for comparability.
//
// NOT measured here (stated plainly, same as milestones S0 §6): titles —
// the regular-season harness plays no playoff games, and title frequency
// needs the playoff harness (design Q6). A standing rung that requires a
// title is therefore proposed, not priced. Also: a cut hero stays on the
// same team in this harness (rolloverSeason keeps teamId; the app's
// tryout/free-agency move is a UI path, not modelled here) — the contract
// outcome is still recorded, so the "cut" seasons are visible, not hidden.
//
// Usage: node scripts/measure/standing-s0.mjs [seeds...]
// Deterministic: same args print the same totals (checksum at the end).
import { readFileSync } from "node:fs";
import { buildSeason, playGame, REBORN_GAMES_PER_WEEK } from "../../js/reborn/season.js";
import { createRebornState, buildPlayerCard } from "../../js/reborn/identity.js";
import { chooseFocus } from "../../js/reborn/training.js";
import { settleContract, rolloverSeason } from "../../js/reborn/contract.js";
import { careerTotals, milestonesFor } from "../../js/reborn/milestones.js";
import { overall } from "../../js/data/players.js";

const ROWS = JSON.parse(readFileSync(new URL("../../js/data/roster.json", import.meta.url), "utf8")).players;
const seeds = process.argv.slice(2).length ? process.argv.slice(2) : ["ms-s1", "ms-s2", "ms-s3"];
const TRUSTS = [25, 80];
const SEASONS = 5;

// The career-total rungs the standing scale will have to price (design Q2).
const CAREER_RUNGS = { games100: ["games", 100], games250: ["games", 250], games500: ["games", 500], pts500: ["pts", 500], pts1000: ["pts", 1000], pts2500: ["pts", 2500], pts5000: ["pts", 5000] };
const avg = (xs) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : 0);
const f1 = (v) => (Math.round(v * 10) / 10).toFixed(1);

/** One season-end snapshot: everything the standing slice will read. */
function snapshot(reborn, year) {
  const log = reborn.player.seasonLog || [];
  const seasonLog = log.filter((e) => e.year === year);
  const played = seasonLog.filter((e) => (e.min || 0) > 0);
  const card = buildPlayerCard(reborn.identity, ROWS, { growth: reborn.player.growth || {}, season: year });
  const totals = careerTotals(reborn);
  const milestones = milestonesFor(reborn);
  const kinds = {};
  for (const m of milestones) kinds[m.kind] = (kinds[m.kind] || 0) + 1;
  return {
    year,
    ovr: overall(card),
    trust: Math.round(reborn.player.coachTrust ?? 0),
    role: reborn.player.rotationRole,
    team: reborn.player.teamId,
    contract: reborn.player.contractStatus || "—",
    seasonPts: seasonLog.reduce((s, e) => s + (e.pts || 0), 0),
    seasonPlayed: played.length,
    seasonPpg: played.length ? seasonLog.reduce((s, e) => s + (e.pts || 0), 0) / played.length : 0,
    careerGames: totals.games,
    careerPts: totals.pts,
    careerReb: totals.reb,
    careerAst: totals.ast,
    milestones: milestones.length,
    kinds,
    rungs: Object.fromEntries(Object.entries(CAREER_RUNGS).map(([k, [field, th]]) => [k, totals[field] >= th])),
  };
}

let checksum = 0;
const all = []; // { seed, trust, seasonIdx, snap }
for (const trust of TRUSTS) {
  for (const seed of seeds) {
    let reborn = createRebornState(seed, ROWS);
    reborn.player.coachTrust = trust;
    for (let s = 0; s < SEASONS; s++) {
      const season = buildSeason(reborn, ROWS);
      for (let g = 0; g < season.games.length; g++) {
        const week = Math.floor(season.index / REBORN_GAMES_PER_WEEK) + 1;
        if (reborn.player.training?.week !== week) reborn = chooseFocus(reborn, "shooting", week);
        const out = await playGame(reborn, season, ROWS, {});
        if (!out) break;
        reborn = out.reborn;
      }
      const year = season.year;
      const snap = snapshot(reborn, year);
      const settled = settleContract(reborn, { year });
      snap.contract = settled.outcome.type;
      checksum = (checksum + snap.careerPts * 31 + snap.careerGames * 7 + snap.ovr * 13 + snap.milestones * 3) % 1000000007;
      all.push({ seed, trust, seasonIdx: s + 1, snap });
      console.log(`${seed} trust=${trust} season ${s + 1} (${year}, ${snap.team}): OVR ${snap.ovr} trust ${snap.trust} (${snap.role}) contract ${snap.contract} | season ${snap.seasonPts} pts in ${snap.seasonPlayed} played (${f1(snap.seasonPpg)}/game) | career ${snap.careerGames} games ${snap.careerPts} pts ${snap.careerReb} reb ${snap.careerAst} ast | milestones ${snap.milestones} (${Object.entries(snap.kinds).map(([k, n]) => `${k}:${n}`).join(" ")})`);
      if (s + 1 < SEASONS) {
        const rolled = rolloverSeason(settled.reborn, { year, players: ROWS });
        reborn = rolled.reborn;
      }
    }
  }
}

for (const trust of TRUSTS) {
  console.log(`---- trust=${trust} (${seeds.length} heroes, ${SEASONS} seasons each) ----`);
  for (let s = 1; s <= SEASONS; s++) {
    const rows = all.filter((r) => r.trust === trust && r.seasonIdx === s).map((r) => r.snap);
    const rungLine = Object.keys(CAREER_RUNGS).map((k) => `${k} ${rows.filter((r) => r.rungs[k]).length}/${rows.length}`).join(", ");
    console.log(`  after season ${s}: OVR mean ${f1(avg(rows.map((r) => r.ovr)))} (range ${Math.min(...rows.map((r) => r.ovr))}–${Math.max(...rows.map((r) => r.ovr))}) | trust mean ${f1(avg(rows.map((r) => r.trust)))} roles ${[...new Set(rows.map((r) => r.role))].join("/")} | career games mean ${f1(avg(rows.map((r) => r.careerGames)))} pts mean ${f1(avg(rows.map((r) => r.careerPts)))} (range ${Math.min(...rows.map((r) => r.careerPts))}–${Math.max(...rows.map((r) => r.careerPts))}) | milestones mean ${f1(avg(rows.map((r) => r.milestones)))} | rungs reached: ${rungLine}`);
  }
  const contracts = {};
  for (const r of all.filter((r) => r.trust === trust)) contracts[r.snap.contract] = (contracts[r.snap.contract] || 0) + 1;
  console.log(`  contract outcomes over ${seeds.length * SEASONS} season-ends: ${Object.entries(contracts).map(([k, n]) => `${k} ${n}`).join(", ")}`);
  const s5 = all.filter((r) => r.trust === trust && r.seasonIdx === SEASONS).map((r) => r.snap);
  console.log(`  season-5 heroes: ${s5.map((r) => `${r.careerGames}g/${r.careerPts}pts/OVR${r.ovr}`).join(" | ")}`);
}
console.log(`checksum ${checksum} (same args => same checksum)`);
