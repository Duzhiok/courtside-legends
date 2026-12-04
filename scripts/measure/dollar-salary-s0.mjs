// B115(6) dollar salary / MLE / BAE S0: what would a dollar system cost,
// measured on the real ¤ system before any design decision is implemented.
// All on real code and real data — no production change, no new rules,
// only measurement. Real functions used directly (no replica):
// playerSalary / teamPayroll / payrollSummary / hydrateSeasonSalaries /
// staffSalary / formatSalary / SEASON_SALARY_CAP / SEASON_APRON
// (seasonMarket.js), playerPrice (intangibles.js), cardForRow / overall
// (players.js), rosterRows (rosters.js), leagueLayout (franchises.js),
// COACHES / ASSISTANTS (coaches.js). The player pool is passed explicitly
// (PLAYERS is empty in Node until loadPlayers() runs, which needs
// IndexedDB); rosters are the real roster.json rows per team/year, top 12
// by OVR, exactly mirroring buildCpuTeamForYear (season.js:364) —
// OVR desc, mpg desc, id asc as the deterministic tie-break.
//
//   (A) Real historical rosters: 5 seasons x every team, top-12 payrolls
//       vs the ¤2000 soft cap / ¤2300 apron — how many teams are over,
//       how much room exists. Players-only first (coach/asst are null in
//       this harness), then staff-adjusted with the real staff-salary
//       distribution, because a real season team always carries a coach
//       and an assistant (teamPayroll adds both).
//   (B) The $ mapping: ¤ salaries are derived from a $ league average
//       (LEAGUE_AVG_SALARY in intangibles.js, via p.market.salaryEst /
//       salaryMult), so a $ value per ¤ can be computed per tier — but the
//       +55 intercept in playerPrice means the rate is NOT constant across
//       tiers. MLE / BAE / TMLE / room figures are 2025-26 NBA numbers
//       (external context, Hoops Rumors league announcement 2025-06-30:
//       cap $154,647,000; NTMLE $14,104,000; TMLE $5,685,000; room
//       $8,781,000; BAE $5,134,000) mapped through the 2025 league
//       average ($12.5M, in-game table) — and the same mapping is shown
//       to break for old eras, because $ figures are modern while the
//       ¤ system is era-flat.
//   (C) Blast radius: grep inventory of every file/call site that reads
//       the cap constants or salary values (run inside this script, read
//       only), plus hot-path verification — the real payroll functions
//       are exercised on every measured roster and their invariants
//       asserted (space === cap - payroll, etc.).
//
// Determinism: no RNG, no wall clock, no Date.now anywhere in the
// measurement; every stream is sorted with a total order. Run twice,
// the checksum line must be byte-identical.
// Usage: node scripts/measure/dollar-salary-s0.mjs
import { execSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { cardForRow, overall } from "../../js/data/players.js";
import { playerPrice } from "../../js/data/intangibles.js";
import {
  SEASON_APRON,
  SEASON_SALARY_CAP,
  formatSalary,
  hydrateSeasonSalaries,
  payrollSummary,
  playerSalary,
  staffSalary,
} from "../../js/engine/seasonMarket.js";
import { leagueLayout } from "../../js/reborn/franchises.js";
import { rosterRows } from "../../js/reborn/rosters.js";
import { ASSISTANTS, COACHES } from "../../js/data/coaches.js";

const ROWS = JSON.parse(readFileSync(new URL("../../js/data/roster.json", import.meta.url), "utf8")).players;
const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const YEARS = [1990, 1996, 2000, 2010, 2020];
const AVG = { 1996: 2080000, 2025: 12500000 }; // p.market.leagueAvg, in-game LEAGUE_AVG_SALARY table
// 2025-26 NBA exception starting salaries — EXTERNAL context, not game facts.
const EXCEPTIONS = { NTMLE: 14104000, TMLE: 5685000, ROOM: 8781000, BAE: 5134000 };

const avg = (xs) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : 0);
const median = (xs) => {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
};
const pct = (xs, q) => {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(q * s.length))];
};
const share = (xs, pred) => (xs.length ? xs.filter(pred).length / xs.length : 0);
const f1 = (v) => (Math.round(v * 10) / 10).toFixed(1);
const pc = (v) => `${Math.round(v * 100)}%`;
// FNV-1a over the canonical results JSON (no wall clock inside).
function checksum(obj) {
  const s = JSON.stringify(obj);
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h;
}

