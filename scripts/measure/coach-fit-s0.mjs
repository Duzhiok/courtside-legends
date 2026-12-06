// Coach fit (B210 follow-up): does a coach's PERSONALITY help on the squads it suits and hurt on the ones it does not, without any personality winning everywhere?
// For each squad type (lib/fitSquads.mjs) and each coach, the SAME coach plays the same seeded real opponents twice, once with his personality and once without (a copy under
// an id the style table does not know), so ability is held constant and only the personality moves. Run through the hosted-league game (managed coaching on the player's side).
//   dWin = styled win% - plain win% (paired seeds)   dTop1 = change in the busiest man's minutes   deep = men averaging 10+ minutes (styled)
// A cell is marked "s" (saturated) when either arm is above 90% or below 10%: no room left for a personality to show; the summary mean leaves those out.
// Usage: [COACHES=id,id] [ONLY="squad name"] node scripts/measure/coach-fit-s0.mjs [games=240]
import { createMemoryStorage } from "../../tests/helpers/memoryStorage.js";
globalThis.localStorage = createMemoryStorage();
const { SQUADS, overall, plainOf, playSquad } = await import("./lib/fitSquads.mjs");

const GAMES = Number(process.argv[2] || 240);
const COACH_IDS = (process.env.COACHES || "thibs-2011-chi,pop-2003-sas,dantonio-2018-hou,doc-2008-bos,kerr-2016-gsw").split(",");
const f = (x, d = 1) => Number(x).toFixed(d);

const table = {};
for (const [name, build] of Object.entries(SQUADS)) {
  if (process.env.ONLY && process.env.ONLY !== name) continue;
  const cards = build();
  if (cards.length < 8) { console.log(`${name}: only ${cards.length} cards, skipped`); continue; }
  const ids = cards.map((c) => c.id);
  const ovrs = cards.map(overall);
  console.log(`\n${name}: ${cards.length} men, ovr ${Math.min(...ovrs)}-${Math.max(...ovrs)} (mean ${f(ovrs.reduce((s, x) => s + x, 0) / ovrs.length)}), mean age ${f(cards.reduce((s, c) => s + (c.age || 0), 0) / cards.length)}`);
  console.log("  coach                 plain win%  styled win%   dWin   dTop1   styled top1  deep");
  table[name] = {};
  for (const id of COACH_IDS) {
    const a = playSquad(ids, plainOf(id), GAMES), b = playSquad(ids, id, GAMES);
    table[name][id] = { dWin: b.win - a.win, sat: Math.max(a.win, b.win) > 90 || Math.min(a.win, b.win) < 10 };
    console.log(`  ${id.padEnd(21)} ${f(a.win).padStart(9)}  ${f(b.win).padStart(11)}  ${f(b.win - a.win).padStart(5)}  ${f(b.top1 - a.top1).padStart(6)}  ${f(b.top1).padStart(11)}  ${f(b.deep)}`);
  }
}
console.log("\n== summary: dWin of personality (styled - plain), points of win%; one standard error of a cell is about 2-3; s = saturated ==");
console.log(`${"".padEnd(18)}${COACH_IDS.map((c) => c.split("-")[0].padStart(9)).join("")}`);
for (const [name, row] of Object.entries(table)) console.log(`${name.padEnd(18)}${COACH_IDS.map((c) => (f(row[c].dWin) + (row[c].sat ? "s" : " ")).padStart(9)).join("")}`);
const informative = (id) => Object.values(table).filter((row) => !row[id].sat);
const mean = (id) => informative(id).reduce((s, row) => s + row[id].dWin, 0) / Math.max(1, informative(id).length);
console.log(`${"mean, unsat. only".padEnd(18)}${COACH_IDS.map((c) => f(mean(c)).padStart(9)).join("")}`);
