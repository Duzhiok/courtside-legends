// B237 gap: "Gold challenge after round 1+ (bracket running, bracketLog growing) and at the later tiers" was NOT measured
// (docs/implementation/save-capacity-b237.md, "Not measured"). This drives the REAL bracket engine (buildStagePods,
// runCpuMatchInto, progressPod*, finalizePod, collectAdvancers, the real GameSim) through every stage of a 32-team run, exactly like
// app.js syncCareerMatchesFromPods()/advanceCareerToNextStage(), and measures the REAL serializeCareer() output at each stage.
// Read-only: nothing in the game is changed.
//   node scripts/measure/b237-gold-bracket-growth.mjs [teams=32] [seed=1]
// Honest limits: the human team is simulated like a CPU team (a `yours` match would stall a stage in node), the shop/market/skill
// payload is not part of `career` here, and upgradeCpuAdvancers (CPU rosters improving between stages) is skipped.
import { readFileSync } from "node:fs";
import { seasonToCard } from "../../js/data/players.js";
import { serializeCareer } from "../../js/data/savegame.js";
import {
  buildStagePods, listPodMatches, allPodsDone, collectAdvancers, progressPodAfterOpeners, progressPodAfterMid,
  finalizePod, runCpuMatchInto, nextStageSize,
} from "../../js/engine/careerBracket.js";
import { teamStarters } from "../../js/engine/careerEconomy.js";

const N = Number(process.argv[2]) || 32;
const SEED = Number(process.argv[3]) || 1;
let s = SEED >>> 0;
const rng = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
const ROWS = JSON.parse(readFileSync(new URL("../../js/data/roster.json", import.meta.url), "utf8")).players;

// N distinct real franchise-seasons, spread over the eras
const byKey = new Map();
for (const r of ROWS) { const k = `${r.team}|${r.season}`; (byKey.get(k) || byKey.set(k, []).get(k)).push(r); }
const keys = [...byKey.keys()].filter((k) => byKey.get(k).length >= 9).sort();
const picked = [];
for (let i = 0; picked.length < N && i < keys.length * 4; i++) { const k = keys[Math.floor(rng() * keys.length)]; if (!picked.includes(k)) picked.push(k); }
const field = picked.map((k, i) => ({
  name: k.replace("|", " "), bracketId: `cpu${i}`, isCpu: true, losses: 0, // never "you": mkMatch marks those `yours` and the CPU loop skips them
  players: byKey.get(k).map(seasonToCard).sort((a, b) => (b.ovr || 0) - (a.ovr || 0)).slice(0, 10),
}));
const you = field[0];

const c = { kind: "career", runId: "m", challengeTier: "gold", stageSize: N, round: 1, maxRounds: 5, gold: 600, team: you,
  used: new Set(field.flatMap((t) => t.players.map((p) => p.id))), hiredCoachIds: [], field, alive: [...field], pods: [], roundMatches: [],
  bracketLog: [], losses: Object.fromEntries(field.map((t) => [t.bracketId, 0])), allTeamBoard: {}, allTeam: null };

const slim = (m) => ({
  a: m.a?.bracketId, b: m.b?.bracketId, winner: m.winner?.bracketId, score: m.score,
  startersA: (m.startersA || []).map((p) => ({ name: p.name, pos: p.pos || p.playPos, season: p.season })),
  startersB: (m.startersB || []).map((p) => ({ name: p.name, pos: p.pos || p.playPos, season: p.season })),
});
const fill = (ms) => { for (const m of ms) { if (!m.startersA) m.startersA = teamStarters(m.a); if (!m.startersB) m.startersB = teamStarters(m.b); } };

function syncPods() { // same loop as app.js syncCareerMatchesFromPods
  fill(listPodMatches(c.pods));
  for (let guard = 0; guard++ < 40;) {
    let progressed = false;
    for (const pod of c.pods) {
      if (pod.done) continue;
      if (pod.isFinal) { runCpuMatchInto(c, pod.openerA); if (pod.openerA?.done) { finalizePod(pod); progressed = true; } continue; }
      runCpuMatchInto(c, pod.openerA); runCpuMatchInto(c, pod.openerB);
      fill(progressPodAfterOpeners(pod));
      runCpuMatchInto(c, pod.winnersMatch); runCpuMatchInto(c, pod.revivalMatch);
      fill(progressPodAfterMid(pod));
      runCpuMatchInto(c, pod.deciderMatch);
      if (pod.deciderMatch?.done) { finalizePod(pod); progressed = true; }
    }
    if (!progressed) break;
  }
  c.roundMatches = listPodMatches(c.pods);
}

const kb = (n) => `${(n / 1024).toFixed(0)} KB`;
const size = (o) => JSON.stringify(o ?? null).length;
const rows = [];
function measure(label) {
  const raw = serializeCareer(c);
  const total = size(raw);
  rows.push({ label, total, teams: size(raw.__teamsById), pods: size(raw.pods), roundMatches: size(raw.roundMatches),
    bracketLog: size(raw.bracketLog), board: size(raw.allTeamBoard), matches: listPodMatches(c.pods).filter((m) => m.done).length });
}

while (c.alive.length > 1) {
  const { pods } = buildStagePods(c.alive, { rng });
  c.pods = pods; c.stageSize = c.alive.length; c.finals = c.alive.length === 2;
  syncPods();
  measure(`stage ${c.alive.length} teams (all CPU games played)`);
  if (!allPodsDone(c.pods)) { console.log("stage did not finish; stopping"); break; }
  c.bracketLog.push({ label: `stage ${c.stageSize}`, matches: listPodMatches(c.pods).filter((m) => m.done).map(slim) });
  const survivors = collectAdvancers(c.pods);
  c.alive = survivors; c.round++;
  void nextStageSize;
}

console.log(`\nB237 gold bracket growth: ${N} real franchise-seasons, seed ${SEED}, chars of JSON.stringify(serializeCareer(career))\n`);
console.log("stage                                     total     teams table  pods       roundMatches bracketLog  allTeamBoard  done");
for (const r of rows) {
  console.log(`${r.label.padEnd(42)}${kb(r.total).padEnd(10)}${kb(r.teams).padEnd(13)}${kb(r.pods).padEnd(11)}${kb(r.roundMatches).padEnd(13)}${kb(r.bracketLog).padEnd(12)}${kb(r.board).padEnd(14)}${r.matches}`);
}
const peak = rows.reduce((a, b) => (b.total > a.total ? b : a));
console.log(`\npeak: ${peak.label} = ${kb(peak.total)} (${peak.total.toLocaleString()} chars); first stage = ${kb(rows[0].total)}; last = ${kb(rows.at(-1).total)}`);
