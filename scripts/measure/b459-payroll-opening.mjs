// B459 audit, part 1 (READ-ONLY): how do the clubs of a freshly built league sit against the game's cap, era by era?
// Nothing is changed: it builds real seasons with the real builders (createSeason + the contract rule on) and reads payrolls with the game's own
// playerSalary / teamPayroll / SEASON_SALARY_CAP / SEASON_APRON / CPU_APRON_SLACK. No salary is assumed: the dataset has no real historical salaries at all
// (0 of 23,448 rows), every figure here is the game's own estimate (intangibles.playerPrice).
// Usage: node scripts/measure/b459-payroll-opening.mjs [years=1980,1990,1996,2004,2014,2023]
import { readFileSync } from "node:fs";
import { createMemoryStorage } from "../../tests/helpers/memoryStorage.js";
import { seededStream } from "../../js/core/seededRandom.js";

globalThis.localStorage = globalThis.localStorage || createMemoryStorage();
const { seasonToCard, PLAYERS } = await import("../../js/data/players.js");
const { buildCareerSpanIndex } = await import("../../js/data/careerArc.js");
const { createSeason, buildCpuTeamForYear } = await import("../../js/engine/season.js");
const { historicalSeason } = await import("../../js/data/historicalSeasons.js");
const { createLeagueCareer } = await import("../../js/modes/leagueCareer.js");
const market = await import("../../js/engine/seasonMarket.js");

const ROWS = JSON.parse(readFileSync(new URL("../../js/data/roster.json", import.meta.url), "utf8")).players;
buildCareerSpanIndex(ROWS);
const YEARS = (process.argv[2] || "1980,1990,1996,2004,2014,2023").split(",").map(Number);
const { SEASON_SALARY_CAP: CAP, SEASON_APRON: APRON, CPU_APRON_SLACK: SLACK } = market;
const q = (sorted, p) => sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))];
const pct = (x, n) => (n ? `${Math.round((100 * x) / n)}%` : "n/a");

console.log(`cap ${CAP}, apron ${APRON}, CPU hard line ${APRON + SLACK} (all in the game's own unit, the same for every era)`);
for (const year of YEARS) {
  if (!PLAYERS.some((p) => p.season === year)) PLAYERS.push(...ROWS.filter((r) => r.season === year).map(seasonToCard));
  let st;
  const real = Math.random;
  Math.random = seededStream(year);
  try {
    const meta = historicalSeason(year).teams[0];
    st = createSeason({ userTeamId: meta.id, userTeamName: meta.name, userTeam: buildCpuTeamForYear(year, meta, new Set()), mode: "historical", year, seed: year });
    createLeagueCareer({ kind: "franchise", careerId: `b459-${year}`, season: st, contracts: true });
  } catch (error) {
    console.log(`\n== ${year}: cannot build (${String(error.message).slice(0, 80)}) ==`);
    continue;
  } finally {
    Math.random = real;
  }
  const rows = st.league.teamIds.map((id) => {
    const team = st.teams[id];
    const salaries = team.players.map(market.playerSalary).sort((a, b) => b - a);
    const sum = salaries.reduce((s, x) => s + x, 0);
    return { id, n: salaries.length, players: sum, staff: market.teamPayroll(team) - sum, payroll: market.teamPayroll(team), top: salaries[0] ?? 0, top3: salaries.slice(0, 3).reduce((s, x) => s + x, 0) };
  });
  const pay = rows.map((r) => r.payroll).sort((a, b) => a - b);
  const all = st.league.teamIds.flatMap((id) => st.teams[id].players.map(market.playerSalary)).sort((a, b) => a - b);
  console.log(`\n== ${year}: ${rows.length} clubs, roster ${rows.map((r) => r.n).sort((a, b) => a - b)[Math.floor(rows.length / 2)]} (median) ==`);
  console.log(`payroll  min ${pay[0]} | p25 ${q(pay, 0.25)} | median ${q(pay, 0.5)} | p75 ${q(pay, 0.75)} | max ${pay.at(-1)}   (cap ${CAP})`);
  console.log(`clubs over the cap ${pct(pay.filter((x) => x > CAP).length, pay.length)}, over the apron ${pct(pay.filter((x) => x > APRON).length, pay.length)}, over the CPU hard line ${pct(pay.filter((x) => x > APRON + SLACK).length, pay.length)}; median payroll = ${(q(pay, 0.5) / CAP).toFixed(2)} x cap`);
  console.log(`a player: median ${q(all, 0.5)} | p90 ${q(all, 0.9)} | max ${all.at(-1)};  median club: players ${q(rows.map((r) => r.players).sort((a, b) => a - b), 0.5)} + staff ${q(rows.map((r) => r.staff).sort((a, b) => a - b), 0.5)};  top-3 men = ${Math.round((100 * rows.reduce((s, r) => s + r.top3, 0)) / rows.reduce((s, r) => s + r.payroll, 0))}% of payroll`);
  const mine = rows.find((r) => r.id === st.userTeamId);
  console.log(`user's club (${st.userTeamId}): payroll ${mine.payroll} (${(mine.payroll / CAP).toFixed(2)} x cap)`);
}
