// B401 verification of the SHIPPED rule: the production functions (rankBaseline + roleGap) against the old fixed-line rule (minutesGap), on the same seeded
// seasons as contracts-role-gap.mjs (3 seeds x 3 eras, 82 games, every club a turn as "mine"). Read-only.
// For each club the user-team slot is that club, and every man whose rank (or youth + character) gives him an expectation is judged by BOTH rules.
//   FALSE POSITIVES: untouched men judged short.   DETECTION: the held-back young man (targetMinutes unset / 4 / 8 / 12, rotating per club) judged short.
// Usage: node scripts/measure/contracts-role-gap-verify.mjs [seedsPerEra=3] [games=82]
import { simulateSeason } from "./lib/simulateSeason.mjs";
import { minutesGap } from "./lib/legacyMinutesGap.mjs";

const { rankBaseline, roleGap, rankedRoster, seasonGamesPlayed, ROLE_GAP } = await import("../../js/career/lockerRoom.js");
const SEEDS = Number(process.argv[2] || 3);
const GAMES = Number(process.argv[3] || 82);
const TARGETS = [null, 4, 8, 12];
const pct = (x, n) => (n ? `${((100 * x) / n).toFixed(1)}%` : "n/a");

console.log(`line ${ROLE_GAP.line}, minSample ${ROLE_GAP.minSample}; NEW = roleGap (vs the league's men at his rank), OLD = minutesGap (fixed lines). Judged = men the rule asks something of.`);
for (const year of [1996, 2004, 2014]) {
  const tally = { untouched: { n: 0, fewGames: 0, nNew: 0, shortNew: 0, shortOld: 0, shortNewFew: 0 }, steered: Object.fromEntries(TARGETS.map((t) => [t, { n: 0, shortNew: 0, shortOld: 0, nullNew: 0 }])) };
  for (let s = 0; s < SEEDS; s += 1) {
    const { st, steered } = simulateSeason({ year, seed: s, games: GAMES, targets: TARGETS });
    const baseline = rankBaseline(st);
    for (const id of st.league.teamIds) {
      st.userTeamId = id;
      rankedRoster(st.teams[id].players).forEach((p, rank) => {
        const key = `${id}:${p.id}`;
        const oldGap = minutesGap(st, p, rank);
        const newGap = roleGap(st, p, rank, baseline);
        if (key in steered) {
          const t = tally.steered[steered[key]];
          t.n += 1;
          if (newGap === null) t.nullNew += 1;
          if (newGap?.short) t.shortNew += 1;
          if (oldGap?.short) t.shortOld += 1;
          return;
        }
        if (!oldGap && !newGap) return; // nothing is asked of him by either rule
        const u = tally.untouched;
        u.n += 1;
        const few = seasonGamesPlayed(st, p) < ROLE_GAP.minGames;
        if (few) u.fewGames += 1;
        if (newGap) u.nNew += 1;
        if (newGap?.short) { u.shortNew += 1; if (few) u.shortNewFew += 1; }
        if (oldGap?.short) u.shortOld += 1;
      });
    }
  }
  const u = tally.untouched;
  console.log(`\n${year}: untouched men either rule asks something of: ${u.n} (${u.fewGames} played < ${ROLE_GAP.minGames} games; NEW judges ${u.nNew})`);
  console.log(`  false positives  NEW ${u.shortNew} = ${pct(u.shortNew, u.nNew)} of those it judges (${u.shortNewFew} of them with < ${ROLE_GAP.minGames} games) | OLD ${u.shortOld} = ${pct(u.shortOld, u.n)}`);
  for (const t of TARGETS) {
    const r = tally.steered[t];
    console.log(`  held back, target ${String(t ?? "unset").padEnd(5)} n=${String(r.n).padStart(2)} | NEW short ${pct(r.shortNew, r.n)} (not judged ${r.nullNew}) | OLD short ${pct(r.shortOld, r.n)}`);
  }
}
