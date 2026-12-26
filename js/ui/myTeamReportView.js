/** My Team Season end-of-season panel + objectives strip (pure HTML strings; every dynamic value is escaped). */
import { objectiveText } from "../myteam/seasonReport.js";
import { esc } from "../core/html.js";

const MARK = { done: "✓", failed: "✗", open: "·" };

const FINISH = {
  champion: ["🏆 总冠军", "🏆 Champions"],
  finals: ["总决赛", "Reached the Finals"],
  playoffs: ["打进季后赛", "Made the playoffs"],
  missed: ["未进季后赛", "Missed the playoffs"],
  pending: ["赛季进行中", "In progress"],
};

// Corrupt-input guards (B421, B438): only real records/strings/finite numbers render; a
// throwing getter reads as absent. String/boolean/Infinity values never coerce into stats
// or markup, counts are non-negative integers (negative/fractional wins or gold read as
// 0/floored, same cleanCount shape seasonReport produces), and list scans are bounded and
// trap-safe so a huge or Proxy list cannot render/scan without limit or throw.
const get = (o, k) => { try { return o?.[k]; } catch { return undefined; } };
const record = (v) => (v && typeof v === "object" && !Array.isArray(v) ? v : null);
const str = (v) => (typeof v === "string" ? v : "");
const fin = (v) => (Number.isFinite(v) ? Math.max(0, v) : 0);
const count = (v) => (Number.isFinite(v) ? Math.max(0, Math.floor(v)) : 0);
const bounded = (list, cap) => { try { return Array.isArray(list) ? list.slice(0, cap) : []; } catch { return []; } };

export function objectivesHtml(list, lang = "zh") {
  const items = bounded(list, 100);
  if (!items.length) return "";
  const en = lang === "en";
  const chips = items.map((o) => {
    if (!record(o)) return "";
    const raw = get(o, "status");
    const status = typeof raw === "string" && Object.hasOwn(MARK, raw) ? raw : "open";
    let text = "";
    try { text = objectiveText(o, lang); } catch { text = ""; }
    return `<span class="mtg-chip is-${status}" aria-label="${esc(text)}: ${status}">${MARK[status]} ${esc(text)}</span>`;
  }).join("");
  return chips ? `<span class="mtg-title">${en ? "Season goals" : "赛季目标"}</span>${chips}` : "";
}

/** @param {{report:object, gold:{total:number,parts:object|null}|null, lang?:string}} p */
export function reportHtml(p) {
  const params = record(p);
  const report = record(get(params, "report"));
  if (!report) return "";
  const gold = record(get(params, "gold"));
  const lang = get(params, "lang") ?? "zh";
  const en = lang === "en";
  const t = (zh, e) => (en ? e : zh);
  const rawFinish = get(report, "finish");
  const finish = typeof rawFinish === "string" && Object.hasOwn(FINISH, rawFinish) ? FINISH[rawFinish] : FINISH.pending;
  const parts = record(get(gold, "parts"));
  const total = count(get(gold, "total"));
  const playoffs = count(get(parts, "playoffs"));
  const champion = count(get(parts, "champion"));
  const goldLine = total
    ? `<p class="mtr-gold">🪙 ${t("本赛季金币", "Season gold")} +¤${total}${parts ? ` <span>(${t("场次", "games")} ${count(get(parts, "games"))} · ${t("完赛", "finish")} ${count(get(parts, "completion"))}${playoffs ? ` · ${t("季后赛", "playoffs")} ${playoffs}` : ""}${champion ? ` · ${t("冠军", "title")} ${champion}` : ""})</span>` : ""}</p>`
    : "";
  const mvp = record(get(report, "mvp"));
  const mvpLine = mvp
    ? `<p>${t("联赛 MVP", "League MVP")}：<strong>${esc(str(get(mvp, "name")))}</strong>${get(mvp, "mine") === true ? ` <em>${t("（是你的球员！）", "(your player!)")}</em>` : ""}</p>`
    : "";
  const rows = bounded(get(report, "players"), 1000).filter((pl) => record(pl)).slice(0, 8).map((pl) =>
    `<tr><td class="mtr-name">${esc(str(get(pl, "name")))} <small>${esc(str(get(pl, "pos")))}</small></td><td>${count(get(pl, "gp"))}</td><td class="mtr-min">${fin(get(pl, "mpg"))}</td><td><b>${fin(get(pl, "ppg"))}</b></td><td>${fin(get(pl, "rpg"))}</td><td>${fin(get(pl, "apg"))}</td></tr>`).join("");
  const table = rows
    ? `<p class="mtr-note">${t("球员数据含季后赛", "Player stats include the playoffs")}</p><div class="mtr-scroll"><table class="mtr-table"><thead><tr><th>${t("球员", "Player")}</th><th>${t("场", "GP")}</th><th class="mtr-min">${t("分钟", "MIN")}</th><th>${t("得分", "PTS")}</th><th>${t("篮板", "REB")}</th><th>${t("助攻", "AST")}</th></tr></thead><tbody>${rows}</tbody></table></div>`
    : "";
  const star = record(get(report, "star"));
  const starLine = star ? `<p>${t("本季球队核心", "Team leader")}：<strong>${esc(str(get(star, "name")))}</strong> ${fin(get(star, "ppg"))} PTS / ${fin(get(star, "rpg"))} REB / ${fin(get(star, "apg"))} AST</p>` : "";
  const rank = count(get(report, "rank"));
  const teams = count(get(report, "teams"));
  return `<h4>${t("赛季报告", "Season report")}</h4>
    <p class="mtr-head"><strong>${esc(t(...finish))}</strong> · ${count(get(report, "w"))}${t("胜", "W")} ${count(get(report, "l"))}${t("负", "L")}${rank && rank <= teams ? ` · ${t(`联盟第 ${rank}/${teams}`, `Rank ${rank}/${teams}`)}` : ""}</p>
    ${mvpLine}${starLine}
    <div class="mtg-row">${objectivesHtml(get(report, "objectives"), lang)}</div>
    ${goldLine}${table}`;
}
