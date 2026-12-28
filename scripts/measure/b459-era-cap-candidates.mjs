// B459 slice 1 (READ-ONLY): the salary distribution of every era, and candidate era-adjusted caps measured against it.
// Reads real freshly built seasons (the real builders, the contract rule on, the game's own playerSalary / teamPayroll). Nothing is written or tuned.
//
// A career plays CONSECUTIVE years, so the cap has to be a smooth function of the season year, not a different number picked per league.
// The clubs of a fresh league carry the 12 men of the historical roster; after one real summer they carry 15 (two draftees a year, none cut, see
// b459-payroll-summers.mjs), so the cap is judged on the 15-man payroll = opening payroll + 3 x ROOKIE_PRICE (measured: a draftee averages 81-83 on the rookie scale).
// Candidates: F0 the constant 2000 the game ships; F1 a cap that puts each year's MEDIAN 15-man club at TARGET x the cap (exact per year, the best a
// cap tied to this price estimate can do); F2 the same, but read off at decade anchors and interpolated linearly in between (what a season-year function would be).
// Usage: node scripts/measure/b459-era-cap-candidates.mjs [years=1980,1984,...,2020,2023] [target=1.05]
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
const DEFAULT_YEARS = [1980, 1984, 1988, 1992, 1996, 2000, 2004, 2008, 2012, 2016, 2020, 2023];
const YEARS = (process.argv[2] || DEFAULT_YEARS.join(",")).split(",").map(Number);
const TARGET = Number(process.argv[3] || 1.05);
const ROOKIE_PRICE = 83;
const { SEASON_SALARY_CAP: CAP0, SEASON_APRON: APRON0 } = market;
const q = (xs, p) => [...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.floor(p * xs.length))];
const round10 = (x) => Math.round(x / 10) * 10;

const measured = [];
for (const year of YEARS) {
  if (!PLAYERS.some((p) => p.season === year)) PLAYERS.push(...ROWS.filter((r) => r.season === year).map(seasonToCard));
  const real = Math.random;
  Math.random = seededStream(year);
  let st;
  try {
    const meta = historicalSeason(year).teams[0];
    st = createSeason({ userTeamId: meta.id, userTeamName: meta.name, userTeam: buildCpuTeamForYear(year, meta, new Set()), mode: "historical", year, seed: year });
    createLeagueCareer({ kind: "franchise", careerId: `b459-era-${year}`, season: st, contracts: true });
  } catch (error) {
    console.log(`${year}: cannot build (${String(error.message).slice(0, 70)})`);
    continue;
  } finally {
    Math.random = real;
  }
  const clubs = st.league.teamIds.map((id) => st.teams[id]);
  const payroll12 = clubs.map((t) => market.teamPayroll(t));
  const ranked = clubs.map((t) => t.players.map(market.playerSalary).sort((a, b) => b - a));
  const tier = (from, to) => q(ranked.flatMap((r) => r.slice(from, to)), 0.5);
  measured.push({
    year, clubs: clubs.length, payroll12, payroll15: payroll12.map((x) => x + 3 * ROOKIE_PRICE),
    star: tier(0, 2), starter: tier(2, 5), rotation: tier(5, 9), bench: tier(9, 12),
    perMan: q(ranked.flat(), 0.5), top: Math.max(...ranked.map((r) => r[0])),
  });
}

console.log(`opening distribution, in the game's unit; payroll = players + staff; "15-man" = opening + 3 x ${ROOKIE_PRICE} (the roster a club reaches after one summer)`);
console.log("year | clubs | payroll12 P10/P50/P90 | payroll15 P50 | median salary: star(top2) starter(3-5) rotation(6-9) bench(10-12) | richest man");
for (const m of measured) console.log(`${m.year} | ${String(m.clubs).padStart(5)} | ${[0.1, 0.5, 0.9].map((p) => String(q(m.payroll12, p)).padStart(4)).join(" ")} | ${String(q(m.payroll15, 0.5)).padStart(5)} | ${String(m.star).padStart(4)} ${String(m.starter).padStart(4)} ${String(m.rotation).padStart(4)} ${String(m.bench).padStart(4)} | ${m.top}`);

// F1: exact per year. F2: anchors every ten years (1980, 1990, ..., plus the last sampled year), each the MEAN of F1 over the sampled years within 4 years of it,
// linear in between. F3: one constant per era of the price formula itself (intangibles.playerPrice scales by era: before 1995 x0.85, from 2018 x1.06), each the mean of F1 in it.
const f1 = new Map(measured.map((m) => [m.year, round10(q(m.payroll15, 0.5) / TARGET)]));
const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
const lastYear = measured.at(-1).year;
const anchorYears = [...new Set([1980, 1990, 2000, 2010, 2020, lastYear].filter((y) => y <= lastYear))];
const anchorValue = new Map(anchorYears.map((y) => [y, round10(mean(measured.filter((m) => Math.abs(m.year - y) <= 4).map((m) => f1.get(m.year))))]));
const f2 = (year) => {
  const lo = anchorYears.filter((y) => y <= year).at(-1) ?? anchorYears[0];
  const hi = anchorYears.find((y) => y >= year) ?? anchorYears.at(-1);
  if (lo === hi) return anchorValue.get(lo);
  return round10(anchorValue.get(lo) + ((anchorValue.get(hi) - anchorValue.get(lo)) * (year - lo)) / (hi - lo));
};
const eraOf = (year) => (year < 1995 ? 0 : year < 2018 ? 1 : 2);
const eraValue = [0, 1, 2].map((e) => round10(mean(measured.filter((m) => eraOf(m.year) === e).map((m) => f1.get(m.year)))));
const f3 = (year) => eraValue[eraOf(year)];

console.log(`\ncandidate caps, judged on the 15-man payroll (target: the median club at ${TARGET} x cap; the apron is held at the ratio the game ships, ${(APRON0 / CAP0).toFixed(2)} x cap)`);
console.log("year | cap F0 F1 F2 F3 | median 15-man club / cap: F0 F1 F2 F3 | % clubs over the cap: F0 F2 F3 | % over the apron: F0 F2 F3 | % able to sign a median free agent (12-man, under the cap): F0 F2 F3");
const share = (xs, cap, f) => Math.round((100 * xs.filter((x) => f(x, cap)).length) / xs.length);
for (const m of measured) {
  const caps = [CAP0, f1.get(m.year), f2(m.year), f3(m.year)];
  const pick = (xs, f, which) => which.map((i) => `${share(xs, caps[i], f)}%`).join(" ");
  console.log([
    m.year, caps.join(" "), caps.map((c) => (q(m.payroll15, 0.5) / c).toFixed(2)).join(" "),
    pick(m.payroll15, (x, c) => x > c, [0, 2, 3]), pick(m.payroll15, (x, c) => x > c * 1.15, [0, 2, 3]), pick(m.payroll12, (x, c) => x < c, [0, 2, 3]),
  ].join(" | "));
}
const spread = (f) => { const r = measured.map((m) => q(m.payroll15, 0.5) / f(m.year)); return `${Math.min(...r).toFixed(2)}..${Math.max(...r).toFixed(2)}`; };
console.log(`\nspread of (median 15-man club / cap) across the sampled years: F0 ${spread(() => CAP0)}, F1 ${spread((y) => f1.get(y))}, F2 ${spread(f2)}, F3 ${spread(f3)}`);
console.log(`F2 anchors: ${anchorYears.map((y) => `${y}:${anchorValue.get(y)}`).join(", ")}`);
console.log(`F3 eras: <1995 ${eraValue[0]}, 1995-2017 ${eraValue[1]}, 2018+ ${eraValue[2]}`);
