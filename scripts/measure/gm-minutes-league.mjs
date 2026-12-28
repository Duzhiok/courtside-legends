// B401 follow-up P0: what does a change to the rotation engine do to the WHOLE league (nobody steered)? Same seeded seasons, read-only.
// Prints, per year: mean mpg by rank (1 = best by overall) over every club, the share of top-5 men who play 36+ and under 20, how strongly a club's top-8 strength
// predicts its win rate (the league must stay decided by its players), and the points scored per game.
// Usage: node scripts/measure/gm-minutes-league.mjs <year> [seeds=3] [games=82]
import { startSeason } from "./lib/simulateSeason.mjs";

const { rankedRoster } = await import("../../js/career/lockerRoom.js");
const { overall } = await import("../../js/data/players.js");

const YEAR = Number(process.argv[2] || 1996);
const SEEDS = Number(process.argv[3] || 3);
const GAMES = Number(process.argv[4] || 82);
const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN);
const f1 = (x) => (Number.isFinite(x) ? x.toFixed(1) : "n/a");
const corr = (xs, ys) => {
  const mx = mean(xs); const my = mean(ys);
  const sxy = xs.reduce((s, x, i) => s + (x - mx) * (ys[i] - my), 0);
  return sxy / Math.sqrt(xs.reduce((s, x) => s + (x - mx) ** 2, 0) * ys.reduce((s, y) => s + (y - my) ** 2, 0));
};

const byRank = Array.from({ length: 12 }, () => []);
const strength = []; const winRate = []; const ppg = [];
let top5 = 0; let heavy = 0; let light = 0;
for (let seed = 1; seed <= SEEDS; seed += 1) {
  const run = startSeason({ year: YEAR, seed, targets: [null] });
  run.playTo(GAMES);
  const { st } = run;
  for (const id of st.league.teamIds) {
    const ranked = rankedRoster(st.teams[id].players);
    const rows = ranked.map((p) => st.playerSeason?.[`${id}:${p.id}`]?.stats).map((s) => (s?.gp ? s.min / s.gp : 0));
    rows.slice(0, 12).forEach((m, i) => byRank[i].push(m));
    rows.slice(0, 5).forEach((m) => { top5 += 1; if (m >= 36) heavy += 1; if (m < 20) light += 1; });
    strength.push(mean(ranked.slice(0, 8).map((p) => overall(p))));
    const rec = st.standings[id];
    winRate.push(rec.w / Math.max(1, rec.w + rec.l));
    ppg.push((st.teamTotals?.[id]?.pts ?? NaN) / Math.max(1, rec.w + rec.l));
  }
}
console.log(`# B401 league minutes, ${YEAR}, ${SEEDS} seeds, ${GAMES} games, nobody steered`);
console.log(`mpg by rank 1-12: ${byRank.map((r) => f1(mean(r))).join(" ")}`);
console.log(`top-5 men: ${f1((100 * heavy) / top5)}% play 36+, ${f1((100 * light) / top5)}% play under 20`);
console.log(`corr(top-8 overall, win rate) = ${corr(strength, winRate).toFixed(3)}  (n=${strength.length} club-seasons)`);
