// Which dial of a personality moves the result on a squad? (B210 follow-up, after coach-fit-s0.mjs found D'Antoni's personality worst on the SHOOTERS squad, -10 points,
// the squad it should suit.) For one coach and one squad, the same seeded games under six arms:
//   plain      no personality at all            full     his real personality
//   rotation   his six rotation dials only (core load, depth, fatigue tolerance, foul caution, rookie trust, garbage margin); aggression and tempo neutral
//   tempo      only his tempo lean (derived from his own tactics' pace); everything else neutral
//   defence    only his defense aggression; everything else neutral
// An ablated coach is a copy under a new id with an entry registered in STYLE_ENTRIES (data/coachStyle.js); an all-neutral entry is no profile, so `plain` is exact.
// Usage: [COACHES=id,id] [SQUADS="a|b"] node scripts/measure/coach-ablation-s0.mjs [games=300]
import { createMemoryStorage } from "../../tests/helpers/memoryStorage.js";
globalThis.localStorage = createMemoryStorage();
const { SQUADS, plainOf, playSquad } = await import("./lib/fitSquads.mjs");
const { COACHES } = await import("../../js/data/coaches.js");
const { STYLE_ENTRIES, coachStyleFor, DIMENSIONS, NEUTRAL, designOf } = await import("../../js/data/coachStyle.js");

const GAMES = Number(process.argv[2] || 300);
const COACH_IDS = (process.env.COACHES || "dantonio-2018-hou,thibs-2011-chi,kerr-2016-gsw").split(",");
const SQUAD_NAMES = (process.env.SQUADS || "shooters|stars+weak bench").split("|");
const f = (x, d = 1) => Number(x).toFixed(d);

/** A copy of coach `id` with only the chosen parts of his personality; the rest neutral. */
function ablated(id, parts) {
  const real = COACHES.find((c) => c.id === id);
  const design = designOf(STYLE_ENTRIES.get(id));
  const newId = `${id}~${parts.join("+") || "none"}`;
  const inferred = {};
  for (const d of DIMENSIONS) inferred[d] = parts.includes("rotation") ? design[d] : NEUTRAL[d];
  inferred.defenseAggression = parts.includes("defence") ? design.defenseAggression : NEUTRAL.defenseAggression;
  STYLE_ENTRIES.set(newId, { id: newId, source: "ablation", inferred, style: {}, tempoLean: parts.includes("tempo") ? coachStyleFor(real).tempoLean : NEUTRAL.tempoLean });
  if (!COACHES.some((c) => c.id === newId)) COACHES.push({ ...structuredClone(real), id: newId });
  return newId;
}

for (const name of SQUAD_NAMES) {
  const cards = SQUADS[name]();
  const ids = cards.map((c) => c.id);
  console.log(`\n${name}: ${cards.length} men`);
  console.log("  coach                 plain   full  rotation  tempo  defence   (win%; plain is the reference; one standard error of a cell is about 2.7)");
  for (const id of COACH_IDS) {
    const real = coachStyleFor(COACHES.find((c) => c.id === id));
    const arms = { plain: plainOf(id), full: id, rotation: ablated(id, ["rotation"]), tempo: ablated(id, ["tempo"]), defence: ablated(id, ["defence"]) };
    const win = Object.fromEntries(Object.entries(arms).map(([k, cid]) => [k, playSquad(ids, cid, GAMES).win]));
    const d = (k) => `${f(win[k]).padStart(5)} (${(win[k] - win.plain >= 0 ? "+" : "") + f(win[k] - win.plain)})`.padStart(13);
    console.log(`  ${id.padEnd(21)} ${f(win.plain).padStart(5)}  ${d("full")}${d("rotation")}${d("tempo")}${d("defence")}   tempoLean ${real.tempoLean}, aggression ${real.defenseAggression}`);
  }
}