const results = { years: {}, staff: {}, salaries: {}, mapping: {}, exceptions: {}, blast: {}, checks: 0 };
let checks = 0;

// ---- (A) real historical rosters: top-12 payrolls vs 2000/2300 ----
const allPayrolls = [];
const allCards = [];
for (const year of YEARS) {
  const teamIds = leagueLayout(year).teamIds;
  const teams = {};
  for (const id of teamIds) {
    const cards = rosterRows(ROWS, id, year)
      .map(cardForRow)
      .sort((a, b) => overall(b) - overall(a) || (Number(b.raw?.mpg) || Number(b.mpg) || 0) - (Number(a.raw?.mpg) || Number(a.mpg) || 0) || String(a.id).localeCompare(String(b.id)))
      .slice(0, 12);
    teams[id] = { players: cards, coach: null, assistant: null };
    allCards.push(...cards);
  }
  const st = { league: { teamIds }, teams };
  hydrateSeasonSalaries(st);
  const sums = teamIds.map((id) => payrollSummary(teams[id]));
  // Hot-path invariants, asserted on real code output.
  for (const s of sums) {
    if (s.space !== SEASON_SALARY_CAP - s.payroll) throw new Error("space invariant");
    if (s.apronRoom !== SEASON_APRON - s.payroll) throw new Error("apronRoom invariant");
    if (s.overCap !== s.payroll > SEASON_SALARY_CAP) throw new Error("overCap invariant");
    if (s.overApron !== s.payroll > SEASON_APRON) throw new Error("overApron invariant");
    if (s.payroll !== s.playersPay + s.coachPay + s.asstPay) throw new Error("payroll sum invariant");
    checks++;
  }
  const pays = sums.map((s) => s.payroll);
  allPayrolls.push(...pays);
  results.years[year] = {
    teams: teamIds.length,
    mean: Math.round(avg(pays)),
    median: Math.round(median(pays)),
    min: Math.min(...pays),
    max: Math.max(...pays),
    overCap: sums.filter((s) => s.overCap).length,
    overApron: sums.filter((s) => s.overApron).length,
    roomMedian: Math.round(median(sums.map((s) => s.space))),
    apronRoomMedian: Math.round(median(sums.map((s) => s.apronRoom))),
  };
  console.log(
    `${year}: ${teamIds.length} teams players-only payroll mean ¤${results.years[year].mean} median ¤${results.years[year].median} min ¤${results.years[year].min} max ¤${results.years[year].max} | over soft cap ${results.years[year].overCap}/${teamIds.length} (${pc(share(pays, (p) => p > SEASON_SALARY_CAP))}) over apron ${results.years[year].overApron}/${teamIds.length} (${pc(share(pays, (p) => p > SEASON_APRON))}) | room median ¤${results.years[year].roomMedian} apron-room median ¤${results.years[year].apronRoomMedian}`,
  );
}

// Staff pay: every coach / assistant in the data, through real staffSalary.
const coachPay = COACHES.map((c) => staffSalary(c));
const asstPay = ASSISTANTS.map((a) => staffSalary(a));
const staffMedian = Math.round(median(coachPay)) + Math.round(median(asstPay));
results.staff = {
  coaches: COACHES.length,
  coachMedian: Math.round(median(coachPay)),
  coachMin: Math.min(...coachPay),
  coachMax: Math.max(...coachPay),
  assistants: ASSISTANTS.length,
  asstMedian: Math.round(median(asstPay)),
  asstMin: Math.min(...asstPay),
  asstMax: Math.max(...asstPay),
  combinedMedian: staffMedian,
};
console.log(
  `staff: ${COACHES.length} coaches ¤${results.staff.coachMin}–¤${results.staff.coachMax} median ¤${results.staff.coachMedian}; ${ASSISTANTS.length} assistants ¤${results.staff.asstMin}–¤${results.staff.asstMax} median ¤${results.staff.asstMedian}; combined median +¤${staffMedian} on top of players-only payroll`,
);
const adj = allPayrolls.map((p) => p + staffMedian);
results.years.pooledStaffAdjusted = {
  teams: allPayrolls.length,
  overCap: adj.filter((p) => p > SEASON_SALARY_CAP).length,
  overApron: adj.filter((p) => p > SEASON_APRON).length,
};
console.log(
  `pooled ${allPayrolls.length} teams, staff-adjusted (+¤${staffMedian} median staff): over soft cap ${results.years.pooledStaffAdjusted.overCap} (${pc(share(adj, (p) => p > SEASON_SALARY_CAP))}) over apron ${results.years.pooledStaffAdjusted.overApron} (${pc(share(adj, (p) => p > SEASON_APRON))}) — vs players-only ${allPayrolls.filter((p) => p > SEASON_SALARY_CAP).length} over cap / ${allPayrolls.filter((p) => p > SEASON_APRON).length} over apron`,
);

