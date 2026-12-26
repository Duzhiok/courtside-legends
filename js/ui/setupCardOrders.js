/**
 * Per-player tendency (orders) controls for the pre-game setup cards.
 *
 * The user asked (2026-11-22) for the tendency dropdowns themselves to
 * live on each player card — not the one-line summary the tendencies
 * section used to show — so a card and its instructions are read together
 * and there is nothing to match by name further down the page.
 *
 * `orderSelectHtml` used to live in js/app.js; it moved here so the card
 * block is unit-testable. The live-game coach panel still uses it through
 * the same import, with the same output when no key is passed.
 */
import {
  ORDER_ACTION,
  ORDER_AGGRESSION,
  ORDER_ATTACK,
  ORDER_DEF,
  ORDER_HUNT,
  ORDER_USAGE,
} from "../engine/gameplan.js";
import { esc } from "../core/html.js";

const say = (lang, zh, en) => (lang === "en" ? en : zh);

// B430: corrupt-input guards. Only real catalog entries render (record + real string
// id/name/hint, deduped, scan-capped); corrupt attrs drop to the empty shape instead of
// coercing or breaking out of the attribute.
const isRecord = (v) => typeof v === "object" && v !== null && !Array.isArray(v);
const read = (obj, key) => { try { return isRecord(obj) ? obj[key] : undefined; } catch { return undefined; } };
const text = (v) => (typeof v === "string" ? v : "");

const orderText = (o, lang) => (lang === "en"
  ? { name: text(read(o, "nameEn")) || read(o, "name"), hint: text(read(o, "hintEn")) || read(o, "hint") }
  : { name: read(o, "name"), hint: read(o, "hint") });

export function orderSelectHtml(list, cur, cls, title, key, lang = "zh") {
  const seen = new Set();
  const options = [];
  if (Array.isArray(list)) {
    for (const o of list.slice(0, 100)) {
      const id = read(o, "id");
      const label = isRecord(o) ? orderText(o, lang) : null;
      if (typeof id !== "string" || !id || seen.has(id)) continue;
      if (typeof label.name !== "string" || !label.name || typeof label.hint !== "string") continue;
      seen.add(id);
      options.push(`<option value="${esc(id)}" ${id === cur ? "selected" : ""} title="${esc(label.hint)}">${esc(label.name)}</option>`);
    }
  }
  const keyAttr = typeof key === "string" && key ? ` data-ord-key="${esc(key)}"` : "";
  return `<select class="${esc(text(cls))}" title="${esc(text(title))}"${keyAttr}>${options.join("")}</select>`;
}

/**
 * The six tendency dropdowns for one player, as they sit at the bottom of
 * a setup lineup card (starters and bench share the renderer). Values
 * mirror the old tendencies-section rows exactly, including the `|| "auto"`
 * fallback on aggression; `p.orders` is guaranteed by ensurePlayerOrders
 * before any setup card renders. A `推荐` tag marks system-recommended
 * orders that the user has not touched yet.
 */
export function setupCardOrdersHtml(p, lang = "zh") {
  const orders = read(p, "orders");
  const o = isRecord(orders) ? orders : {};
  const cur = (slot) => { const v = read(o, slot); return typeof v === "string" ? v : undefined; };
  const rec = read(p, "ordersManual") === true ? "" : ` <em class="tiny muted">${say(lang, "推荐", "Suggested")}</em>`;
  const select = (list, cur, cls, zh, en, key) => orderSelectHtml(list, cur, cls, say(lang, zh, en), key, lang);
  return `<div class="setup-orders-block">
    <div class="order-group"><span class="order-group-label">${say(lang, "进攻", "Offense")}</span>${rec}
      <div class="order-controls">
        ${select(ORDER_USAGE, cur("usage"), "setup-ord-usage setup-ord-select", "组织 / 得分 / 偏防守 / 蓝领冲抢", "Playmaker / scorer / defense / hustle", "usage")}
        ${select(ORDER_AGGRESSION, cur("aggression") || "auto", "setup-ord-agg setup-ord-select", "攻击欲望 / 专注防守", "Shot appetite / lock down", "aggression")}
        ${select(ORDER_ACTION, cur("action"), "setup-ord-action setup-ord-select", "挡拆 / 无球 / 冲抢二次", "Screen / off ball / crash", "action")}
        ${select(ORDER_ATTACK, cur("attack"), "setup-ord-attack setup-ord-select", "终结区域 / 二次进攻", "Finish spot / putbacks", "attack")}
        ${select(ORDER_HUNT, cur("hunt"), "setup-ord-hunt setup-ord-select", "个人抓机会", "Hunting his own shot", "hunt")}
      </div></div>
    <div class="order-group"><span class="order-group-label">${say(lang, "防守", "Defense")}</span>
      <div class="order-controls">
        ${select(ORDER_DEF, cur("defFocus"), "setup-ord-def setup-ord-select", "领防 / 全力防守等", "On the ball / all out", "defFocus")}
      </div></div>
  </div>`;
}
