/**
 * The "本场目标" strip on the live game screen (C6): every goal of the game, with how far along it is,
 * updated as the box score moves. Pure string builder over `career/gameGoals.js` progress -- no DOM,
 * no state -- so it unit-tests and uses the same words as the pre-game and post-game cards.
 *
 * Colour never carries the meaning alone: every row says its status in words too (WCAG 1.4.1).
 */
import { goalText } from "../career/gameGoals.js";
import { esc } from "./timeTravel/format.js";
import { TL } from "../i18n.js";

const STATUS = {
  done: { icon: "✓", zh: "已达成", en: "Done" },
  failed: { icon: "✗", zh: "已失败", en: "Missed" },
  ahead: { icon: "●", zh: "暂时达标", en: "On pace" },
  open: { icon: "○", zh: "进行中", en: "In progress" },
};

/** "7 / 10", with the unit that goal is counted in. A lead can be negative: that reads "落后 3". */
function valueText(item, lang) {
  const { id, cur, target } = item;
  if (id === "margin") {
    const lead = cur >= 0
      ? TL(lang, `领先 ${cur}`, `Up ${cur}`)
      : TL(lang, `落后 ${-cur}`, `Down ${-cur}`);
    return `${lead} / ${target}`;
  }
  if (id === "careful") return `${cur} / ${target} ${TL(lang, "上限", "max")}`;
  if (id === "rookie") return `${cur} / ${target} ${TL(lang, "分钟", "min")}`;
  return `${cur} / ${target}`;
}

/** 0–100 for the bar. A lead below zero and a budget at zero both read as empty. */
export function barPercent(item) {
  const cur = read(item, "cur");
  const target = read(item, "target");
  if (!Number.isFinite(cur) || !Number.isFinite(target) || target <= 0) return 0;
  return Math.max(0, Math.min(100, Math.round((cur / target) * 100)));
}

// B412: corrupt-input guards. A row renders only from real typed progress (string/Infinity/boolean
// numbers, prototype statuses and toString ids fabricated values before); corrupt rows drop, and
// no valid row means the existing empty shape. Unknown real statuses keep the open fallback,
// printed sanitized rather than echoed into class/data attributes.
const isRecord = (v) => typeof v === "object" && v !== null && !Array.isArray(v);
const read = (obj, key) => { try { return isRecord(obj) ? obj[key] : undefined; } catch { return undefined; } };

function cleanItem(item, lang) {
  if (!isRecord(item)) return null;
  const id = read(item, "id");
  const statusRaw = read(item, "status");
  const cur = read(item, "cur");
  const target = read(item, "target");
  const goal = read(item, "goal");
  if (typeof id !== "string" || !id || typeof statusRaw !== "string") return null;
  if (!Number.isFinite(cur) || !Number.isFinite(target) || target <= 0) return null;
  if (id !== "margin" && cur < 0) return null; // only a lead can be negative
  if (!isRecord(goal) || read(goal, "id") !== id || read(goal, "n") !== target) return null;
  let text = "";
  try { text = goalText(goal, lang); } catch { return null; }
  if (typeof text !== "string" || !text) return null;
  const status = Object.hasOwn(STATUS, statusRaw) ? statusRaw : "open";
  return { id, status, cur, target, text };
}

export function liveGoalsHtml(arg = {}) {
  const progress = read(arg, "progress");
  if (!Array.isArray(progress)) return "";
  const lang = read(arg, "lang") === "en" ? "en" : "zh";
  const rows = progress.map((raw) => {
    const item = cleanItem(raw, lang);
    if (!item) return "";
    const status = STATUS[item.status];
    const label = TL(lang, status.zh, status.en);
    return `<li class="lg-goal lg-${esc(item.status)}" data-goal="${esc(item.id)}" data-status="${esc(item.status)}">
      <span class="lg-icon" aria-hidden="true">${status.icon}</span>
      <span class="lg-text">${esc(item.text)}</span>
      <span class="lg-value">${esc(valueText(item, lang))}</span>
      <span class="lg-status">${esc(label)}</span>
      <span class="lg-bar" aria-hidden="true"><i style="width:${barPercent(item)}%"></i></span>
    </li>`;
  }).join("");
  if (!rows) return "";
  return `<p class="lg-title">${esc(TL(lang, "本场目标", "Goals for this game"))}</p><ul class="lg-goals">${rows}</ul>`;
}
