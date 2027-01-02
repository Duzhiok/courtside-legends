// B459 audit, part 2 (READ-ONLY): what do payrolls do over real summers?
// A real season is played to the end (every regular-season game, then the playoffs), then the league's own summer runs three times
// (prepareCareerOffseason -> the draft, the best prospect each time -> completeCareerOffseason, i.e. growth, renewals under the contract rule, the pool).
// After each summer every club's payroll is split by man (matched by bref): those who stayed (and what the renewal rule did to their price),
// rookies/new faces (draft, anything else) and men who left. Nothing is tuned or written back: it only reads.
// Math.random is seeded per (year, seed), so a rerun prints the same numbers.
// Usage: node scripts/measure/b459-payroll-summers.mjs [seedsPerEra=2] [summers=3] [years=1996,2004,2014] [firstSeed=0] [window]
// Also reads, per moment: payroll percentiles, the free-agent pool (size, best man), clubs with a thin roster, and the spread of club strength (mean OVR of the top 8).
import { readFileSync } from "node:fs";
import { createMemoryStorage } from "../../tests/helpers/memoryStorage.js";
import { seededStream } from "../../js/core/seededRandom.js";

globalThis.localStorage = globalThis.localStorage || createMemoryStorage();
const { seasonToCard, PLAYERS, overall } = await import("../../js/data/players.js");
const { buildCareerSpanIndex } = await import("../../js/data/careerArc.js");
const { createSeason, buildCpuTeamForYear, simScheduledGame, startPlayoffs, simAllPlayoffs } = await import("../../js/engine/season.js");
const { historicalSeason } = await import("../../js/data/historicalSeasons.js");
const { createLeagueCareer, prepareCareerOffseason, completeCareerOffseason, makeCareerDraftPick } = await import("../../js/modes/leagueCareer.js");
const { resolveFreeAgency } = await import("../../js/modes/careerFreeAgency.js");
const market = await import("../../js/engine/seasonMarket.js");
const { salaryLimits } = await import("../../js/engine/salaryRules.js");

const ROWS = JSON.parse(readFileSync(new URL("../../js/data/roster.json", import.meta.url), "utf8")).players;
buildCareerSpanIndex(ROWS);
const SEEDS = Number(process.argv[2] || 2);
const SUMMERS = Number(process.argv[3] || 3);
const YEARS = (process.argv[4] || "1996,2004,2014").split(",").map(Number);
const FIRST_SEED = Number(process.argv[5] || 0);
// "window" as the 6th argument also settles the free-agent window after each summer (the real resolveFreeAgency, no user offers) and reads the state after it.
const WINDOW = process.argv[6] === "window";
const SHOW = new Set([0, 1, 2, 3, 5, 10, 15, 20]);
const sd = (xs) => { const m = xs.reduce((a, b) => a + b, 0) / xs.length; return Math.sqrt(xs.reduce((a, b) => a + (b - m) ** 2, 0) / xs.length); };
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
  strength: st.teams[id].players.map(overall).sort((a, b) => b - a).slice(0, 8).reduce((a, b) => a + b, 0) / 8,
}]));

