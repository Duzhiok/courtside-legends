// Coach Personality 2.0, all-mode wiring audit (B209): for each way a game gets played, does a coach personality actually reach the decisions?
// Not by reading code: a counter on the engine's own decision points while one real game runs through each mode's own entry point.
//   profile   do the two sides carry a coach profile (data/coachStyle.js)?     auto  the three autopilot switches the mode left on (offence / defence / rotation)
//   offence / defence   how many times the managed tactic choice (managedOffensePlan: tactic, tempo) and the managed defence (managedDefense: scheme, defenseAggression) ran
//   subs H/A  how many times the CPU substitution logic (cpuAutoSub, where fatigueTolerance / foulCaution / garbageMargin live) ran for each side
// Usage: node scripts/measure/coach-wiring-audit.mjs
import { readFileSync } from "node:fs";
import { buildCareerSpanIndex } from "../../js/data/careerArc.js";
import { PLAYERS, seasonToCard, overall } from "../../js/data/players.js";
import { COACHES } from "../../js/data/coaches.js";
import { historicalSeason } from "../../js/data/historicalSeasons.js";
import { GameSim } from "../../js/engine/sim.js";
import { buildCpuTeamForYear, createSeason, nextUserGame, simScheduledGame } from "../../js/engine/season.js";
import { simulateCpuMatch } from "../../js/engine/careerEconomy.js";
import { createCupSimulator } from "../../js/modes/tournamentSim.js";
import { createHostedPlayGame } from "../../js/data/hostedPlay.js";
import { simLeagueGame } from "../../js/reborn/league.js";
import { buildSeason, playGame } from "../../js/reborn/season.js";
import { createRebornState } from "../../js/reborn/identity.js";
import { rosterCards } from "../../js/reborn/rosters.js";
import { seededStream, hashSeed } from "../../js/core/seededRandom.js";

const ROWS = JSON.parse(readFileSync(new URL("../../js/data/roster.json", import.meta.url), "utf8")).players;
buildCareerSpanIndex(ROWS);
const YEAR = 2016;
PLAYERS.push(...ROWS.filter((r) => r.season === YEAR).map(seasonToCard));
const teams = historicalSeason(YEAR).teams;

let c = null;
const wrap = (name, fn) => { const o = GameSim.prototype[name]; GameSim.prototype[name] = function (...a) { fn(this, a); return o.apply(this, a); }; };
wrap("managedOffensePlan", () => { c.off += 1; });
wrap("managedDefense", () => { c.def += 1; });
wrap("cpuAutoSub", (_s, [team]) => { c[team.side === "home" ? "subH" : "subA"] += 1; });
for (const m of ["runFast", "start"]) wrap(m, (s) => { c.sim ??= s; });

async function probe(label, fn) {
  c = { off: 0, def: 0, subH: 0, subA: 0, sim: null };
  Math.random = seededStream(hashSeed(`audit|${label}`));
  await fn();
  const s = c.sim;
  const flags = s ? [s.autoOffense, s.autoDefense, s.autoRotation].map((x) => (x ? "Y" : "-")).join("") : "?";
  const prof = s ? `${s.home.profile ? "Y" : "-"}/${s.away.profile ? "Y" : "-"}` : "?";
  const coachId = (t) => (t?.coach?.id || "none").slice(0, 14);
  console.log(`${label.padEnd(30)} coaches ${coachId(s?.home).padEnd(14)}/${coachId(s?.away).padEnd(14)} profile ${prof}  auto ${flags}  offence ${String(c.off).padStart(3)}  defence ${String(c.def).padStart(3)}  subs H/A ${c.subH}/${c.subA}`);
}

const mk = (i) => buildCpuTeamForYear(YEAR, teams[i], new Set());
const ids = [...PLAYERS].filter((p) => p.season === YEAR).sort((a, b) => overall(b) - overall(a)).slice(0, 10).map((p) => p.id);
const thibs = COACHES.find((c2) => c2.id === "thibs-2011-chi");

await probe("hosted league", () => createHostedPlayGame({ playerIds: ids, coachId: thibs.id })({ seed: 7 }));
await probe("reborn league (CPU vs CPU)", () => simLeagueGame({ cards: (id) => rosterCards(ROWS, id, 1997), game: { homeId: "CHI", awayId: "SEA", ordinal: 0 }, seed: "audit", year: 1997 }));
await probe("reborn own game", async () => { const r = createRebornState("audit-1", ROWS); await playGame(r, buildSeason(r, ROWS), ROWS, {}); });
await probe("cup (CPU vs CPU)", () => { const t = [mk(0), mk(1)]; return createCupSimulator((id) => t[id === "a" ? 0 : 1])({ a: { id: "a" }, b: { id: "b" }, rng: seededStream(5) }); });
await probe("career bracket CPU vs CPU", () => simulateCpuMatch(mk(2), mk(3)));

const season = (my) => {
  const t = mk(4);
  const st = createSeason({ userTeamId: "LAS", userTeamName: "Mine", userTeam: { players: t.players.map((p) => structuredClone(p)), coach: structuredClone(thibs) }, mode: "modern", year: YEAR, seed: 11, gamesPerTeam: 20 });
  st.teams[st.userTeamId].starterIds = t.starterIds;
  if (my) st.myTeam = { rules: { injuries: true, seasonLength: 20 } };
  return st;
};
await probe("season: my team, quick sim", () => { const st = season(true); simScheduledGame(st, nextUserGame(st).game); });
await probe("season: a CPU-vs-CPU night", () => { const st = season(true); simScheduledGame(st, st.schedule[0].find((g) => g.homeId !== st.userTeamId && g.awayId !== st.userTeamId)); });
