// B212: the result screen's "how you played" line, for any mode that ends a live game. A thin layer over the shared pieces:
// engine/tally.js (the engine's own counts, one side) and ui/styleLine.js (the one sentence every report uses). One game, so not "per game".
import { sharesOf } from "../engine/tally.js";
import { TACTICS } from "../data/coaches.js";
import { styleLine } from "./styleLine.js";

export { styleOfSide } from "../engine/tally.js"; // lives with the counts it reads, so the season sim (engine/) can attach it without reaching up into ui/

const read = (obj, key) => { try { return obj[key]; } catch { return undefined; } };
const isRecord = (v) => typeof v === "object" && v !== null && !Array.isArray(v);
const finite = (v) => typeof v === "number" && Number.isFinite(v);

// Corrupt tactics (B405): only known tactic ids with a real positive count reach sharesOf, so a corrupt
// entry can neither fabricate a tactic name (styleLine prints unknown ids raw) nor poison the shares.
function cleanTactics(raw) {
  const clean = {};
  if (!isRecord(raw)) return clean;
  let keys;
  try { keys = Object.keys(raw); } catch { return clean; }
  for (const id of keys) {
    if (!Object.hasOwn(TACTICS, id)) continue;
    const n = read(raw, id);
    if (finite(n) && n > 0) clean[id] = n;
  }
  return clean;
}

/** The sentence for one game ("节奏 91 回合 · 主要进攻：… · 包夹 4 次"), or "" when there is nothing counted. */
export function resultStyleLine(s, lang) {
  if (!isRecord(s)) return "";
  // Corrupt counts (B405): an unreadable/non-number pace is nothing counted (""), matching styleOfSide's
  // poss>0 gate; corrupt doubles/core/deep drop their clause instead of coercing into a reading.
  const poss = read(s, "poss");
  if (!finite(poss) || poss <= 0) return "";
  const doubles = read(s, "doubles");
  const core = read(s, "core");
  const deep = read(s, "deep");
  return styleLine({
    pace: poss,
    doubles: finite(doubles) && doubles >= 0 ? doubles : 0,
    tactics: sharesOf(cleanTactics(read(s, "tactics"))),
    core: finite(core) && core > 0 ? core : undefined,
    deep: Number.isInteger(deep) && deep > 0 ? deep : undefined,
  }, { lang, perGame: false });
}
