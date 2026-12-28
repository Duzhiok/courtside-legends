// B459 audit, part 3 (READ-ONLY probe, works on clones): does the game's trade rule treat a user club that starts over the hard line the way it treats a CPU club?
// The CPU rule (cpuCapBlocksTrade) only blocks a trade that RAISES the club's payroll and leaves it over the line. The user's rule in executeTrade is
// `payroll after > SEASON_APRON` with no direction. So a user club over the line is shut out of every trade, even one that cuts its payroll.
// Usage: node scripts/measure/b459-user-trade-probe.mjs [year=2004]
import { readFileSync } from "node:fs";
import { createMemoryStorage } from "../../tests/helpers/memoryStorage.js";
import { seededStream } from "../../js/core/seededRandom.js";

globalThis.localStorage = globalThis.localStorage || createMemoryStorage();
const { seasonToCard, PLAYERS, overall } = await import("../../js/data/players.js");
const { buildCareerSpanIndex } = await import("../../js/data/careerArc.js");
const { createSeason, buildCpuTeamForYear } = await import("../../js/engine/season.js");
const { historicalSeason } = await import("../../js/data/historicalSeasons.js");
const market = await import("../../js/engine/seasonMarket.js");

const ROWS = JSON.parse(readFileSync(new URL("../../js/data/roster.json", import.meta.url), "utf8")).players;
buildCareerSpanIndex(ROWS);
const year = Number(process.argv[2] || 2004);
if (!PLAYERS.some((p) => p.season === year)) PLAYERS.push(...ROWS.filter((r) => r.season === year).map(seasonToCard));
const real = Math.random;
Math.random = seededStream(year);
const meta = historicalSeason(year).teams[0];
const st = createSeason({ userTeamId: meta.id, userTeamName: meta.name, userTeam: buildCpuTeamForYear(year, meta, new Set()), mode: "historical", year, seed: year });
Math.random = real;
console.log(`${year}: user club ${st.userTeamId}, phase ${st.phase}, payroll ${market.teamPayroll(st.teams[st.userTeamId])} (apron ${market.SEASON_APRON})`);

/** The same swap on a clone: the user's `give` man for the CPU club's `want` man, with the user's payroll set to `userPayroll` by an inert padding salary. */
function tryTrade(userPayroll, label) {
  const copy = structuredClone(st);
  const you = copy.teams[copy.userTeamId];
  const give = [...you.players].sort((a, b) => market.playerSalary(b) - market.playerSalary(a))[1];
  // a CPU club that can absorb the difference, and a cheaper man there who is no better than the man given
  const clubs = copy.league.teamIds.filter((id) => id !== copy.userTeamId).sort((a, b) => market.teamPayroll(copy.teams[a]) - market.teamPayroll(copy.teams[b]));
  const cpuId = clubs[0];
  const want = [...copy.teams[cpuId].players].filter((p) => market.playerSalary(p) < market.playerSalary(give) - 40 && overall(p) <= overall(give)).sort((a, b) => overall(b) - overall(a))[0];
  if (!want) return console.log(`${label}: no cheaper man to ask for`);
  // pad the user's payroll to the wanted level by raising one man's salary on the clone (clone only)
  const gap = userPayroll - market.teamPayroll(you);
  you.players.find((p) => p.id !== give.id).salary = market.playerSalary(you.players.find((p) => p.id !== give.id)) + gap;
  const before = market.teamPayroll(you);
  const result = market.executeTrade(copy, { giveIds: [give.id], wantIds: [want.id], cpuTeamId: cpuId, lang: "en" });
  const cut = market.playerSalary(give) - market.playerSalary(want);
  console.log(`${label}: payroll ${before} -> would be ${before - cut} (a CUT of ${cut}); result: ${result.ok ? "ACCEPTED" : `REFUSED: ${result.reason}`}`);
}
tryTrade(2436, "user club over the apron");
tryTrade(2290, "user club under the apron (control)");
