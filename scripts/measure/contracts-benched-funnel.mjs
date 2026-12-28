// B401 measurement: why does the "benched" leaving reason (GM4-S1, B278) almost never fire? A funnel, per era, over every man on every club's roster
// (each club takes a turn as "mine"; half a season played, as in contracts-leavers-by-era.mjs). Read-only; Math.random is seeded per season.
//   development-minded -> has a minutes expectation (ranked top 8, or a kid <= 22) -> is under his trigger line -> (and) his contract is expiring.
// It also splits the development-minded by WHY they have no expectation (ranked 9th or lower and not a kid), and prints how many minutes those men get.
// Usage: node scripts/measure/contracts-benched-funnel.mjs [seedsPerEra=3] [gamesPerClub=41]
import { readFileSync } from "node:fs";
import { createMemoryStorage } from "../../tests/helpers/memoryStorage.js";
import { seededStream } from "../../js/core/seededRandom.js";

globalThis.localStorage = globalThis.localStorage || createMemoryStorage();
const { seasonToCard, PLAYERS } = await import("../../js/data/players.js");
const { buildCareerSpanIndex } = await import("../../js/data/careerArc.js");
const { createSeason, buildCpuTeamForYear, simScheduledGame } = await import("../../js/engine/season.js");
const { historicalSeason } = await import("../../js/data/historicalSeasons.js");
const { createLeagueCareer } = await import("../../js/modes/leagueCareer.js");
const { contractBoard } = await import("../../js/modes/careerContracts.js");
const { standsOutFor } = await import("../../js/engine/playerNeeds.js");
import { minutesGap } from "./lib/legacyMinutesGap.mjs";
const { rankedRoster, seasonGamesPlayed } = await import("../../js/career/lockerRoom.js");
const { resolvedAge } = await import("../../js/data/playerAge.js");

const ROWS = JSON.parse(readFileSync(new URL("../../js/data/roster.json", import.meta.url), "utf8")).players;
buildCareerSpanIndex(ROWS);
const SEEDS = Number(process.argv[2] || 3);
const GAMES = Number(process.argv[3] || 41);
const pct = (x, n) => (n ? `${((100 * x) / n).toFixed(1)}%` : "n/a");

for (const year of [1996, 2004, 2014]) {
  if (!PLAYERS.some((p) => p.season === year)) PLAYERS.push(...ROWS.filter((r) => r.season === year).map(seasonToCard));
  const t = { men: 0, dev: 0, devTier: 0, devShort: 0, devNoTier: 0, devNoTierMpg: [], devExpiring: 0, devExpiringTier: 0, devExpiringShort: 0, short: 0, tier: 0, expiring: 0 };
  const byAge = { young: 0, prime: 0, old: 0 };
  for (let s = 0; s < SEEDS; s += 1) {
    const real = Math.random; Math.random = seededStream(year * 100 + s);
    try {
      const meta = historicalSeason(year).teams[0];
      const st = createSeason({ userTeamId: meta.id, userTeamName: meta.name, userTeam: buildCpuTeamForYear(year, meta, new Set()), mode: "historical", year, seed: year * 100 + s });
      const played = {};
      outer: for (const night of st.schedule) {
        for (const g of night) {
          if (g.played) continue;
          simScheduledGame(st, g);
          for (const id of [g.homeId, g.awayId]) played[id] = (played[id] || 0) + 1;
        }
        if (Object.values(played).every((n) => n >= GAMES)) break outer;
      }
      const career = createLeagueCareer({ kind: "franchise", careerId: `f${year}${s}`, season: st, contracts: true });
      for (const id of st.league.teamIds) {
        career.season.userTeamId = id;
        const board = contractBoard(career);
        if (!board?.ready) continue;
        const expiring = new Set(board.expiring.map((e) => e.bref));
        rankedRoster(st.teams[id].players).forEach((p, rank) => {
          t.men += 1;
          const dev = standsOutFor(p, "development");
          const gap = minutesGap(st, p, rank);
          const isExp = expiring.has(p.bref);
          if (isExp) t.expiring += 1;
          if (gap) t.tier += 1;
          if (gap?.short) t.short += 1;
          if (!dev) return;
          t.dev += 1;
          const age = resolvedAge(p);
          byAge[age <= 22 ? "young" : age <= 28 ? "prime" : "old"] += 1;
          if (isExp) t.devExpiring += 1;
          if (gap) { t.devTier += 1; if (isExp) t.devExpiringTier += 1; }
          if (gap?.short) { t.devShort += 1; if (isExp) t.devExpiringShort += 1; }
          if (!gap) {
            t.devNoTier += 1;
            const gp = seasonGamesPlayed(st, p);
            const min = st.playerSeason?.[`${id}:${p.id}`]?.stats?.min ?? 0;
            t.devNoTierMpg.push(gp ? min / gp : 0);
          }
        });
      }
    } finally { Math.random = real; }
  }
  const mpg = t.devNoTierMpg.sort((a, b) => a - b);
  const q = (f) => (mpg.length ? mpg[Math.min(mpg.length - 1, Math.floor(mpg.length * f))].toFixed(1) : "n/a");
  console.log(`${year}: ${t.men} rostered men | with a minutes expectation at all ${pct(t.tier, t.men)} | under the trigger ${pct(t.short, t.men)} | expiring ${pct(t.expiring, t.men)}`);
  console.log(`      development-minded ${t.dev} (${pct(t.dev, t.men)}; age <=22 ${byAge.young}, 23-28 ${byAge.prime}, 29+ ${byAge.old}): with an expectation ${t.devTier} (${pct(t.devTier, t.dev)}), under the trigger ${t.devShort} (${pct(t.devShort, t.dev)})`);
  console.log(`      of those, expiring ${t.devExpiring}: with an expectation ${t.devExpiringTier}, under the trigger ${t.devExpiringShort}  <- the only ones the contract rule can turn into a leaver`);
  console.log(`      development-minded WITHOUT any expectation (rank 9+, older than 22): ${t.devNoTier} men, minutes per game median ${q(0.5)}, p25 ${q(0.25)}, p10 ${q(0.1)}`);
}
