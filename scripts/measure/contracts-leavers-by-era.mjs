// B278 GM4-S1 calibration: how many of a club's expiring men walk, per era, under CONTRACT_TUNING as shipped?
// Read-only. Each real simulated season is read once per club: every club takes a turn as "mine" (a user who has made NO promises, the worst case:
// a kept promise only ever turns a leaver into a stayer), and contractBoard() answers for it exactly as the panel does.
// Half a season is played (41 games a club): enough for a record and a minutes line to mean something (the rule wants 20).
// Math.random is seeded per season, so a rerun prints the same numbers.
// Usage: node scripts/measure/contracts-leavers-by-era.mjs [seedsPerEra=3] [gamesPerClub=41]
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
const { CONTRACT_TUNING } = await import("../../js/career/contracts.js");

const ROWS = JSON.parse(readFileSync(new URL("../../js/data/roster.json", import.meta.url), "utf8")).players;
buildCareerSpanIndex(ROWS);
const SEEDS = Number(process.argv[2] || 3);
const GAMES = Number(process.argv[3] || 41);
const pct = (x, n) => (n ? `${((100 * x) / n).toFixed(1)}%` : "n/a");

for (const year of [1996, 2004, 2014]) {
  if (!PLAYERS.some((p) => p.season === year)) PLAYERS.push(...ROWS.filter((r) => r.season === year).map(seasonToCard));
  const t = { losingClubs: 0, losingWithLeaver: 0, clubs: 0, expiring: 0, leave: 0, withLeaver: 0, withTwo: 0, losing: 0, benched: 0, broken: 0, financial: 0, loyal: 0, reluctant: 0 };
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
      const career = createLeagueCareer({ kind: "franchise", careerId: `m${year}${s}`, season: st, contracts: true });
      for (const id of st.league.teamIds) {
        career.season.userTeamId = id;
        const board = contractBoard(career);
        if (!board?.ready) continue;
        const leavers = board.expiring.filter((e) => !e.stance.stays);
        t.clubs += 1; t.expiring += board.expiring.length; t.leave += leavers.length;
        if (leavers.length >= 1) t.withLeaver += 1;
        const rec = st.standings[id];
        if (rec.w / (rec.w + rec.l) < CONTRACT_TUNING.losingPct) { t.losingClubs += 1; if (leavers.length >= 1) t.losingWithLeaver += 1; }
        if (leavers.length >= 2) t.withTwo += 1;
        for (const e of board.expiring) {
          for (const r of e.stance.reasons) t[r.code] = (t[r.code] || 0) + 1;
          for (const tag of e.stance.tags) t[tag] += 1; // financial | loyal | reluctant (held back by the roster minimum)
        }
      }
    } finally { Math.random = real; }
  }
  console.log(`${year}: ${t.clubs} club-seasons | expiring/club ${(t.expiring / t.clubs).toFixed(1)} | walking/club ${(t.leave / t.clubs).toFixed(2)} = ${pct(t.leave, t.expiring)} of expiring | clubs losing >=1: ${pct(t.withLeaver, t.clubs)}, >=2: ${pct(t.withTwo, t.clubs)}`);
  console.log(`      the clubs a player would actually feel it on, those under .${CONTRACT_TUNING.losingPct * 1000} (${t.losingClubs} of ${t.clubs}): ${pct(t.losingWithLeaver, t.losingClubs)} lose at least one man`);
  console.log(`      reasons (a man can have several): losing ${t.losing}, benched ${t.benched}, broken ${t.broken} | price tags: money-minded ${t.financial}, loyal ${t.loyal} | held back by the roster minimum ${t.reluctant}`);
}
