/**
 * The one line that says how a side actually played, from the engine's own counts (engine/tally.js): the pace, the offence it ran most, the doubles it sent.
 * Shared by the hosted league's report (per game, over days) and Reborn's game report (one game).
 * A tactic under 15% of the possessions is left out (a one-off switch is not a habit); doubles are mentioned only when there were some to speak of.
 */
import { TACTICS } from "../data/coaches.js";

const pick = (lang, zh, en) => (lang === "en" ? en : zh);
const tacticName = (id, lang) => { const t = TACTICS[id]; return t ? (lang === "en" ? t.nameEn || t.name : t.name) : id; };
const HABIT = 0.15;      // share of the possessions that makes a tactic a habit
const DOUBLES_WORTH = 0.5; // doubles a game worth a mention

/**
 * @param {{ pace: number, doubles: number, tactics: {id: string, share: number}[], core?: number, deep?: number }} s  per-game figures (one game's are the same shape); `core`/`deep` (the first man's minutes, men at 10+) only where one game is being reported
 * @param {{ lang: string, perGame?: boolean }} o  `perGame`: "91 possessions a game" (a summary over days) rather than "91 possessions" (one game)
 */
export function styleLine({ pace, doubles, tactics, core, deep }, { lang, perGame = true }) {
  const main = tactics.filter((t) => t.share >= HABIT).slice(0, 2).map((t) => `${tacticName(t.id, lang)} ${Math.round(t.share * 100)}%`).join(pick(lang, "、", ", "));
  const parts = [
    perGame ? pick(lang, `节奏 ${Math.round(pace)} 回合/场`, `pace ${Math.round(pace)} possessions a game`) : pick(lang, `节奏 ${Math.round(pace)} 回合`, `pace ${Math.round(pace)} possessions`),
    main && pick(lang, `主要进攻：${main}`, `main offence: ${main}`),
    doubles >= DOUBLES_WORTH && (perGame ? pick(lang, `包夹 ${doubles.toFixed(1)} 次/场`, `${doubles.toFixed(1)} doubles a game`) : pick(lang, `包夹 ${Math.round(doubles)} 次`, `${Math.round(doubles)} doubles`)),
    core > 0 && pick(lang, `核心出场 ${core.toFixed(1)} 分钟`, `top man ${core.toFixed(1)} min`), // one game only: a result page passes these, a summary over days (hosted) has its own usage line
    deep > 0 && pick(lang, `轮换 ${deep} 人`, `${deep}-man rotation`),
  ].filter(Boolean);
  return parts.join(" · ");
}