// ---- (B1) ¤ salary distribution across all measured cards ----
const sals = allCards.map((c) => playerSalary(c));
const ovrs = allCards.map((c) => overall(c));
results.salaries = {
  n: sals.length,
  min: Math.min(...sals),
  p25: pct(sals, 0.25),
  median: Math.round(median(sals)),
  p75: pct(sals, 0.75),
  p90: pct(sals, 0.9),
  p99: pct(sals, 0.99),
  max: Math.max(...sals),
  le90min: sals.filter((s) => s <= 90).length,
  gt400: sals.filter((s) => s >= 400).length,
  topSalaryOvr: overall(allCards[sals.indexOf(Math.max(...sals))]),
};
console.log(
  `¤ salaries (n=${sals.length} cards): min ¤${results.salaries.min} p25 ¤${results.salaries.p25} median ¤${results.salaries.median} p75 ¤${results.salaries.p75} p90 ¤${results.salaries.p90} p99 ¤${results.salaries.p99} max ¤${results.salaries.max} (OVR ${results.salaries.topSalaryOvr}) | <=¤90 minimum-deal range: ${results.salaries.le90min} (${pc(share(sals, (s) => s <= 90))}) | >=¤400: ${results.salaries.gt400} (${pc(share(sals, (s) => s >= 400))})`,
);
// Rookie-scale anchor for comparison (real function not imported here would
// need a draft; the formula is quoted from leagueDraft.js:418-431).
console.log(`rookie scale (leagueDraft.js rookieContractForPick): #1 ¤190, #15 ¤120, #30 ¤45, 4 yrs`);

// ---- (B2) $ mapping: ¤ = 55 + 115*mult (+ovr adj), $ = leagueAvg * mult ----
// Base formula only (playerPrice, intangibles.js:1160): OVR/era/archetype
// adjustments move individual cards off it, so this is the anchor table,
// not a per-card quote.
const TIERS = [
  ["water_cooler/undrafted", 0.35],
  ["bench", 0.55],
  ["starter", 0.95],
  ["star", 1.55],
  ["allstar", 2.35],
  ["superstar/hof", 3.25],
  ["mult clamp", 4.8],
];
results.mapping.rows = TIERS.map(([tier, m]) => {
  const base = Math.round(55 + 115 * m);
  const usd25 = Math.round(AVG[2025] * m);
  const usd96 = Math.round(AVG[1996] * m);
  return { tier, mult: m, base, usd2025: usd25, perUnit2025: Math.round(usd25 / base), usd1996: usd96, perUnit1996: Math.round(usd96 / base) };
});
console.log("tier mult -> base ¤ | 2025 $ (avg $12.5M) $/¤ | 1996 $ (avg $2.08M) $/¤");
for (const r of results.mapping.rows) {
  console.log(`  ${r.tier} ${r.mult}x -> ¤${r.base} | $${(r.usd2025 / 1e6).toFixed(2)}M ($${r.perUnit2025.toLocaleString("en-US")}/¤) | $${(r.usd1996 / 1e6).toFixed(2)}M ($${r.perUnit1996.toLocaleString("en-US")}/¤)`);
}
// Exceptions in ¤ at the 2025 anchor: m = $/12.5M, ¤ = 55 + 115*m.
results.exceptions = {};
for (const [name, usd] of Object.entries(EXCEPTIONS)) {
  const m25 = usd / AVG[2025];
  const inUnits25 = Math.round(55 + 115 * m25);
  const m96 = usd / AVG[1996];
  const inUnits96 = m96 > 4.8 ? null : Math.round(55 + 115 * m96);
  results.exceptions[name] = { usd, mult2025: Math.round(m25 * 1000) / 1000, units2025: inUnits25, mult1996: Math.round(m96 * 100) / 100, units1996: inUnits96 };
  console.log(
    `${name} $${(usd / 1e6).toFixed(3)}M -> 2025 anchor ${m25.toFixed(3)}x avg = ¤${inUnits25} | 1996 anchor ${m96.toFixed(2)}x avg = ${inUnits96 == null ? `¤— (mult ${m96.toFixed(2)} > 4.8 clamp, unmappable)` : `¤${inUnits96}`}`,
  );
}
// What does an exception buy? OVR of cards affordable at that ¤ in the pool.
for (const name of ["NTMLE", "BAE"]) {
  const cap = results.exceptions[name].units2025;
  const afford = allCards.filter((c) => playerSalary(c) <= cap);
  const aOvrs = afford.map((c) => overall(c));
  results.exceptions[name].affordable = afford.length;
  results.exceptions[name].affordableOvrMedian = Math.round(median(aOvrs));
  results.exceptions[name].affordableOvrMax = Math.max(...aOvrs);
  console.log(
    `${name} ¤${cap} buys ${afford.length}/${allCards.length} pool cards (${pc(afford.length / allCards.length)}), OVR median ${results.exceptions[name].affordableOvrMedian} max ${results.exceptions[name].affordableOvrMax}`,
  );
}
// How often could a team use one? Teams over the soft cap (the ones that
// need an exception — under-cap teams have room) whose apron room fits it.
const mle = results.exceptions.NTMLE.units2025;
const bae = results.exceptions.BAE.units2025;
const overCapAdj = adj.filter((p) => p > SEASON_SALARY_CAP);
results.exceptions.usage = {
  overCapTeams: overCapAdj.length,
  mleFits: overCapAdj.filter((p) => SEASON_APRON - p >= mle).length,
  baeFits: overCapAdj.filter((p) => SEASON_APRON - p >= bae).length,
};
console.log(
  `exception usage (staff-adjusted payrolls): ${overCapAdj.length} teams over soft cap; MLE ¤${mle} fits under apron for ${results.exceptions.usage.mleFits} (${pc(results.exceptions.usage.mleFits / Math.max(1, overCapAdj.length))} of over-cap teams); BAE ¤${bae} fits for ${results.exceptions.usage.baeFits} (${pc(results.exceptions.usage.baeFits / Math.max(1, overCapAdj.length))})`,
);
// Minimum-deal rule today: over soft cap, only <¤90 (seasonMarket.js:485).
const minFits = overCapAdj.filter((p) => SEASON_APRON - p >= 90).length;
console.log(`today's minimum-deal rule (<¤90) fits under apron for ${minFits}/${overCapAdj.length} over-cap teams`);

