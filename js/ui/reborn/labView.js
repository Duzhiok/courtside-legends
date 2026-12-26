// P0-2, the lab: the experiments a player can switch on, and what the playtest books say about the questions they were asked. A closed <details>
// like the highlights panel. Everything comes from js/core/experiments.js (the switches) and js/reborn/playtest.js (the books, derived, nothing stored
// here); this file only renders it, per language, and says which button was pressed.
import { esc } from "../../core/html.js";
import { EXPERIMENTS } from "../../core/experiments.js";
import { countsOf, experimentGames, optionTable } from "../../reborn/playtest.js";

const L = (zh, en, lang) => (lang === "en" ? en : zh);

// Corrupt-input guards (B435): only real shapes render. A corrupt field falls back to the
// module's existing default/empty shape; nothing here fabricates a switch state, a count, or text.
const isRecord = (v) => !!v && typeof v === "object" && !Array.isArray(v);
const field = (obj, key) => { try { return isRecord(obj) ? obj[key] : undefined; } catch { return undefined; } };
const count = (v) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : 0);

/** The playtest counts with only real tallies kept: finite, non-negative numbers (scan capped). */
function cleanCounts(counts) {
  const out = Object.create(null);
  if (!isRecord(counts)) return out;
  let scanned = 0;
  for (const key of Object.keys(counts)) {
    if (++scanned > 4096) break;
    const value = field(counts, key);
    if (typeof value === "number" && Number.isFinite(value) && value >= 0) out[key] = value;
  }
  return out;
}

/** The names of the options a game can put to him; an id nobody named yet is shown as it is (honest, never blank). */
const OPTION = Object.freeze({
  pass: ["顺势打", "Play on"], follow: ["听教练的", "Follow the coach"], setup: ["给队友做球", "Set up a teammate"], screen: ["挡拆", "Pick and roll"],
  screenAlt: ["换一种挡拆", "Another pick and roll"], spot: ["无球要球", "Off the ball"], feed: ["队友要球", "A teammate wants it"], signature: ["招牌动作", "Signature move"],
  crash: ["冲抢进攻篮板", "Crash the glass"], setscreen: ["主动掩护", "Set a screen"], cut: ["空切篮下", "Cut to the rim"], space: ["拉开空间", "Space the floor"],
  organize: ["组织进攻", "Run the offence"], gamble: ["赌抢断", "Gamble for the steal"], stay: ["稳守", "Stay home"], press: ["持球压迫", "Press the ball"],
  rim: ["补防篮下", "Rim help"], box: ["防守卡位", "Box out"], surge: ["球星爆发", "Star Surge"], clutch: ["关键球", "The clutch shot"],
  pullup: ["急停跳投", "Pull-up"], drive: ["突破", "Drive"],
});
const optionName = (id, lang) => (typeof id === "string" && Object.hasOwn(OPTION, id) ? L(OPTION[id][0], OPTION[id][1], lang) : id);
const pct = (r) => (typeof r === "number" && Number.isFinite(r) ? `${Math.round(r * 100)}%` : "–");

/** One experiment's row: its name, whether it is on, how many games it has been played with, and the button. */
export function experimentRowHtml(input) {
  const name = field(input, "name");
  if (typeof name !== "string" || !Object.hasOwn(EXPERIMENTS, name)) return "";
  const lang = field(input, "lang") === "en" ? "en" : "zh";
  const on = field(input, "on") === true;
  const games = count(field(input, "games"));
  const label = EXPERIMENTS[name][lang];
  const state = on ? L("开", "On", lang) : L("关", "Off", lang);
  const played = games ? L(`开着打了 ${games} 场`, `${games} games played with it on`, lang) : L("还没开着打过", "not played with it on yet", lang);
  return `<li data-testid="lab-exp" data-exp="${esc(name)}" data-on="${on ? 1 : 0}"><span class="reborn-lab-name">${esc(label)}</span> `
    + `<small>${played}</small> `
    + `<button type="button" class="btn" data-lab-toggle="${esc(name)}" aria-pressed="${on ? "true" : "false"}">${state}</button></li>`;
}

