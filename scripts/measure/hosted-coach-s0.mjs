// Hosted league: what does the coach the player HIRED do now that he reaches the engine (he did not before)?
// The same squad (LAL 2001, best ten) plays the same seeded opponents (real team-seasons, each under its own coach); only the hired coach differs.
// Usage: node scripts/measure/hosted-coach-s0.mjs [games=400]
import { createMemoryStorage } from "../../tests/helpers/memoryStorage.js";
globalThis.localStorage = createMemoryStorage();
const { readFileSync } = await import("node:fs");
const { seasonToCard, overall } = await import("../../js/data/players.js");
const { createHostedPlayGame } = await import("../../js/data/hostedPlay.js");

const ROWS = JSON.parse(readFileSync(new URL("../../js/data/roster.json", import.meta.url), "utf8")).players;
// The same small real pool the hosted tests use: every club of five seasons.
const POOL = ROWS.filter((r) => [1996, 2001, 2008, 2014, 2022].includes(r.season) && r.gp >= 20).map(seasonToCard);
const GAMES = Number(process.argv[2] || 400);
const ids = POOL.filter((c) => c.team === "LAL" && c.season === 2001).sort((a, b) => overall(b) - overall(a)).slice(0, 10).map((c) => c.id);
const f = (x, d = 1) => Number(x).toFixed(d);
console.log(`squad: LAL 2001 best ten, ${GAMES} seeded games vs real team-seasons (same seeds for every arm)`);
console.log("hired coach              win%   margin   my pts");
for (const coachId of [null, "doc-2008-bos", "kerr-2016-gsw", "thibs-2011-chi", "dantonio-2018-hou", "rookie-hc-2024"]) {
  const play = createHostedPlayGame({ id: "m", playerIds: ids, cardMods: {}, coachId }, { pool: POOL });
  let w = 0, margin = 0, pts = 0;
  for (let seed = 1; seed <= GAMES; seed += 1) { const r = play({ seed }); w += r.won ? 1 : 0; margin += r.score.me - r.score.opponent; pts += r.score.me; }
  console.log(`${String(coachId).padEnd(24)} ${f((100 * w) / GAMES)}  ${f(margin / GAMES)}   ${f(pts / GAMES)}`);
}