// ---- (C) blast radius: grep inventory (read-only) + hot-path proof ----
const PATTERNS = [
  ["SEASON_SALARY_CAP", "SEASON_SALARY_CAP"],
  ["SEASON_APRON", "SEASON_APRON"],
  ["CPU_APRON_SLACK", "CPU_APRON_SLACK"],
  ["playerSalary(", "playerSalary"],
  ["teamPayroll(", "teamPayroll"],
  ["payrollSummary(", "payrollSummary"],
  ["staffSalary(", "staffSalary"],
  ["formatSalary(", "formatSalary"],
  ["salaryLine(", "salaryLine"],
  ["playerPrice(", "playerPrice"],
  ["salaryEst", "salaryEst"],
  ["salaryMult", "salaryMult"],
  [".salary field", "\\.salary\\b"],
  ["contract.salary", "contract\\.salary"],
  ["rookieContractForPick", "rookieContractForPick"],
  ["computeRenewalSalary", "computeRenewalSalary"],
  ["¤ literal", "¤"],
];
results.blast = {};
for (const [label, pat] of PATTERNS) {
  let out = "";
  try {
    out = execSync(`grep -rn --include='*.js' -e '${pat}' js/ | grep -v '^js/data/photos' | grep -v '^js/data/photoCredits' | grep -v '^js/vendor'`, { cwd: ROOT, encoding: "utf8" });
  } catch (_) {
    out = ""; // grep exits 1 on no match
  }
  const lines = out.trim() ? out.trim().split("\n") : [];
  const files = [...new Set(lines.map((l) => l.split(":")[0]))];
  results.blast[label] = { sites: lines.length, files: files.length, fileList: files.sort() };
  console.log(`blast ${label}: ${lines.length} sites in ${files.length} files (${files.sort().join(", ") || "—"})`);
}
results.checks = checks;
console.log(`hot-path checks (payrollSummary invariants over every measured roster): ${checks}/${checks} passed`);
console.log(`formatSalary sanity: ${formatSalary(1234)} / ${formatSalary(90)}`);
console.log(`checksum: ${checksum(results)}`);
