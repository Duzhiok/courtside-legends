// GM2-S1 (B274) measurement: on REAL simulated seasons, how often does a player ask for a talk? (Too often = harassment; never = dead feature.)
// For each seed: a real league season, the user team = a real club played by the engine's own auto rotation, played to game 10 / 20 / 40 / 60.
// Reports how many players are asking at once, and who (rank by overall, minutes per team game vs the rank's warranted minutes).
// Usage: node scripts/measure/gm2-locker-room.mjs [seeds=12] [year=2004]
import { readFileSync } from "node:fs";
import { PLAYERS, seasonToCard } from "../../js/data/players.js";
import { buildCareerSpanIndex } from "../../js/data/careerArc.js";
import { buildCpuTeamForYear, createSeason, simUserNextGame } from "../../js/engine/season.js";
import { concerns, seasonMinutes } from "../../js/career/lockerRoom.js";
import { overall } from "../../js/data/players.js";

const SEEDS = Number(process.argv[2]) || 12;
const YEAR = Number(process.argv[3]) || 2004;
const rows = JSON.parse(readFileSync(new URL("../../js/data/roster.json", import.meta.url), "utf8")).players;
buildCareerSpanIndex(rows);
PLAYERS.push(...rows.map(seasonToCard));

const CHECKPOINTS = [10, 20, 40, 60];
const askingAt = Object.fromEntries(CHECKPOINTS.map((g) => [g, []]));
const who = [];
const byRank = Array.from({ length: 12 }, () => []); // minutes per team game at game 40, by overall rank
for (let seed = 1; seed <= SEEDS; seed += 1) {
  const meta = { id: "USR", name: "User", city: "U", conf: "W" };
  const used = new Set();
  const st = createSeason({ userTeamId: meta.id, userTeamName: meta.name, userTeam: buildCpuTeamForYear(YEAR, meta, used), mode: "historical", year: YEAR, seed });
  for (;;) {
    const rec = st.standings[st.userTeamId];
    const games = rec.w + rec.l;
    if (CHECKPOINTS.includes(games) && !askingAt[games]._seed?.has?.(seed)) {
      const roster = st.teams[st.userTeamId].players;
      const asked = concerns(st, roster, null);
      askingAt[games].push(asked.length);
      if (games === 20) for (const c of asked) who.push(`${c.wanted}->${c.actual.toFixed(1)}`);
    }
    if (games === 40 && !byRank._done?.[seed]) {
      byRank._done = { ...(byRank._done || {}), [seed]: true };
      const roster = [...st.teams[st.userTeamId].players].sort((a, b) => overall(b) - overall(a));
      roster.forEach((p, i) => { const gp = st.playerSeason[`${st.userTeamId}:${p.id}`]?.stats?.gp || 0; if (i < 12) byRank[i].push(gp ? seasonMinutes(st, p) / gp : 0); });
    }
    if (games >= 60 || !simUserNextGame(st)) break;
  }
}
const mean = (a) => a.reduce((x, y) => x + y, 0) / Math.max(1, a.length);
console.log(`${SEEDS} real ${YEAR} seasons, user club on the engine's own rotation; rule: ask when a top-5 man plays < 17 a game or a rank 6-8 man < 10 (minutes per game played)`);
for (const g of CHECKPOINTS) {
  const xs = askingAt[g];
  console.log(`game ${String(g).padStart(2)}: asking at once  mean ${mean(xs).toFixed(2)}  max ${Math.max(...xs)}  none ${xs.filter((n) => n === 0).length}/${xs.length}`);
}
console.log(`who asks at game 20 (wanted -> actual min/team game): ${who.join(", ") || "nobody"}`);

const q = (xs, f) => { const a = [...xs].sort((x, y) => x - y); return a[Math.min(a.length - 1, Math.floor(f * a.length))]; };
console.log("\nminutes per GAME PLAYED at game 40, by roster rank (overall): p10 / median / p90");
byRank.forEach((xs, i) => xs.length && console.log(`rank ${String(i + 1).padStart(2)}: ${q(xs, 0.1).toFixed(1)} / ${q(xs, 0.5).toFixed(1)} / ${q(xs, 0.9).toFixed(1)}   (n=${xs.length})`));
