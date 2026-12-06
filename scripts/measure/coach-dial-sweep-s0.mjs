// Does the engine reward a single rotation dial at all? (B210 follow-up. coach-fit-s0 found no squad where a core-heavy / short-rotation personality wins; this checks whether
// the dial itself has a return, or whether in-game fatigue and the managed substitutions cap it.) One coach's ability is held fixed; only ONE dial moves, 0 / 50 / 100, every other
// dial neutral and the tempo pinned at 50. Squads: the cliff (five stars + five scrubs), the SUPERSTARS squad (five 86+ and five scrubs: the case a core-heavy coach should love),
// and the flat deep squad (the case a deep-rotation coach should love).
// Usage: [DIAL=coreLoad|depth] [COACH=id] node scripts/measure/coach-dial-sweep-s0.mjs [games=300]
import { createMemoryStorage } from "../../tests/helpers/memoryStorage.js";
globalThis.localStorage = createMemoryStorage();
const { SQUADS, POOL, overall, playSquad } = await import("./lib/fitSquads.mjs");
const { COACHES } = await import("../../js/data/coaches.js");
const { STYLE_ENTRIES, DIMENSIONS, NEUTRAL } = await import("../../js/data/coachStyle.js");

const GAMES = Number(process.argv[2] || 300);
const DIAL = process.env.DIAL || "coreLoad";
const COACH = process.env.COACH || "doc-2008-bos";
const f = (x, d = 1) => Number(x).toFixed(d);

const superstars = () => {
  const seen = new Set(), pick = (cards, n) => cards.filter((c) => !seen.has(c.bref) && seen.add(c.bref)).slice(0, n);
  const byOvr = [...POOL].sort((a, b) => overall(b) - overall(a));
  return [...pick(byOvr.filter((c) => overall(c) >= 86), 5), ...pick(byOvr.filter((c) => overall(c) >= 42 && overall(c) <= 52), 5)];
};
const squads = { "superstars + scrubs": superstars, "stars+weak bench": SQUADS["stars+weak bench"], "deep, even": SQUADS["deep, even"] };

function withDial(value) {
  const id = `${COACH}~${DIAL}${value}`;
  const inferred = Object.fromEntries(DIMENSIONS.map((d) => [d, NEUTRAL[d]]));
  inferred[DIAL] = value;
  inferred.defenseAggression = NEUTRAL.defenseAggression;
  STYLE_ENTRIES.set(id, { id, source: "sweep", inferred, style: {}, tempoLean: NEUTRAL.tempoLean });
  if (!COACHES.some((c) => c.id === id)) COACHES.push({ ...structuredClone(COACHES.find((c) => c.id === COACH)), id });
  return id;
}

console.log(`coach ability: ${COACH}; dial swept: ${DIAL} (0 / 50 / 100), all else neutral; ${GAMES} seeded games a cell; one standard error of a cell is about 2.7`);
console.log(`${"squad".padEnd(22)} ${[0, 50, 100].map((v) => `${DIAL}=${v}: win%  top1  deep`.padStart(30)).join("")}   100 vs 0`);
for (const [name, build] of Object.entries(squads)) {
  const ids = build().map((c) => c.id);
  const cells = [0, 50, 100].map((v) => playSquad(ids, withDial(v), GAMES));
  console.log(`${name.padEnd(22)} ${cells.map((c) => `${f(c.win).padStart(10)} ${f(c.top1).padStart(6)} ${f(c.deep).padStart(5)}`.padStart(30)).join("")}   ${f(cells[2].win - cells[0].win).padStart(6)}`);
}
