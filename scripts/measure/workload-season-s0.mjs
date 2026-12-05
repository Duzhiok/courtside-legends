// Phase C measurement: a whole My Team-style season on the real engine (createSeason + the schedule), workload off vs on, the user team's two best players on +X minutes of target.
// Reads: the user team's win rate, how much of the season its best player is available, league scoring, and the share of all player-games lost to injury league-wide.
// Usage: node scripts/measure/workload-season-s0.mjs <arm: off|on> [extra=0] [seeds=8] [games=40] [year=2016] [coach]   (run the arms as parallel processes)
// `coach` = a coaches.js id (his personality plays), "unstyled:<id>" (the same coach, abilities and tactics, with his personality removed: the pair that isolates personality from ability), or "neutral" (a coach with no abilities at all); omitted = the roster's own coach. Same rosters and seeds for every coach.
import { readFileSync } from "node:fs";
import { buildCareerSpanIndex } from "../../js/data/careerArc.js";
import { seasonToCard, PLAYERS, overall } from "../../js/data/players.js";
import { COACHES } from "../../js/data/coaches.js";
import { buildCpuTeamForYear } from "../../js/engine/season.js";
import { advanceToUserGame, createSeason } from "../../js/engine/season.js";
import { historicalSeason } from "../../js/data/historicalSeasons.js";
import { seededStream, hashSeed } from "../../js/core/seededRandom.js";
import { f, mean } from "./lib/coachGames.mjs";

const [ARM = "on", EXTRA = "0", SEEDS = "8", GAMES = "40", YEAR = "2016", COACH = ""] = process.argv.slice(2);
const byId = (id) => structuredClone(COACHES.find((c) => c.id === id));
const coachFor = (own) => (COACH.startsWith("unstyled:") ? { ...byId(COACH.slice(9)), id: `unstyled-${COACH.slice(9)}` } : COACH === "neutral" ? { id: "neutral-test", name: "N", nameEn: "N", specialTactics: ["balanced"], preferred: [], buffs: {} } : COACH ? byId(COACH) : own);
const ROWS = JSON.parse(readFileSync(new URL("../../js/data/roster.json", import.meta.url), "utf8")).players;
buildCareerSpanIndex(ROWS);
const year = Number(YEAR);
if (!PLAYERS.some((p) => p.season === year)) PLAYERS.push(...ROWS.filter((r) => r.season === year).map(seasonToCard));
const teams = historicalSeason(year).teams;

const rows = [];
for (let s = 0; s < Number(SEEDS); s += 1) {
  const seed = hashSeed(`workload-season|${s}`);
  Math.random = seededStream(hashSeed(`workload-global|${s}`));
  const mine = buildCpuTeamForYear(year, teams[s % teams.length], new Set());
  const players = mine.players.map((p) => structuredClone(p));
  const ranked = [...players].sort((a, b) => overall(b) - overall(a));
  for (const p of ranked.slice(0, 2)) p.targetMinutes = Math.min(42, (p.targetMinutes || 30) + Number(EXTRA));
  const st = createSeason({ userTeamId: "LAS", userTeamName: "Mine", userTeam: { players, coach: coachFor(mine.coach) }, mode: "modern", year, seed, gamesPerTeam: Number(GAMES) });
  st.teams[st.userTeamId].starterIds = mine.starterIds;
  if (ARM === "on") st.myTeam = { rules: { injuries: true, seasonLength: Number(GAMES) } };
  advanceToUserGame(st, { stopBeforeUser: false });
  const userRow = st.standings[st.userTeamId];
  const star = st.teams[st.userTeamId].players.find((p) => p.id === ranked[0].id);
  const starRow = st.playerSeason[`${st.userTeamId}:${star.id}`]?.stats;
  const all = Object.values(st.playerSeason);
  const leagueGames = Object.values(st.standings).reduce((a, r) => a + r.w + r.l, 0) / 2;
  rows.push({
    winPct: userRow.w / Math.max(1, userRow.w + userRow.l),
    starGp: (starRow?.gp || 0) / Math.max(1, userRow.w + userRow.l),
    starMin: starRow?.gp ? starRow.min / starRow.gp : 0,
    pts: Object.values(st.standings).reduce((a, r) => a + r.pf, 0) / Math.max(1, Object.values(st.standings).reduce((a, r) => a + r.w + r.l, 0)),
    outNow: st.teams[st.userTeamId].players.filter((p) => p.injuredGames > 0).length,
    leagueGames,
    rowsN: all.length,
  });
}
console.log(`${(COACH || "own").padEnd(18)} ${ARM.padEnd(3)} extra ${EXTRA.padStart(2)}  seasons ${SEEDS} x ${GAMES} games ${YEAR} | user win% ${f(100 * mean(rows.map((r) => r.winPct)))}  star GP ${f(100 * mean(rows.map((r) => r.starGp)), 0)}%  star min ${f(mean(rows.map((r) => r.starMin)))}  league pts/team ${f(mean(rows.map((r) => r.pts)))}  user out at end ${f(mean(rows.map((r) => r.outNow)), 2)}  ±se(win%) ${f(100 * Math.sqrt(mean(rows.map((r) => (r.winPct - mean(rows.map((q) => q.winPct))) ** 2)) / rows.length))}`);
