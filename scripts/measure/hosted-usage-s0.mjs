// Hosted league, what a hired coach looks like in games nobody watched (B210). The same squad (LAL 2001, best ten) is settled through the real settleHosted
// (14 days = 280 games, real seeds per day) against real team-seasons; only the hired coach differs. Two arms: the league's cross-game legs OFF (the old
// hosted league: every game starts fresh) and ON (the squad carries its minutes from game day to game day, hostedGameDay).
// Reported the way the player sees them in the welcome-back card: minutes a game for the busiest man, how many men average 10+ minutes, plus win%.
// MODE=style (default is legs): the SAME coach with and without his personality (a copy under an id the style table does not know), so ability is held constant and
// only the personality moves. Usage: node scripts/measure/hosted-usage-s0.mjs [chunks=2]   (each chunk is 7 days / 140 games)
import { createMemoryStorage } from "../../tests/helpers/memoryStorage.js";
globalThis.localStorage = createMemoryStorage();
const { readFileSync } = await import("node:fs");
const { seasonToCard, overall } = await import("../../js/data/players.js");
const { createHostedPlayGame } = await import("../../js/data/hostedPlay.js");
const { settleHosted, usageSummary } = await import("../../js/data/hostedLeague.js");
const { COACHES } = await import("../../js/data/coaches.js");

const ROWS = JSON.parse(readFileSync(new URL("../../js/data/roster.json", import.meta.url), "utf8")).players;
const POOL = ROWS.filter((r) => [1996, 2001, 2008, 2014, 2022].includes(r.season) && r.gp >= 20).map(seasonToCard);
const CHUNKS = Number(process.argv[2] || 2);
const ids = POOL.filter((c) => c.team === "LAL" && c.season === 2001).sort((a, b) => overall(b) - overall(a)).slice(0, 10).map((c) => c.id);
const f = (x, d = 1) => Number(x).toFixed(d);
const D0 = 20000;
const nowOf = (day) => day * 86400000 + new Date(day * 86400000).getTimezoneOffset() * 60000 + 3600000;

function run(coachId, legs, gameGap) {
  const account = { id: "measure", playerIds: ids, cardMods: {}, coachId, gold: 0, hosted: { plan: { playerId: null, attr: null }, settledDay: D0 } };
  const base = createHostedPlayGame(account, { pool: POOL });
  const playGame = legs ? base : ({ seed }) => base({ seed }); // legs off: no gameDay, no workload: every game starts fresh
  const days = [];
  for (let k = 1; k <= CHUNKS; k += 1) days.push(...settleHosted(account, { now: nowOf(D0 + 7 * k + 1), playGame, pool: POOL, save: () => {}, ...(gameGap ? { gameGap } : {}) }).days);
  const wins = days.reduce((n, d) => n + d.wins, 0), games = days.reduce((n, d) => n + d.games, 0);
  const { rows, deep } = usageSummary(days);
  return { win: (100 * wins) / games, top1: rows[0].mpg, deep, games };
}

const plainOf = (id) => {
  const plain = `${id}~plain`;
  if (!COACHES.some((c) => c.id === plain)) COACHES.push({ ...structuredClone(COACHES.find((c) => c.id === id)), id: plain });
  return plain;
};
const row = (label, a, b, bLabel) => console.log(`${label.padEnd(20)} ${String(a.win.toFixed(1)).padStart(8)} ${a.top1.toFixed(1).padStart(6)} ${String(a.deep).padStart(5)}   ${b.win.toFixed(1).padStart(8)} ${b.top1.toFixed(1).padStart(6)} ${String(b.deep).padStart(5)}   ${(b.win - a.win).toFixed(1).padStart(6)} ${(b.top1 - a.top1).toFixed(1).padStart(6)}  ${bLabel}`);
const COACH_IDS = (process.env.COACHES || "thibs-2011-chi,pop-2003-sas,dantonio-2018-hou,doc-2008-bos,kerr-2016-gsw,rookie-hc-2024").split(",");
if (process.env.MODE === "style") {
  console.log(`squad: LAL 2001 best ten, ${CHUNKS * 140} games through settleHosted; the same coach WITHOUT -> WITH his personality (same seeds)`);
  console.log("coach                 plain: win%  top1  deep  | styled: win%  top1  deep  | dWin  dTop1");
  for (const id of COACH_IDS) row(id, run(plainOf(id), true), run(id, true), "");
  process.exit(0);
}
const GAPS = (process.env.GAPS || "2").split(",").map(Number);
const COACHES_TO_RUN = (process.env.COACHES || "null,thibs-2011-chi,pop-2003-sas,dantonio-2018-hou,doc-2008-bos,kerr-2016-gsw,rookie-hc-2024").split(",").map((c) => (c === "null" ? null : c));
console.log(`squad: LAL 2001 best ten, ${CHUNKS * 140} games through settleHosted vs real team-seasons (same seeds for every arm); GAPS = league days between games`);
console.log(`hired coach           legs OFF win%  top1  | ${GAPS.map((g) => `gap ${g}: win%  top1  deep  chg`).join(" | ")}`);
for (const coachId of COACHES_TO_RUN) {
  const off = run(coachId, false);
  const ons = GAPS.map((g) => run(coachId, true, g)).map((on) => `${f(on.win).padStart(15)}  ${f(on.top1)}  ${String(on.deep).padStart(4)} ${f(on.win - off.win).padStart(5)}`);
  console.log(`${String(coachId).padEnd(21)} ${f(off.win).padStart(13)}  ${f(off.top1)}  | ${ons.join(" | ")}`);
}
