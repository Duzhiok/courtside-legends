// B212: the result screen's "how you played" line, for any mode that ends a live game. A thin layer over the shared pieces:
// engine/tally.js (the engine's own counts, one side) and ui/styleLine.js (the one sentence every report uses). One game, so not "per game".
import { sharesOf } from "../engine/tally.js";
import { styleLine } from "./styleLine.js";

export { styleOfSide } from "../engine/tally.js"; // lives with the counts it reads, so the season sim (engine/) can attach it without reaching up into ui/

/** The sentence for one game ("节奏 91 回合 · 主要进攻：… · 包夹 4 次"), or "" when there is nothing counted. */
export const resultStyleLine = (s, lang) => (s ? styleLine({ pace: s.poss, doubles: s.doubles, tactics: sharesOf(s.tactics), core: s.core, deep: s.deep }, { lang, perGame: false }) : "");
