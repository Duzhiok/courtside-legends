// B212: the result screen's "how you played" line, for any mode that ends a live game. A thin layer over the shared pieces:
// engine/tally.js (the engine's own counts, one side) and ui/styleLine.js (the one sentence every report uses). One game, so not "per game".
import { sharesOf, styleOf } from "../engine/tally.js";
import { styleLine } from "./styleLine.js";

/** `{ poss, tactics, doubles }` for one side of a finished game, or null when nothing was counted (so no sentence is ever made up). A detached copy: safe to keep on a snapshot. */
export function styleOfSide(sim, side) {
  if (!sim?.tally || sim.tallyPartial) return null; // tallyPartial: resumed from a save that carried no tally, so it only counted the second half
  const s = styleOf(sim, side === "away" ? "away" : "home");
  return s.poss > 0 ? s : null;
}

/** The sentence for one game ("节奏 91 回合 · 主要进攻：… · 包夹 4 次"), or "" when there is nothing counted. */
export const resultStyleLine = (s, lang) => (s ? styleLine({ pace: s.poss, doubles: s.doubles, tactics: sharesOf(s.tactics) }, { lang, perGame: false }) : "");
