/**
 * Collection management HTML: capacity bar, 图鉴, one-tap junk recycling,
 * and per-card recycle buttons. Pure strings. (The 技能碎片 skill shop
 * was removed with the skill-book system — S0.)
 */
import { MAX_CARDS, recycleValue } from "../data/accountRecycle.js";
import { esc } from "../core/html.js";

// Corrupt-input guards (B408): counts render only as real non-negative
// integers, records are read field by field so a throwing getter degrades
// that field to the existing zero/empty shape instead of throwing or
// coercing ("3" junk, a string playerIds length, Symbol fragments).
const isRecord = (v) => typeof v === "object" && v !== null && !Array.isArray(v);
const read = (obj, key) => { try { return isRecord(obj) ? obj[key] : undefined; } catch { return undefined; } };
const count = (v) => (Number.isInteger(v) && v >= 0 ? v : 0);

export function manageBarHtml(input) {
  const account = read(input, "account");
  const codex = read(input, "codex");
  const junk = read(input, "junk");
  const playerIds = read(account, "playerIds");
  let used = 0;
  try { used = Array.isArray(playerIds) ? count(playerIds.length) : 0; } catch { used = 0; }
  const full = used >= MAX_CARDS;
  const junkCount = count(read(junk, "count"));
  const junkGold = read(junk, "gold");
  const junkFragments = read(junk, "fragments");
  // Gold/fragments are whole units (recycleValue rounds); a fractional total
  // is corrupt and hides the line instead of printing ¤45.5.
  const junkLine = junkCount > 0 && Number.isInteger(junkGold) && junkGold >= 0 && Number.isInteger(junkFragments) && junkFragments >= 0
    ? `<button type="button" class="btn small" data-recycle-junk>一键分解低价值卡（${junkCount} 张 → ¤${junkGold} + ${junkFragments} 碎片）</button>`
    : '<span class="tiny">没有明显的低价值卡可分解</span>';
  return `<div class="manage-bar${full ? " full" : ""}">
      <span class="manage-cap" role="status">卡库 <strong>${used}/${MAX_CARDS}</strong>${full ? " · 已满，抽卡前先分解" : ""}</span>
      <span>技能碎片 <strong>${count(read(account, "fragments"))}</strong></span>
      <span title="分解掉的卡也算图鉴">图鉴 <strong>${count(read(codex, "people"))}</strong>/${count(read(codex, "total"))} 人 · 超巨以上 ${count(read(codex, "superstars"))}</span>
      ${junkLine}
    </div>
    <p class="tiny">分解不可逆：主力、高成色（S/A）、已升星的卡会二次确认；本命卡不能分解；至少保留 12 张。分解得到的技能碎片目前没有可兑换的物品。</p>`;
}

export function recycleButtonHtml(card, options) {
  // Only a real true favourite hides the button ("false" must not).
  if (read(options, "isFavorite") === true) return "";
  const id = read(card, "id");
  if (typeof id !== "string" || id === "") return "";
  let value;
  try { value = recycleValue(card); } catch { return ""; }
  const gold = read(value, "gold");
  const fragments = read(value, "fragments");
  if (!Number.isFinite(gold) || gold < 0 || !Number.isFinite(fragments) || fragments < 0) return "";
  return `<button type="button" class="btn small ghost" data-recycle="${esc(id)}">分解 → ¤${gold} + ${fragments} 碎片</button>`;
}
