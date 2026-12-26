/**
 * What the season hub's "next game" card says before the game: the goals (C6). Pure string builder
 * over `career/gameGoals.js` -- no DOM, no state -- so it unit-tests, and the same words are used
 * on the post-game card afterwards.
 */
import { GAME_GOALS_PER_GAME, GAME_GOAL_XP_BONUS, HAND_PLAY_XP_MULTIPLIER } from "../career/balance.js";
import { goalText } from "../career/gameGoals.js";
import { esc } from "./timeTravel/format.js";
import { TL } from "../i18n.js";

/** 0.25 -> "25", 1.5 -> "1.5". */
const pct = (fraction) => String(Math.round(fraction * 100));

// B409: a corrupt input/goals/entry must not throw or promise an empty goal row;
// only goals goalText can actually word are shown, and no real goal means no card.
const readField = (obj, key) => {
  try { return obj?.[key]; } catch { return undefined; }
};

export function pregameCardHtml(input = {}) {
  const goals = readField(input, "goals");
  const lang = readField(input, "lang") ?? "zh";
  if (!Array.isArray(goals)) return "";
  // B423: read the length once, defensively -- a Proxy goals array can throw
  // on `length` or lie about it ("1"/Infinity), and a huge sparse corrupt
  // array must not be scanned end to end. Real goal lists hold at most
  // GAME_GOALS_PER_GAME entries; the cap only trims corrupt scans.
  let scan = 0;
  try {
    const len = goals.length;
    if (Number.isSafeInteger(len) && len > 0) scan = Math.min(len, 100);
  } catch { scan = 0; }
  const texts = [];
  for (let i = 0; i < scan && texts.length < GAME_GOALS_PER_GAME; i += 1) {
    let text = "";
    try { text = goalText(goals[i], lang); } catch { text = ""; }
    if (typeof text === "string" && text) texts.push(text);
  }
  if (!texts.length) return "";
  const rows = texts.map((text, index) => {
    // The second goal only counts when you coach the game; say so on the row, not just in a footnote.
    const tag = index > 0
      ? ` <span class="pg-pre-tag">${esc(TL(lang, "亲自指挥才计入", "Counts if you coach"))}</span>`
      : "";
    return `<li class="pg-pre-goal">${esc(text)}${tag}</li>`;
  }).join("");
  const note = TL(
    lang,
    `每达成一个：本场球员与教练 XP +${pct(GAME_GOAL_XP_BONUS)}%。亲自指挥：XP ×${HAND_PLAY_XP_MULTIPLIER}，并多一个目标。`,
    `Each goal met: this game's player and coach XP +${pct(GAME_GOAL_XP_BONUS)}%. Coach it yourself: XP ×${HAND_PLAY_XP_MULTIPLIER} and a second goal.`,
  );
  return `<div class="pg-pre">
    <p class="pg-pre-title">${esc(TL(lang, "本场目标", "Goals for this game"))}</p>
    <ul class="pg-pre-goals">${rows}</ul>
    <p class="pg-pre-note">${esc(note)}</p>
  </div>`;
}
