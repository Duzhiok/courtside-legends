// B459 audit, part 2 (READ-ONLY): what do payrolls do over real summers?
// A real season is played to the end (every regular-season game, then the playoffs), then the league's own summer runs three times
// (prepareCareerOffseason -> the draft, the best prospect each time -> completeCareerOffseason, i.e. growth, renewals under the contract rule, the pool).
// After each summer every club's payroll is split by man (matched by bref): those who stayed (and what the renewal rule did to their price),
// rookies/new faces (draft, anything else) and men who left. Nothing is tuned or written back: it only reads.
// Math.random is seeded per (year, seed), so a rerun prints the same numbers. Usage: node scripts/measure/b459-payroll-summers.mjs [seedsPerEra=2] [summers=3]
import { readFileSync } from "node:fs";
import { createMemoryStorage } from "../../tests/helpers/memoryStorage.js";
import { seededStream } from "../../js/core/seededRandom.js";

globalThis.localStorage = globalThis.localStorage || createMemoryStorage();
const { seasonToCard, PLAYERS } = await import("../../js/data/players.js");
const { buildCareerSpanIndex } = await import("../../js/data/careerArc.js");
const { createSeason, buildCpuTeamForYear, simScheduledGame, startPlayoffs, simAllPlayoffs } = await import("../../js/engine/season.js");
const { historicalSeason } = await import("../../js/data/historicalSeasons.js");
const { createLeagueCareer, prepareCareerOffseason, completeCareerOffseason, makeCareerDraftPick } = await import("../../js/modes/leagueCareer.js");
const market = await import("../../js/engine/seasonMarket.js");

const ROWS = JSON.parse(readFileSync(new URL("../../js/data/roster.json", import.meta.url), "utf8")).players;
buildCareerSpanIndex(ROWS);
const SEEDS = Number(process.argv[2] || 2);
const SUMMERS = Number(process.argv[3] || 3);
const { SEASON_SALARY_CAP: CAP, SEASON_APRON: APRON, CPU_APRON_SLACK: SLACK } = market;
const HARD = APRON + SLACK;
const median = (xs) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)] ?? 0;
const sum = (xs) => xs.reduce((s, x) => s + x, 0);
const pct = (x, n) => (n ? `${Math.round((100 * x) / n)}%` : "n/a");

function playWholeSeason(career) {
  const st = career.season;
  for (const night of st.schedule) for (const game of night) if (!game.played) simScheduledGame(st, game);
  startPlayoffs(st);
  simAllPlayoffs(st);
  if (st.phase !== "done") throw new Error(`season is not done (phase ${st.phase})`);
}

function finishDraft(career) {
  let next = career;
  while (next.management.draft.status === "in_progress") {
    const roster = next.season.teams[next.season.userTeamId].players;
    next = makeCareerDraftPick(next, next.management.draft.prospects[0].prospectId, roster.length >= 15 ? { waivePlayerId: roster[0].id } : {});
  }
  return next;
}

/** club -> { bref -> salary } and the payroll, read with the game's own functions. */
const snapshot = (st) => Object.fromEntries(st.league.teamIds.map((id) => [id, {
  men: Object.fromEntries(st.teams[id].players.map((p) => [p.bref, market.playerSalary(p)])),
  payroll: market.teamPayroll(st.teams[id]), roster: st.teams[id].players.length,
}]));

for (const year of [1996, 2004, 2014]) {
  if (!PLAYERS.some((p) => p.season === year)) PLAYERS.push(...ROWS.filter((r) => r.season === year).map(seasonToCard));
  const acc = Array.from({ length: SUMMERS + 1 }, () => ({ pay: [], over: 0, apron: 0, hard: 0, clubs: 0, roster: [], pool: [] }));
  const parts = Array.from({ length: SUMMERS }, () => ({ stayDelta: [], stayRatio: [], stayN: 0, newPay: [], newN: 0, leftPay: [], leftN: 0 }));
  for (let s = 0; s < SEEDS; s += 1) {
    const real = Math.random;
    Math.random = seededStream(year * 100 + s);
    try {
      const meta = historicalSeason(year).teams[0];
      const st = createSeason({ userTeamId: meta.id, userTeamName: meta.name, userTeam: buildCpuTeamForYear(year, meta, new Set()), mode: "historical", year, seed: year * 100 + s });
      let career = createLeagueCareer({ kind: "franchise", careerId: `b459-${year}-${s}`, season: st, contracts: true });
      let before = snapshot(career.season);
      const record = (index, snap) => {
        for (const club of Object.values(snap)) {
          const a = acc[index];
          a.pay.push(club.payroll); a.clubs += 1; a.roster.push(club.roster);
          if (club.payroll > CAP) a.over += 1;
          if (club.payroll > APRON) a.apron += 1;
          if (club.payroll > HARD) a.hard += 1;
        }
      };
      record(0, before);
      for (let n = 1; n <= SUMMERS; n += 1) {
        playWholeSeason(career);
        career = completeCareerOffseason(finishDraft(prepareCareerOffseason(career))).career;
        const after = snapshot(career.season);
        record(n, after);
        acc[n].pool.push(career.season.freeAgents?.length ?? 0);
        for (const id of Object.keys(after)) {
          const was = before[id]?.men ?? {};
          const now = after[id].men;
          for (const [bref, salary] of Object.entries(now)) {
            if (bref in was) { parts[n - 1].stayDelta.push(salary - was[bref]); parts[n - 1].stayRatio.push(salary / was[bref]); parts[n - 1].stayN += 1; } else { parts[n - 1].newPay.push(salary); parts[n - 1].newN += 1; }
          }
          for (const [bref, salary] of Object.entries(was)) if (!(bref in now)) { parts[n - 1].leftPay.push(salary); parts[n - 1].leftN += 1; }
        }
        before = after;
      }
    } finally {
      Math.random = real;
    }
  }
  console.log(`\n== ${year}: ${SEEDS} leagues x ${SUMMERS} summers (cap ${CAP}, apron ${APRON}, CPU hard line ${HARD}) ==`);
  console.log("moment          | clubs | median payroll (x cap) | over cap | over apron | over hard line | median roster");
  acc.forEach((a, i) => console.log(`${(i === 0 ? "opening" : `after summer ${i}`).padEnd(15)} | ${String(a.clubs).padStart(5)} | ${String(median(a.pay)).padStart(6)} (${(median(a.pay) / CAP).toFixed(2)}) | ${pct(a.over, a.clubs).padStart(8)} | ${pct(a.apron, a.clubs).padStart(10)} | ${pct(a.hard, a.clubs).padStart(14)} | ${median(a.roster)}`));
  console.log("summer | men kept: n, mean price change, mean ratio | new faces: n, mean price | left: n, mean price | pool size after");
  parts.forEach((p, i) => console.log(`${i + 1}      | ${p.stayN}, ${(sum(p.stayDelta) / p.stayN).toFixed(1)}, ${(sum(p.stayRatio) / p.stayN).toFixed(3)} | ${p.newN}, ${(sum(p.newPay) / p.newN || 0).toFixed(0)} | ${p.leftN}, ${(sum(p.leftPay) / p.leftN || 0).toFixed(0)} | ${median(acc[i + 1].pool)}`));
}
