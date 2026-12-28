// B400-FA1 calibration: on real simulated leagues, how does a free agent choose, and what does the user's offer change?
// Read-only. Each real season is played half-way (a record and a roster that mean something). The men who come to market are the kind who really do
// (the game's pool is replacement level in the older eras, see the audit): eight rotation men (3rd-7th best on their club) stand in for men who
// walked, their old club never bids, and every other club takes a turn as "the user" (so every record, roster and payroll is tried). The user's club
// offers at the asking price and at +10% / +30% for the length he wants, and the same functions the game uses (cpuOffers, makeOffer, decide) answer.
// Math.random is seeded per season, so a rerun prints the same numbers.
// Usage: node scripts/measure/fa1-competition.mjs [seedsPerEra=2] [gamesPerClub=41]
import { readFileSync } from "node:fs";
import { createMemoryStorage } from "../../tests/helpers/memoryStorage.js";
import { seededStream } from "../../js/core/seededRandom.js";

globalThis.localStorage = globalThis.localStorage || createMemoryStorage();
const { seasonToCard, PLAYERS, overall } = await import("../../js/data/players.js");
const { buildCareerSpanIndex } = await import("../../js/data/careerArc.js");
const { createSeason, buildCpuTeamForYear, simScheduledGame } = await import("../../js/engine/season.js");
const { historicalSeason } = await import("../../js/data/historicalSeasons.js");
const { playerNeeds } = await import("../../js/engine/playerNeeds.js");
const fa = await import("../../js/career/freeAgency.js");

const ROWS = JSON.parse(readFileSync(new URL("../../js/data/roster.json", import.meta.url), "utf8")).players;
buildCareerSpanIndex(ROWS);
const SEEDS = Number(process.argv[2] || 2);
const GAMES = Number(process.argv[3] || 41);
const pct = (x, n) => (n ? `${((100 * x) / n).toFixed(0)}%` : "n/a");
const LEVELS = [["ask", 1.0], ["+10%", 1.1], ["+30%", 1.3]];
const NEEDS = ["championship", "financial", "role", "other"];

