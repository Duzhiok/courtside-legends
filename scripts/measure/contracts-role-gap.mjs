// B401 measurement: a role-gap signal for "he is not getting the role he expects" (replaces the point-in-time 'benched' rule of GM4-S1).
// Two candidate baselines for "the minutes he expects": BUDGET = suggestTargetMinutes (role minutes capped by stamina, a fixed table), and
// RANK = the median minutes per game of the men at his team rank across the league this same season (self-calibrating, no table).
// Two questions, per era, over full 82-game CPU seasons (every club a turn as "mine"):
//   1. FALSE POSITIVES. Among men nobody touched, what share sit under a ratio line over the whole season, and over only the last 20 games?
//   2. DETECTION. Per club, the best young development-minded man in the top 8 is steered by hand (targetMinutes = unset / 4 / 8 / 12, rotating per club):
//      where does his ratio land, and what share of the steered fall under each line?
// Read-only. Math.random is seeded per season. LIMIT: untouched men follow the CPU coach's own rotation; a steered man is one man per club.
// Usage: node scripts/measure/contracts-role-gap.mjs [seedsPerEra=2] [games=82] [window=20]
import { readFileSync } from "node:fs";
import { createMemoryStorage } from "../../tests/helpers/memoryStorage.js";
import { seededStream } from "../../js/core/seededRandom.js";

globalThis.localStorage = globalThis.localStorage || createMemoryStorage();
const { seasonToCard, PLAYERS } = await import("../../js/data/players.js");
const { buildCareerSpanIndex } = await import("../../js/data/careerArc.js");
const { createSeason, buildCpuTeamForYear, simScheduledGame } = await import("../../js/engine/season.js");
const { historicalSeason } = await import("../../js/data/historicalSeasons.js");
const { standsOutFor } = await import("../../js/engine/playerNeeds.js");
const { rankedRoster } = await import("../../js/career/lockerRoom.js");
const { suggestTargetMinutes } = await import("../../js/data/playerMinutes.js");
const { resolvedAge } = await import("../../js/data/playerAge.js");

const ROWS = JSON.parse(readFileSync(new URL("../../js/data/roster.json", import.meta.url), "utf8")).players;
buildCareerSpanIndex(ROWS);
const SEEDS = Number(process.argv[2] || 2);
const GAMES = Number(process.argv[3] || 82);
const WINDOW = Number(process.argv[4] || 20);
const STEER = [null, 4, 8, 12];
const LINES = [0.5, 0.6, 0.7, 0.8];
const pct = (x, n) => (n ? `${((100 * x) / n).toFixed(1)}%` : "n/a");
const quantile = (sorted, f) => (sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * f))] : NaN);
const mpg = (min, gp) => (gp > 0 ? min / gp : 0);
const share = (ratios) => LINES.map((line) => `<${line}: ${pct(ratios.filter((r) => r < line).length, ratios.length)}`).join("  ");
const summary = (ratios) => {
  const s = [...ratios].sort((a, b) => a - b);
  return `n=${s.length} p5 ${quantile(s, 0.05).toFixed(2)} p10 ${quantile(s, 0.1).toFixed(2)} p25 ${quantile(s, 0.25).toFixed(2)} median ${quantile(s, 0.5).toFixed(2)} | ${share(s)}`;
};

const GROUPS = {
  all: () => true,
  bench: (r) => r.rank >= 8,
  young: (r) => r.young,
  dev: (r) => r.dev,
};
const median = (xs) => { const a = [...xs].sort((x, y) => x - y); return a.length ? a[Math.floor(a.length / 2)] : NaN; };

