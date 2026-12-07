// B212: the result screen's "how you played" line, for any mode that ends a live game. A thin layer over the shared pieces:
// engine/tally.js (the engine's own counts, one side) and ui/styleLine.js (the one sentence every report uses). One game, so not "per game".
import { coachName } from "../data/coaches.js";
import { gameStyleOf, sharesOf } from "../engine/tally.js";
import { styleLine } from "./styleLine.js";

/**
 * `{ poss, tactics, doubles, core?, deep?, coach? }` for one side of a finished game, or null when nothing was counted (so no sentence is ever made up).
 * `core`/`deep` are the box score's: the minutes of the man who played most, and the men with 10+ minutes. `coach` is who was on the bench, in both languages.
 * A detached copy: safe to keep on a snapshot.
 */
export function styleOfSide(sim, side) {
  if (!sim?.tally || sim.tallyPartial) return null; // tallyPartial: resumed from a save that carried no tally, so it only counted the second half
  const key = side === "away" ? "away" : "home";
  const s = gameStyleOf(sim, key);
  if (!(s.poss > 0)) return null;
  const coach = sim[key].coach;
  return { ...s, ...(coach ? { coach: { zh: coachName(coach, "zh"), en: coachName(coach, "en") } } : {}) };
}

/** The sentence for one game ("节奏 91 回合 · 主要进攻：… · 包夹 4 次"), or "" when there is nothing counted. */
export const resultStyleLine = (s, lang) => (s ? styleLine({ pace: s.poss, doubles: s.doubles, tactics: sharesOf(s.tactics), core: s.core, deep: s.deep }, { lang, perGame: false }) : "");
