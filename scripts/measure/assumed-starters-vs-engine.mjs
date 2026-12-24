// B240 AC-QA: is the five the scouting panel assumes (opponentScouting.assumedStarters) the five GameSim really starts?
// Read-only. A CPU club has no saved five, so the panel assumes its healthy top five by overall; this compares that
// SET (and the order) with the opening onCourt of a real GameSim built from the same club.
//   1. Product path: real My Team seasons (buildMyTeamSeason) per league tier, every CPU club.
//   2. Every real historical team-season in roster.json with >= 8 players, by era.
// Math.random is seeded per season, so a rerun prints the same numbers.
// Tried and rejected: ranking by the overall() of the per-game copy AFTER applySkillAttributeBoosts gave identical
// counts, so the +-1 swaps of a 5th/6th man are not (only) the skill boosts. Not worth copying the engine's pipeline.
// Usage: node scripts/measure/assumed-starters-vs-engine.mjs [seasonsPerTier=30]
import { readFileSync } from "node:fs";
import { createMemoryStorage } from "../../tests/helpers/memoryStorage.js";
import { seededStream } from "../../js/core/seededRandom.js";

globalThis.localStorage = globalThis.localStorage || createMemoryStorage();
const { PLAYERS, overall, seasonToCard } = await import("../../js/data/players.js");
const { buildCareerSpanIndex } = await import("../../js/data/careerArc.js");
const { autoLineup } = await import("../../js/myteam/lineup.js");
const { buildMyTeamSeason } = await import("../../js/myteam/mySeason.js");
const { liveTeam } = await import("../../js/engine/season.js");
const { GameSim } = await import("../../js/engine/sim.js");
const { assumedStarters } = await import("../../js/myteam/opponentScouting.js");
const { TIER_ORDER } = await import("../../js/engine/leagueTier.js");

const ROWS = JSON.parse(readFileSync(new URL("../../js/data/roster.json", import.meta.url), "utf8")).players;
buildCareerSpanIndex(ROWS);
PLAYERS.push(...ROWS.map(seasonToCard));

const SEASONS = Number(process.argv[2] || 30);
const quiet = { injuries: false, onEvent: () => {}, onTick: () => {}, onEnd: () => {} };
const ids = (players) => players.map((p) => p.id);
const sameSet = (a, b) => a.length === 5 && [...a].sort().join() === [...b].sort().join();
const pct = (x, n) => `${((100 * x) / n).toFixed(2)}%`;
const fresh = () => ({ n: 0, set: 0, order: 0, miss: [] });
const line = (label, t) => `${label.padEnd(14)} n=${String(t.n).padStart(4)}  same set ${String(t.set).padStart(4)}/${t.n} = ${pct(t.set, t.n).padStart(7)}   same order ${String(t.order).padStart(4)}/${t.n} = ${pct(t.order, t.n).padStart(7)}`;
// What kind of miss is it? "front four" = the assumed top four all start; "gap" = the largest overall difference between a
// player the panel assumed but the engine did not start and one the engine started but the panel did not assume.
const missNote = (t) => (t.miss.length ? `   ${t.miss.length} misses: front four identical in ${t.miss.filter((m) => m.front4).length}, swapped players within 1 overall in ${t.miss.filter((m) => m.gap <= 1).length}, largest gap ${Math.max(...t.miss.map((m) => m.gap))}` : "   0 misses");
function compare(assumed, engine, pool, t) {
  const a = ids(assumed); const e = ids(engine);
  t.n += 1;
  if (a.join() === e.join()) t.order += 1;
  if (sameSet(a, e)) { t.set += 1; return; }
  const ovr = new Map(pool.map((p) => [p.id, overall(p)]));
  const notStarted = a.filter((id) => !e.includes(id)).map((id) => ovr.get(id));
  const unassumed = e.filter((id) => !a.includes(id)).map((id) => ovr.get(id));
  t.miss.push({ front4: a.slice(0, 4).every((id) => e.includes(id)), gap: Math.max(...notStarted.flatMap((x) => unassumed.map((y) => Math.abs(x - y)))) });
}

// ---- 1. the product path ---------------------------------------------------------------------------------------------
const STARS = ["curryst01", "jordami01", "jamesle01", "duncati01", "onealsh01", "bryanko01", "johnsma02", "birdla01", "olajuha01", "garneke01"];
const peak = (bref) => PLAYERS.filter((p) => p.bref === bref).sort((x, y) => overall(y) - overall(x))[0];
const account = () => { const a = { id: "acc-a", name: "Zed", playerIds: STARS.map((b) => peak(b).id), cardMods: {}, gold: 5, tacticId: "balanced" }; a.myTeamLineup = autoLineup(a); return a; };

console.log(`== real My Team seasons: ${SEASONS} seasons per league tier, every CPU club vs the engine's opening five ==`);
for (const tier of TIER_ORDER) {
  const t = fresh(); let savedFive = 0; const misses = [];
  for (let seed = 1; seed <= SEASONS; seed++) {
    const real = Math.random; Math.random = seededStream(`assumed-${tier}-${seed}`);
    let st;
    try { st = buildMyTeamSeason(account(), { variant: "quick", seed, leagueTier: tier }).season; } finally { Math.random = real; }
    for (const id of Object.keys(st.teams)) {
      if (id === st.userTeamId) continue;
      const club = liveTeam(st, id);
      if ((st.teams[id].starterIds || []).length) savedFive += 1;
      const assumed = assumedStarters(club.players, st.teams[id].starterIds);
      const sim = new GameSim({ home: liveTeam(st, st.userTeamId), away: liveTeam(st, id), youSide: "home", ...quiet });
      const engine = sim.away.onCourt;
      const before = t.miss.length;
      compare(assumed, engine, club.players, t);
      if (t.miss.length > before && misses.length < 2) {
        misses.push(`${id}: assumed ${assumed.map((p) => `${p.name} ${overall(p)}`).join(", ")} | engine ${engine.map((p) => `${p.name} ${overall(p)}`).join(", ")}`);
      }
    }
  }
  console.log(line(tier, t) + `   (clubs with a saved five: ${savedFive})` + missNote(t));
  for (const m of misses) console.log(`   miss ${m}`);
}

// ---- 2. every real historical team-season ----------------------------------------------------------------------------
const groups = new Map();
for (const r of ROWS) { const k = `${r.team}|${r.season}`; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(r); }
const away = (groups.get("LAL|2000") || []).map(seasonToCard);
const era = (y) => (y < 1980 ? "1951-79" : y < 1996 ? "1980-95" : y < 2010 ? "1996-2009" : "2010-25");
const byEra = {}; const all = fresh();
for (const [k, rows] of groups) {
  if (rows.length < 8) continue;
  const season = Number(k.split("|")[1]);
  const players = rows.map(seasonToCard);
  const sim = new GameSim({ home: { name: k, players: rows.map(seasonToCard) }, away: { name: "FIX", players: away.map((p) => ({ ...p })) }, youSide: "home", ...quiet });
  const assumed = assumedStarters(players);
  const engine = sim.home.onCourt;
  compare(assumed, engine, players, all);
  compare(assumed, engine, players, (byEra[era(season)] ||= fresh()));
}
console.log("\n== every real historical team-season (>= 8 players) vs the engine's opening five ==");
for (const e of ["1951-79", "1980-95", "1996-2009", "2010-25"]) console.log(line(e, byEra[e]) + missNote(byEra[e]));
console.log(line("all", all) + missNote(all));
