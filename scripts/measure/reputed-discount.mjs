// GM8 calibration: what does the "keeps its word" name (CONTRACT_TUNING.reputedDiscount) do to a real offseason's renewals?
// Read-only. Every club of each real simulated season takes a turn as "mine", twice: with an empty locker-room book, and with a book that has earned the name
// (5 kept, 0 broken). contractBoard() answers for both exactly as the panel does. The worst case for "who has no history": no promises made, so every man is a newcomer.
// Hard check: the two boards must agree on who stays, man by man (the name is a price nudge only). Then the price: how many stayers get it and what the asks total.
// Usage: node scripts/measure/reputed-discount.mjs [seedsPerEra=3] [gamesPerClub=41]
import { loadYear, withPlayedSeason } from "./lib/playedSeason.mjs";

const { contractBoard } = await import("../../js/modes/careerContracts.js");
const { CONTRACT_TUNING } = await import("../../js/career/contracts.js");

const SEEDS = Number(process.argv[2] || 3);
const GAMES = Number(process.argv[3] || 41);
const pct = (x, n) => (n ? `${((100 * x) / n).toFixed(2)}%` : "n/a");
const NAMED = { kept: 5, broken: 0 };
let disagreements = 0;

for (const year of [1996, 2004, 2014]) {
  loadYear(year);
  const t = { clubs: 0, stayers: 0, reputed: 0, askPlain: 0, askNamed: 0, payrollPlain: 0, maxClubCut: 0 };
  for (let s = 0; s < SEEDS; s += 1) {
    withPlayedSeason(year, s, GAMES, (career, st) => {
      for (const id of st.league.teamIds) {
        career.season.userTeamId = id;
        const plain = contractBoard({ ...career, management: { ...career.management, lockerRoom: undefined } });
        if (!plain?.ready) continue;
        const named = contractBoard({ ...career, management: { ...career.management, lockerRoom: NAMED } });
        t.clubs += 1;
        let clubPlain = 0;
        let clubNamed = 0;
        for (const row of plain.expiring) {
          const other = named.expiring.find((x) => x.bref === row.bref);
          if (!other || other.stance.stays !== row.stance.stays) disagreements += 1;
          if (!row.stance.stays) continue;
          t.stayers += 1;
          if (other.stance.tags.includes("reputed")) t.reputed += 1;
          clubPlain += row.ask; clubNamed += other.ask;
        }
        t.askPlain += clubPlain; t.askNamed += clubNamed;
        if (clubPlain > 0) t.maxClubCut = Math.max(t.maxClubCut, 1 - clubNamed / clubPlain);
      }
    });
  }
  console.log(`${year}: ${t.clubs} club-seasons | stayers ${t.stayers} | named on ${pct(t.reputed, t.stayers)} of them | renewal asks ${pct(t.askPlain - t.askNamed, t.askPlain)} lower in total (${Math.round((t.askPlain - t.askNamed) / t.clubs)} per club of ${Math.round(t.askPlain / t.clubs)}) | biggest single-club cut ${(100 * t.maxClubCut).toFixed(2)}%`);
}
console.log(`who-stays disagreements between the two boards: ${disagreements} (must be 0) | reputedDiscount ${CONTRACT_TUNING.reputedDiscount}`);
process.exit(disagreements ? 1 : 0);