for (const year of [1996, 2004, 2014]) {
  if (!PLAYERS.some((p) => p.season === year)) PLAYERS.push(...ROWS.filter((r) => r.season === year).map(seasonToCard));
  const records = [];
  for (let s = 0; s < SEEDS; s += 1) {
    const real = Math.random; Math.random = seededStream(year * 100 + s);
    try {
      const meta = historicalSeason(year).teams[0];
      const st = createSeason({ userTeamId: meta.id, userTeamName: meta.name, userTeam: buildCpuTeamForYear(year, meta, new Set()), mode: "historical", year, seed: year * 100 + s });
      const info = {};
      st.league.teamIds.forEach((id, clubIndex) => {
        const ranked = rankedRoster(st.teams[id].players);
        const pick = ranked.find((p, rank) => rank < 8 && resolvedAge(p) <= 22 && standsOutFor(p, "development"));
        const target = STEER[clubIndex % STEER.length];
        ranked.forEach((p, rank) => {
          info[`${id}:${p.id}`] = { rank, exp: suggestTargetMinutes(p), young: resolvedAge(p) <= 22, dev: standsOutFor(p, "development"), steered: false, target: null };
        });
        if (pick) {
          Object.assign(info[`${id}:${pick.id}`], { steered: true, target });
          if (target !== null) st.teams[id].players.find((p) => p.id === pick.id).targetMinutes = target;
        }
      });
      const played = {};
      const snap = {};
      for (const night of st.schedule) {
        for (const g of night) {
          if (g.played) continue;
          simScheduledGame(st, g);
          for (const id of [g.homeId, g.awayId]) {
            played[id] = (played[id] || 0) + 1;
            if (played[id] === GAMES - WINDOW) {
              for (const p of st.teams[id].players) {
                const stats = st.playerSeason?.[`${id}:${p.id}`]?.stats;
                snap[`${id}:${p.id}`] = { min: stats?.min ?? 0, gp: stats?.gp ?? 0 };
              }
            }
          }
        }
        if (Object.values(played).every((n) => n >= GAMES)) break;
      }
      for (const [key, m] of Object.entries(info)) {
        const stats = st.playerSeason?.[key]?.stats;
        const gp = stats?.gp ?? 0;
        if (gp < 20) continue; // barely played = injured or cut, not neglected: no minutes line to judge
        const before = snap[key] ?? { min: 0, gp: 0 };
        const wGp = gp - before.gp;
        records.push({ ...m, full: mpg(stats.min, gp), win: wGp >= 5 ? mpg(stats.min - before.min, wGp) : null });
      }
    } finally { Math.random = real; }
  }
  // The rank baseline: what untouched men at each team rank got in this league this season.
  const byRank = {};
  for (const r of records.filter((x) => !x.steered)) (byRank[r.rank] ||= []).push(r.full);
  const rankMedian = Object.fromEntries(Object.entries(byRank).map(([k, v]) => [k, median(v)]));
  console.log(`\n${year}: median minutes per game by team rank (the RANK baseline): ${Object.entries(rankMedian).map(([k, v]) => `${Number(k) + 1}:${v.toFixed(0)}`).join(" ")}`);
  console.log(`${year}: median BUDGET minutes per man (the fixed role table, capped by stamina): ${median(records.filter((r) => !r.steered).map((r) => r.exp)).toFixed(1)}`);
  const baselines = { BUDGET: (r, v) => v / r.exp, RANK: (r, v) => v / rankMedian[r.rank] };
  for (const [bname, ratio] of Object.entries(baselines)) {
    console.log(`${year} [${bname}] untouched men, >=20 games`);
    for (const [gname, keep] of Object.entries(GROUPS)) {
      const mine = records.filter((r) => !r.steered && keep(r));
      console.log(`  ${gname.padEnd(5)} season  ${summary(mine.map((r) => ratio(r, r.full)))}`);
      console.log(`  ${" ".repeat(5)} last ${WINDOW} ${summary(mine.filter((r) => r.win !== null).map((r) => ratio(r, r.win)))}`);
    }
    console.log(`${year} [${bname}] steered young development-minded top-8 men (targetMinutes by hand)`);
    for (const t of STEER) {
      const mine = records.filter((r) => r.steered && r.target === t);
      const a = mine.map((r) => r.full).sort((x, y) => x - y);
      console.log(`  target ${String(t ?? "unset").padEnd(5)} achieved mpg median ${quantile(a, 0.5).toFixed(1)} p25 ${quantile(a, 0.25).toFixed(1)} | season ${summary(mine.map((r) => ratio(r, r.full)))}`);
    }
  }
}