/** The questions the games asked: the option, how often it was on the table, how often he took it, and the share (– when never offered). */
export function optionTableHtml(input) {
  const lang = field(input, "lang") === "en" ? "en" : "zh";
  const rawLimit = field(input, "limit");
  const limit = Number.isInteger(rawLimit) && rawLimit > 0 ? rawLimit : 14;
  const rows = optionTable(cleanCounts(field(input, "counts"))).slice(0, limit);
  if (!rows.length) return `<p class="reborn-hint" data-testid="lab-empty">${L("还没有记录：打几场比赛，这里会显示每种选择被提供了多少次、你选了多少次。", "Nothing booked yet: play a few games and this shows how often each choice was offered and how often you took it.", lang)}</p>`;
  const head = `<tr><th>${L("选项", "Option", lang)}</th><th>${L("提供", "Offered", lang)}</th><th>${L("选了", "Taken", lang)}</th><th>${L("选中率", "Taken %", lang)}</th></tr>`;
  const body = rows.map((r) => `<tr data-testid="lab-option" data-option="${esc(r.option)}"><td>${esc(optionName(r.option, lang))}</td><td>${r.offered}</td><td>${r.taken}</td><td>${pct(r.rate)}</td></tr>`).join("");
  return `<table class="reborn-lab-table">${head}${body}</table>`;
}

/** The whole panel: `on` is the Set of experiments that are on (the page asks js/core/experiments.js once and hands it down). */
export function labHtml(input = {}) {
  const lang = field(input, "lang") === "en" ? "en" : "zh";
  const onSet = field(input, "on");
  const on = onSet instanceof Set ? onSet : new Set();
  const open = field(input, "open") === true;
  let rawCounts = {};
  try { rawCounts = countsOf(field(input, "reborn")); } catch { rawCounts = {}; }
  const counts = cleanCounts(rawCounts);
  const games = experimentGames(counts);
  const rows = Object.keys(EXPERIMENTS).map((name) => experimentRowHtml({ name, on: on.has(name), games: games[name] || 0, lang })).join("");
  const total = counts.games || 0;
  const asked = (counts["h.asks"] || 0) + (counts["a.asks"] || 0);
  return `<details class="reborn-lab" data-testid="lab"${open ? " open" : ""}><summary>${L("实验室", "Lab", lang)} <small>(${L(`${total} 场记录`, `${total} games booked`, lang)})</small></summary>`
    + `<p class="reborn-hint">${L("这些玩法还在试验：打开后下一场比赛生效，随时可以关。下面的数字只记录这条生涯里发生了什么，不影响比赛。", "These mechanics are still experiments: a switch takes effect from the next game and can go off any time. The numbers below only book what happened in this career; they change nothing in a game.", lang)}</p>`
    + `<ul class="reborn-lab-list">${rows}</ul>`
    + `<p class="reborn-lab-copy"><button type="button" class="btn" data-lab-copy>${L("复制记录", "Copy record", lang)}</button> <small>${L("把实验开关、进度、碎片、技能使用和这里的表复制成一段文字，发给开发者。不含账号和存档。", "Copies the switches, progress, fragments, skill use and this table as plain text for the developers. No account, no save.", lang)}</small> <span data-testid="lab-copy-status" role="status" aria-live="polite"></span></p>`
    + `<h4>${L("比赛问过你什么", "What the games asked you", lang)} <small>(${L(`${asked} 次提问`, `${asked} asks`, lang)})</small></h4>`
    + optionTableHtml({ counts, lang })
    + `</details>`;
}

/** True when the click was on "Copy record" (the page builds the text: it owns the save and the clipboard). */
export function labCopyClick(event) {
  try { return !!event?.target?.closest?.("[data-lab-copy]"); } catch { return false; }
}

/** The line under the button after the copy: what happened, per language. */
export const labCopyMessage = (ok, lang = "zh") => (ok === true ? L("已复制。", "Copied.", lang) : L("复制失败：请长按下面文字框全选复制。", "Copy failed: select the text box below and copy it by hand.", lang));

/** The experiment whose switch was pressed in a click event, or null. */
export function labClick(event) {
  try {
    const button = event?.target?.closest?.("[data-lab-toggle]");
    if (!button) return null;
    const name = button.dataset?.labToggle;
    if (typeof name !== "string" || !Object.hasOwn(EXPERIMENTS, name)) return null;
    return { name, on: button.getAttribute("aria-pressed") !== "true" };
  } catch {
    return null;
  }
}
