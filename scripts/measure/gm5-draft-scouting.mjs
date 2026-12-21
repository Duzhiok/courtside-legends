// B271 (GM5-S1): does scouting matter, and does the board still leak the truth?
//   node scripts/measure/gm5-draft-scouting.mjs [drafts]
// Deterministic. Real classes (1996-2010 debut classes with their real later cards as the historical truth, plus all-generated
// 2030+ classes), 30 picks. "Value" is the league's own draft score on the TRUTH: current*10 + potential*2 (cpuScore's weights),
// reported in OVR-equivalent points (/12). Rosters are empty, so cpuScore's positional need is the same for every prospect and
// ranking by score is exactly what the engine's CPU does.
import { readFileSync } from "node:fs";
import { PLAYERS, seasonToCard } from "../../js/data/players.js";
import { buildCareerSpanIndex } from "../../js/data/careerArc.js";
import { rookieClassForYear } from "../../js/engine/leagueDraft.js";
import { consensusView, MAX_SCOUT_LEVEL, nextLevelCost, pointsEarned, prospectTruth, scoutReport } from "../../js/engine/draftScouting.js";
import { GAMES_PER_WEEK } from "../../js/career/calendar.js";

const DRAFTS = Number(process.argv[2]) || 120;
const rows = JSON.parse(readFileSync(new URL("../../js/data/roster.json", import.meta.url), "utf8")).players;
buildCareerSpanIndex(rows);
PLAYERS.push(...rows.map(seasonToCard));

const value = (v) => v.current * 10 + v.potential * 2;
const mid = (band) => (band.min + band.max) / 2;
const knownValue = (report) => value({ current: mid(report.current), potential: mid(report.potential) });
const mean = (list) => list.reduce((s, x) => s + x, 0) / Math.max(1, list.length);
const BUDGET = Number(process.argv[3]) || pointsEarned(82, GAMES_PER_WEEK);

/**
 * The scouting a GM can afford over an 82-game season. He knows roughly where he picks, so he scouts the public board's
 * ranks around his slot (k-1 .. k+12), then digs deeper on whoever looks best with what he knows so far.
 */
function scoutClass(prospects, seed, byConsensus, k) {
  const levels = new Map(prospects.map((p) => [p.prospectId, 0]));
  const pool = byConsensus.slice(Math.max(0, k - 1), k + 12);
  const look = (p) => knownValue(scoutReport(p, { seed, level: levels.get(p.prospectId) }));
  let left = BUDGET;
  for (const [count, level] of [[10, 1], [4, 2], [2, 3]]) {
    const top = [...pool].sort((a, b) => look(b) - look(a)).slice(0, count);
    for (const p of top) {
      while (levels.get(p.prospectId) < level && left >= nextLevelCost(levels.get(p.prospectId))) {
        left -= nextLevelCost(levels.get(p.prospectId));
        levels.set(p.prospectId, levels.get(p.prospectId) + 1);
      }
    }
  }
  return { levels, look };
}

const leak = Array.from({ length: MAX_SCOUT_LEVEL + 1 }, () => []);
const atPick = { 5: { board: [], scouted: [], oracle: [], legacy: [], beat: 0, worse: 0 }, 15: null, 25: null };
for (const k of [15, 25]) atPick[k] = { board: [], scouted: [], oracle: [], legacy: [], beat: 0, worse: 0 };
let stealDrafts = 0;

for (let d = 0; d < DRAFTS; d++) {
  const year = d % 2 ? 2030 + (d % 20) : 1996 + (d % 15);
  const seed = `gm5:${d}:${year}:draft`;
  const prospects = rookieClassForYear(year, { seed, minimumSize: 30 }).slice(0, 30);
  const truth = new Map(prospects.map((p) => [p.prospectId, value(prospectTruth(p))]));
  for (const p of prospects) {
    for (let level = 0; level <= MAX_SCOUT_LEVEL; level++) {
      leak[level].push(Math.abs(mid(scoutReport(p, { seed, level }).potential) - prospectTruth(p).potential));
    }
  }
  const byConsensus = [...prospects].sort((a, b) => value(consensusView(b, { seed })) - value(consensusView(a, { seed })));
  const byTruth = [...prospects].sort((a, b) => truth.get(b.prospectId) - truth.get(a.prospectId));
  const trueTop5 = new Set(byTruth.slice(0, 5).map((p) => p.prospectId));
  if (byConsensus.slice(0, 9).filter((p) => trueTop5.has(p.prospectId)).length < 5) stealDrafts++;

  for (const k of [5, 15, 25]) {
    const { look } = scoutClass(prospects, seed, byConsensus, k);
    const left = byConsensus.slice(k - 1);   // the CPU took the public board's top k-1
    const take = (rank) => truth.get([...left].sort((a, b) => rank(b) - rank(a))[0].prospectId) / 12;
    const board = take((p) => value(consensusView(p, { seed })));
    const scouted = take(look);
    const row = atPick[k];
    row.board.push(board);
    row.scouted.push(scouted);
    row.oracle.push(take((p) => truth.get(p.prospectId)));
    row.legacy.push(byTruth.slice(k - 1).map((p) => truth.get(p.prospectId) / 12)[0]);   // old CPU drafted on the truth
    if (scouted > board + 1e-9) row.beat++;
    if (scouted < board - 1e-9) row.worse++;
  }
}

console.log(`GM5-S1 draft scouting — ${DRAFTS} drafts x 30 prospects, season budget ${BUDGET} points\n`);
console.log("Potential: |band midpoint - truth| (the old board was 0 by construction, except where clamped)");
leak.forEach((list, level) => console.log(`  level ${level}: mean ${mean(list).toFixed(2)}, max ${Math.max(...list).toFixed(1)}`));
console.log(`\nDrafts where a true top-5 prospect is still there at pick 10 (the CPU missed him): ${stealDrafts}/${DRAFTS} (${(100 * stealDrafts / DRAFTS).toFixed(0)}%)`);
console.log("\nTrue value of your pick (OVR-equivalent), CPU took the public board's best before you:");
console.log("  pick | public board | scouted (season budget) | oracle | old system (CPU on truth, best left) | scouted beats board / worse");
for (const k of [5, 15, 25]) {
  const r = atPick[k];
  console.log(`  #${String(k).padEnd(3)}| ${mean(r.board).toFixed(2).padStart(12)} | ${mean(r.scouted).toFixed(2).padStart(23)} | ${mean(r.oracle).toFixed(2).padStart(6)} | ${mean(r.legacy).toFixed(2).padStart(36)} | ${r.beat}/${r.worse}`);
}
