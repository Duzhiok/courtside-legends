// Milestones S0: milestone trigger rate + career-total reachability (milestones-design.md §5).
// The design's open tuning knob for Q2 is the threshold set (firsts, single-game /
// single-season marks, career totals). This script measures, before any implementation,
// what real play actually produces — so a threshold that never fires, or fires in game 1
// for everyone, is caught here and retuned, not after shipping.
//
// It plays full real seasons (playGame, real GameSim — the reborn-fragments-season.mjs
// harness) and reads each real `seasonLog` in order. Nothing is re-implemented: firsts are
// the scan hitting them, career totals are sums, single-game marks are filters over the
// log — the same three operations the design's S1 slice will call.
//
// Heroes: N fresh random-destiny Reborn states (the true hero path — createRebornState),
// one full 82-game season each at trust 25 (fringe, few minutes) and trust 80 (starter).
// Playoff milestones are NOT measured here: the regular-season harness has no playoff
// games, and playoff marks need the playoff harness (design Q6).
//
// Usage: node scripts/measure/milestones-s0.mjs [seeds...]
// Deterministic: same args print the same totals (checksum at the end).
import { readFileSync } from "node:fs";
import { buildSeason, playGame, REBORN_GAMES_PER_WEEK } from "../../js/reborn/season.js";
import { createRebornState } from "../../js/reborn/identity.js";
import { chooseFocus } from "../../js/reborn/training.js";

const ROWS = JSON.parse(readFileSync(new URL("../../js/data/roster.json", import.meta.url), "utf8")).players;
const seeds = process.argv.slice(2).length ? process.argv.slice(2) : ["ms-s1", "ms-s2", "ms-s3"];
const TRUSTS = [25, 80];

// Proposed thresholds from the design (Q2 retunes them; the script only counts).
const SINGLE_GAME = { pts20: (e) => e.pts >= 20, pts30: (e) => e.pts >= 30, pts40: (e) => e.pts >= 40, pts50: (e) => e.pts >= 50, reb15: (e) => e.reb >= 15, ast15: (e) => e.ast >= 15, stl5: (e) => e.stl >= 5, blk5: (e) => e.blk >= 5 };
const CAREER_TOTALS = { games100: ["games", 100], games250: ["games", 250], games500: ["games", 500], pts1000: ["pts", 1000], pts2500: ["pts", 2500], pts5000: ["pts", 5000], pts10000: ["pts", 10000], reb1000: ["reb", 1000], ast1000: ["ast", 1000] };
const avg = (xs) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : 0);
const f1 = (v) => (Math.round(v * 10) / 10).toFixed(1);
const meanGame = (xs) => { const f = xs.filter(Number.isFinite); return f.length ? f1(avg(f)) : "—"; };

const isDD = (e) => [e.pts, e.reb, e.ast].filter((v) => (v || 0) >= 10).length >= 2;
const isTD = (e) => [e.pts, e.reb, e.ast].filter((v) => (v || 0) >= 10).length >= 3;

/** Everything the design's S1 derive would read, from one season's real log, in order. */
function analyze(log) {
  const played = log.filter((e) => (e.min || 0) > 0);
  const first = (pred) => { const i = log.findIndex(pred); return i < 0 ? null : i + 1; }; // 1-based game number
  const marks = Object.fromEntries(Object.entries(SINGLE_GAME).map(([k, p]) => [k, log.filter(p).length]));
  const tot = (k) => log.reduce((s, e) => s + (e[k] || 0), 0);
  return {
    gp: log.length,
    played: played.length,
    wins: log.filter((e) => e.won).length,
    pts: tot("pts"), reb: tot("reb"), ast: tot("ast"),
    ppg: played.length ? tot("pts") / played.length : 0,
    firstPlayed: first((e) => (e.min || 0) > 0),
    firstStart: first((e) => e.started),
    firstWin: first((e) => e.won),
    first20: first((e) => e.pts >= 20),
    firstDD: first(isDD),
    firstTD: first(isTD),
    marks,
    dd: log.filter(isDD).length,
    td: log.filter(isTD).length,
    maxPts: Math.max(0, ...log.map((e) => e.pts || 0)),
  };
}

