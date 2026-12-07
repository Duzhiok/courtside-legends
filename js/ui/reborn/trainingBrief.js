// B221 (owner ruling 2026-12-06): the weekly training is part of a career but never a gate. A one-line state sits ABOVE the play button so it is never forgotten;
// the full training panel stays below it. No dialog, nothing forced, nothing punished for skipping: the line only says where this week stands.
//   not picked   "training not done" (+ what it pays and that it is optional; "doubled" while he is not playing, the reason is in the panel below) and a button that jumps to the panel
//   picked       "this week's training: <focus>"
// (There is no third "completed" state to show: a picked week pays its trust by itself when its games are played.)
import { esc } from "../../core/html.js";

const L = (zh, en, lang) => (lang === "en" ? en : zh);

/** `canTrain`: no focus picked this week; `focusLabel`: the picked focus's name (or null); `pay`: the trust a finished week pays; `catchUp`: that pay is the doubled one (he is not playing yet). */
export function trainingBriefHtml({ canTrain = false, focusLabel = null, pay = 0, catchUp = false, lang = "zh" } = {}) {
  if (canTrain) {
    // Short on purpose: the full "what a finished week pays and why" is in the training panel below (trainingPayLine); this line only keeps the week from being forgotten.
    const why = catchUp
      ? L(`+${pay} 信任（双倍）· 可跳过`, `+${pay} trust, doubled · optional`, lang)
      : L(`+${pay} 信任 · 可跳过`, `+${pay} trust · optional`, lang);
    return `<p class="reborn-training-brief" data-testid="training-brief" data-state="open"><span><strong>${esc(L("本周训练未完成", "Training not done", lang))}</strong> `
      + `<small>(${esc(why)})</small></span> <button type="button" class="btn" data-train-jump="1">${esc(L("选训练方向", "Pick a focus", lang))}</button></p>`;
  }
  if (focusLabel) return `<p class="reborn-training-brief" data-testid="training-brief" data-state="picked">${esc(L("本周训练：", "This week's training: ", lang))}<strong>${esc(focusLabel)}</strong></p>`;
  return "";
}