const tally = () => ({ n: 0, won: 0 });
for (const year of [1996, 2004, 2014]) {
  if (!PLAYERS.some((p) => p.season === year)) PLAYERS.push(...ROWS.filter((r) => r.season === year).map(seasonToCard));
  const interested = []; // CPU bidders per man
  const unsignedAll = tally();
  const byLevel = Object.fromEntries(LEVELS.map(([k]) => [k, tally()]));
  const byTier = {}; // user's club tier -> level -> tally
  const byNeed = {};
  for (const [k] of LEVELS) for (const need of NEEDS) byNeed[`${need}|${k}`] = tally();
  for (const tier of ["top", "mid", "bottom"]) byTier[tier] = Object.fromEntries(LEVELS.map(([k]) => [k, tally()]));
  let leans = { you: 0, rival: 0, close: 0, none: 0 };
  const scores = { cpuBest: [], mineAsk: { top: [], mid: [], bottom: [] }, margin: [] };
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
      const pick = seededStream(year * 7 + s);
      const pool = [];
      for (const id of st.league.teamIds) {
        const rotation = [...st.teams[id].players].sort((a, b) => overall(b) - overall(a)).slice(2, 7);
        if (rotation.length) pool.push({ card: rotation[Math.floor(pick() * rotation.length)], origin: id });
      }
      pool.sort(() => pick() - 0.5);
      pool.length = Math.min(pool.length, 8); // a summer has a handful of such men (scripts/measure/contracts-leavers-by-era.mjs)
      const records = fa.winPcts(st.standings);
      const order = Object.keys(records).sort((a, b) => records[b] - records[a]);
      const tierOf = (id) => (order.indexOf(id) < order.length / 3 ? "top" : order.indexOf(id) < (2 * order.length) / 3 ? "mid" : "bottom");
      for (const { card, origin } of pool) {
        const rivals = fa.cpuOffers(st, card, { records, taken: new Set([origin]), seed: `${year}${s}` });
        interested.push(rivals.length);
        const focus = playerNeeds(card, { overall: overall(card) }).focus;
        const need = focus.includes("championship") ? "championship" : focus.includes("financial") ? "financial" : focus.includes("roleAmbition") || focus.includes("development") ? "role" : "other";
        for (const userId of st.league.teamIds) {
          if (userId === origin) continue;
          st.userTeamId = userId;
          const bidders = fa.cpuOffers(st, card, { records, taken: new Set([origin]), seed: `${year}${s}` });
          const ask = fa.askOf(card);
          for (const [label, mult] of LEVELS) {
            const cannot = fa.capRefusal(st.teams[userId], Math.round(ask.salary * mult));
            if (cannot) continue;
            const mine = fa.makeOffer({ card, teamId: userId, team: st.teams[userId], winPct: records[userId], salary: Math.round(ask.salary * mult), years: ask.years, trust: 0.5 });
            mine.score = fa.scoreOffer(card, mine, `${year}${s}`);
            const d = fa.decide(card, [...bidders, mine]);
            const won = d.winner?.teamId === userId;
            byLevel[label].n += 1; byLevel[label].won += won ? 1 : 0;
            byTier[tierOf(userId)][label].n += 1; byTier[tierOf(userId)][label].won += won ? 1 : 0;
            byNeed[`${need}|${label}`].n += 1; byNeed[`${need}|${label}`].won += won ? 1 : 0;
            if (label === "ask") {
              scores.mineAsk[tierOf(userId)].push(mine.score);
              if (bidders[0]) scores.cpuBest.push(bidders[0].score);
              if (d.ranked.length > 1) scores.margin.push(d.ranked[0].score - d.ranked[1].score);
              unsignedAll.n += 1; unsignedAll.won += d.winner ? 0 : 1;
              const youAtTop = d.winner?.teamId === userId || d.second?.teamId === userId; // same rule as the panel (careerFreeAgency.js manView)
              leans[!d.winner ? "none" : youAtTop && d.margin <= fa.FA_TUNING.close ? "close" : won ? "you" : "rival"] += 1;
            }
          }
        }
      }
    } finally { Math.random = real; }
  }
  const mean = interested.reduce((a, b) => a + b, 0) / interested.length;
  console.log(`\n${year}: ${interested.length} men to market | CPU clubs that would bid per man: mean ${mean.toFixed(2)} (0 bidders: ${pct(interested.filter((n) => n === 0).length, interested.length)})`);
  console.log(`  user wins the man, by offer: ${LEVELS.map(([k]) => `${k} ${pct(byLevel[k].won, byLevel[k].n)}`).join(" | ")}   (n=${byLevel.ask.n} club-man pairs at ask)`);
  for (const tier of ["top", "mid", "bottom"]) console.log(`  by club record tier ${tier.padEnd(6)}: ${LEVELS.map(([k]) => `${k} ${pct(byTier[tier][k].won, byTier[tier][k].n)}`).join(" | ")}`);
  for (const need of NEEDS) console.log(`  by his focus ${need.padEnd(12)}: ${LEVELS.map(([k]) => `${k} ${pct(byNeed[`${need}|${k}`].won, byNeed[`${need}|${k}`].n)} (n=${byNeed[`${need}|${k}`].n})`).join(" | ")}`);
  const q = (a, f) => { const b = [...a].sort((x, y) => x - y); return b.length ? b[Math.min(b.length - 1, Math.floor(f * b.length))].toFixed(2) : "n/a"; };
  console.log(`  score p10/p50/p90: best CPU ${q(scores.cpuBest, 0.1)}/${q(scores.cpuBest, 0.5)}/${q(scores.cpuBest, 0.9)} | yours at ask: top ${q(scores.mineAsk.top, 0.5)}, mid ${q(scores.mineAsk.mid, 0.5)}, bottom ${q(scores.mineAsk.bottom, 0.1)}/${q(scores.mineAsk.bottom, 0.5)}/${q(scores.mineAsk.bottom, 0.9)} | winner-vs-runner-up margin p10/p50/p90 ${q(scores.margin, 0.1)}/${q(scores.margin, 0.5)}/${q(scores.margin, 0.9)}`);
  console.log(`  at ask he is left unsigned (best offer under the floor): ${pct(unsignedAll.won, unsignedAll.n)} | the panel would read: you ${pct(leans.you, unsignedAll.n)}, rival ${pct(leans.rival, unsignedAll.n)}, too close ${pct(leans.close, unsignedAll.n)}, none ${pct(leans.none, unsignedAll.n)}`);
}