let checksum = 0;
for (const trust of TRUSTS) {
  const perSeed = [];
  for (const seed of seeds) {
    let reborn = createRebornState(seed, ROWS);
    reborn.player.coachTrust = trust;
    const season = buildSeason(reborn, ROWS);
    for (let g = 0; g < season.games.length; g++) {
      const week = Math.floor(season.index / REBORN_GAMES_PER_WEEK) + 1;
      if (reborn.player.training?.week !== week) reborn = chooseFocus(reborn, "shooting", week);
      const out = await playGame(reborn, season, ROWS, {});
      if (!out) break;
      reborn = out.reborn;
    }
    const log = reborn.player.seasonLog || [];
    const a = analyze(log);
    checksum = (checksum + log.reduce((s, e) => s + (e.pts || 0) * 31 + (e.min || 0) * 7 + (e.reb || 0) * 3, 0)) % 1000000007;
    perSeed.push(a);
    console.log(`${seed} trust=${trust}: gp=${a.gp} played=${a.played} wins=${a.wins} pts=${a.pts} (${f1(a.ppg)}/played game) reb=${a.reb} ast=${a.ast} maxPts=${a.maxPts} | firsts played#${a.firstPlayed ?? "-"} start#${a.firstStart ?? "-"} win#${a.firstWin ?? "-"} 20pt#${a.first20 ?? "-"} DD#${a.firstDD ?? "-"} TD#${a.firstTD ?? "-"} | 30pt x${a.marks.pts30} 40pt x${a.marks.pts40} DD x${a.dd} TD x${a.td}`);
  }
  const ptsSeason = avg(perSeed.map((a) => a.pts));
  const gamesSeason = avg(perSeed.map((a) => a.played));
  console.log(`---- trust=${trust} (${perSeed.length} seasons): mean pts/season ${f1(ptsSeason)}, played games/season ${f1(gamesSeason)}, mean ppg ${f1(avg(perSeed.map((a) => a.ppg)))}`);
  console.log(`  firsts (mean game # over seasons that fired): played ${meanGame(perSeed.map((a) => a.firstPlayed ?? NaN))} start ${meanGame(perSeed.map((a) => a.firstStart ?? NaN))} win ${meanGame(perSeed.map((a) => a.firstWin ?? NaN))} 20pt ${meanGame(perSeed.map((a) => a.first20 ?? NaN))} DD ${meanGame(perSeed.map((a) => a.firstDD ?? NaN))} TD ${meanGame(perSeed.map((a) => a.firstTD ?? NaN))}; fired: 20pt ${perSeed.filter((a) => a.first20).length}/${perSeed.length}, DD ${perSeed.filter((a) => a.firstDD).length}/${perSeed.length}, TD ${perSeed.filter((a) => a.firstTD).length}/${perSeed.length}`);
  console.log(`  single-game marks per season (mean): 20pt ${f1(avg(perSeed.map((a) => a.marks.pts20)))} 30pt ${f1(avg(perSeed.map((a) => a.marks.pts30)))} 40pt ${f1(avg(perSeed.map((a) => a.marks.pts40)))} 50pt ${f1(avg(perSeed.map((a) => a.marks.pts50)))} reb15 ${f1(avg(perSeed.map((a) => a.marks.reb15)))} ast15 ${f1(avg(perSeed.map((a) => a.marks.ast15)))} stl5 ${f1(avg(perSeed.map((a) => a.marks.stl5)))} blk5 ${f1(avg(perSeed.map((a) => a.marks.blk5)))} DD ${f1(avg(perSeed.map((a) => a.dd)))} TD ${f1(avg(perSeed.map((a) => a.td)))}`);
  console.log(`  single-season marks: max pts in a season ${Math.max(...perSeed.map((a) => a.pts))} (1,000-pt season: ${perSeed.filter((a) => a.pts >= 1000).length}/${perSeed.length} fired); max reb ${Math.max(...perSeed.map((a) => a.reb))} (500: ${perSeed.filter((a) => a.reb >= 500).length}/${perSeed.length}); max ast ${Math.max(...perSeed.map((a) => a.ast))} (500: ${perSeed.filter((a) => a.ast >= 500).length}/${perSeed.length})`);
  console.log(`  career totals — seasons needed at this rate (rate = mean per season; "—" = never at this rate): ${Object.entries(CAREER_TOTALS).map(([k, [field, th]]) => {
    const rate = field === "games" ? gamesSeason : avg(perSeed.map((a) => a[field]));
    return `${k} ${rate > 0 ? f1(th / rate) : "—"}`;
  }).join(", ")}`);
}
console.log(`checksum ${checksum} (same args => same checksum)`);