for (const year of YEARS) {
  if (!PLAYERS.some((p) => p.season === year)) PLAYERS.push(...ROWS.filter((r) => r.season === year).map(seasonToCard));
  const acc = Array.from({ length: SUMMERS + 1 }, () => ({ pay: [], over: 0, apron: 0, hard: 0, clubs: 0, roster: [], pool: [], best: [], thin: 0, str: [], signed: [], unsigned: [] }));
  // bumps: per club, the sum of the raises of the men it kept whose price moved (a renewal), in units of the LEAGUE'S own hard cap; jumps: each such raise in the same unit.
  const bumps = []; const jumps = []; let apronOf = 0;
  // draft: per club, what the draft did to the payroll the moment the rookies sign (the expiring men are still on the books then), against the league's hard cap.
  const draft = { cost: [], before: 0, crossed: 0, after: 0, clubs: 0, waived: 0 };
  const parts = Array.from({ length: SUMMERS }, () => ({ stayDelta: [], stayRatio: [], stayN: 0, newPay: [], newN: 0, leftPay: [], leftN: 0 }));
  for (let s = FIRST_SEED; s < FIRST_SEED + SEEDS; s += 1) {
    const real = Math.random;
    Math.random = seededStream(year * 100 + s);
    try {
      const meta = historicalSeason(year).teams[0];
      const st = createSeason({ userTeamId: meta.id, userTeamName: meta.name, userTeam: buildCpuTeamForYear(year, meta, new Set()), mode: "historical", year, seed: year * 100 + s });
      let career = createLeagueCareer({ kind: "franchise", careerId: `b459-${year}-${s}`, season: st, contracts: true });
      let before = snapshot(career.season);
      // Every club is read against the limits of the season it is in (salaryLimits: the era cap for a franchise career), and the payroll is stored in
      // units of the SHIPPED cap (payroll x 2000 / the season's own cap), so "x cap", "over cap", "over apron" and "over hard" mean the same thing in 1996 and
      // 2023 and the tables line up with the fixed-cap baseline. (Before this, the columns were read against the fixed 2000/2300/2350 whatever the season.)
      const record = (index, snap, season) => {
        const own = salaryLimits(season);
        for (const club of Object.values(snap)) {
          const a = acc[index];
          a.pay.push((club.payroll * CAP) / own.cap); a.clubs += 1; a.roster.push(club.roster); a.str.push(club.strength);
          if (club.roster < 13) a.thin += 1;
          if (club.payroll > own.cap) a.over += 1;
          if (club.payroll > own.apron) a.apron += 1;
          if (club.payroll > own.cpuLine) a.hard += 1;
        }
      };
      record(0, before, career.season);
      for (let n = 1; n <= SUMMERS; n += 1) {
        playWholeSeason(career);
        const prepared = prepareCareerOffseason(career);
        const drafted = finishDraft(prepared);
        const hard = salaryLimits(drafted.season).apron;
        for (const id of drafted.season.league.teamIds) {
          const pre = market.teamPayroll(career.season.teams[id]);
          const post = market.teamPayroll(drafted.season.teams[id]);
          draft.clubs += 1; draft.cost.push((post - pre) / hard);
          if (pre > hard) draft.before += 1; else if (post > hard) draft.crossed += 1;
          if (post > hard) draft.after += 1;
        }
        career = completeCareerOffseason(drafted).career;
        if (WINDOW) {
          const before = career.season.freeAgents?.length ?? 0;
          career = resolveFreeAgency(career);
          const results = career.management.freeAgency?.results ?? [];
          acc[n].signed.push(results.filter((r) => r.outcome === "club").length);
          acc[n].unsigned.push(before - results.filter((r) => r.outcome === "club").length);
        }
        const after = snapshot(career.season);
        record(n, after, career.season);
        acc[n].pool.push(career.season.freeAgents?.length ?? 0);
        acc[n].best.push(Math.max(0, ...(career.season.freeAgents ?? []).map(overall)));
        apronOf = salaryLimits(career.season).apron;
        for (const id of Object.keys(after)) {
          const was = before[id]?.men ?? {};
          const now = after[id].men;
          let bump = 0;
          for (const [bref, salary] of Object.entries(now)) if (bref in was && salary !== was[bref]) { jumps.push(salary - was[bref]); if (salary > was[bref]) bump += salary - was[bref]; }
          bumps.push(bump);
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
  console.log("moment         | clubs | payroll P10/P25/P50/P75/P90/P95 (x cap)          | over cap | over apron | over hard | thin(<13) | strength sd | pool, best OVR" + (WINDOW ? " | window: signed, left unsigned (median)" : ""));
  const qs = (xs, p) => [...xs].sort((x, y) => x - y)[Math.min(xs.length - 1, Math.floor(p * xs.length))];
  acc.forEach((a, i) => { if (!SHOW.has(i)) return; console.log(`${(i === 0 ? "opening" : `after summer ${i}`).padEnd(14)} | ${String(a.clubs).padStart(5)} | ${[0.1, 0.25, 0.5, 0.75, 0.9, 0.95].map((p) => (qs(a.pay, p) / CAP).toFixed(2)).join(" ")} | ${pct(a.over, a.clubs).padStart(8)} | ${pct(a.apron, a.clubs).padStart(10)} | ${pct(a.hard, a.clubs).padStart(9)} | ${pct(a.thin, a.clubs).padStart(9)} | ${sd(a.str).toFixed(2).padStart(11)} | ${i ? `${median(a.pool)}, ${median(a.best)}` : "-"}${WINDOW && i ? ` | ${median(a.signed)}, ${median(a.unsigned)}` : ""}`); });
  console.log("summer | men kept: n, mean price change, mean ratio | new faces: n, mean price | left: n, mean price | pool size after");
  const q = (xs, f) => (qs(xs, f) / apronOf).toFixed(3);
  console.log(`renewal bump (league hard cap ${apronOf}; a renewal = a kept man whose price moved): ${jumps.length} renewals, ${bumps.length} club-summers`);
  console.log(`  club bump  x hard cap P50/P75/P90/P99/max: ${[0.5, 0.75, 0.9, 0.99, 1].map((f) => q(bumps, f)).join(" ")} | clubs whose bump > 2% / 5% / 10% of the hard cap: ${[0.02, 0.05, 0.1].map((f) => pct(bumps.filter((b) => b > f * apronOf).length, bumps.length)).join(" / ")}`);
  console.log(`  one man's raise x hard cap P50/P90/P99/max: ${[0.5, 0.9, 0.99, 1].map((f) => q(jumps, f)).join(" ")} (negative = price cut)`);
  console.log(`draft (payroll the moment the rookies sign, hard cap ${apronOf}): ${draft.clubs} club-drafts | what it adds, x hard cap P10/P50/P90/max: ${[0.1, 0.5, 0.9, 1].map((f) => (qs(draft.cost, f)).toFixed(3)).join(" ")} | over the hard cap already before it ${pct(draft.before, draft.clubs)}, pushed over BY it ${pct(draft.crossed, draft.clubs)}, over after ${pct(draft.after, draft.clubs)}`);
  parts.forEach((p, i) => SHOW.has(i + 1) && console.log(`${i + 1}      | ${p.stayN}, ${(sum(p.stayDelta) / p.stayN).toFixed(1)}, ${(sum(p.stayRatio) / p.stayN).toFixed(3)} | ${p.newN}, ${(sum(p.newPay) / p.newN || 0).toFixed(0)} | ${p.leftN}, ${(sum(p.leftPay) / p.leftN || 0).toFixed(0)} | ${median(acc[i + 1].pool)}`));
}
