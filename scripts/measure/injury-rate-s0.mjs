// Coach Personality 2.0 / phase C audit (read-only): how often does the engine's in-game injury fire when it is switched on (My Team season, knockout modes), who gets hurt,
// and does it follow workload? Same rosters and seeds; `injuries` is switched on for both sides, and the home side's two best players get +X minutes on their target.
// Usage: node scripts/measure/injury-rate-s0.mjs [year=2016] [games=400] [extra=0,6]
import { f, mean, playGames } from "./lib/coachGames.mjs";

const YEAR = Number(process.argv[2] || 2016);
const GAMES = Number(process.argv[3] || 400);
const EXTRA = (process.argv[4] || "0,6").split(",").map(Number);
const coach = { id: "plain-injury-test", name: "T", nameEn: "T", specialTactics: ["balanced"], preferred: [], buffs: {} };
const best = (side) => [...side.roster].sort((a, b) => (b.ovr || 0) - (a.ovr || 0));

console.log(`year ${YEAR}, ${GAMES} fixed-seed games per arm, in-game injuries ON for both sides`);
console.log("extra | injuries/game  games with >=1 | home star/game  home others/game  away/game | games out (mean)  serious %  | star min");
for (const extra of EXTRA) {
  const stars = [];
  const sims = playGames(YEAR, GAMES, coach, "injrate", (sim) => {
    sim.injuriesEnabled = true;
    const ranked = best(sim.home);
    stars.push(ranked[0].id);
    if (extra) for (const p of ranked.slice(0, 2)) p.targetMinutes = Math.min(42, (p.targetMinutes || 30) + extra);
  });
  const hurt = (side) => side.roster.filter((p) => (p.injuredGames || 0) > 0);
  const rows = sims.map((s, i) => ({ star: hurt(s.home).filter((p) => p.id === stars[i]).length, homeAll: hurt(s.home), away: hurt(s.away) }));
  const all = rows.flatMap((r) => [...r.homeAll, ...r.away]);
  const perGame = rows.map((r) => r.homeAll.length + r.away.length);
  console.log(
    `${String(extra).padStart(5)} | ${f(mean(perGame), 2).padStart(8)}  ${f((100 * perGame.filter((n) => n > 0).length) / GAMES, 0).padStart(10)}%   | ${f(mean(rows.map((r) => r.star)), 3).padStart(8)}  ${f(mean(rows.map((r) => r.homeAll.length - r.star)), 3).padStart(14)}  ${f(mean(rows.map((r) => r.away.length)), 3).padStart(9)}  | ${f(mean(all.map((p) => p.injuredGames)), 2).padStart(10)}  ${f((100 * all.filter((p) => p.injuredGames >= 2).length) / Math.max(1, all.length), 0).padStart(8)}%  | ${f(mean(sims.map((s, i) => s.home.roster.find((p) => p.id === stars[i])?.stats?.min || 0)))}`,
  );
}
