/**
 * Player Reborn: the retirement screen and the collection room of retired heroes (R3, first version: no animation).
 * Reads only the frozen record (js/reborn/retirement.js legacyRecord); never the live run, so the same view shows a hero
 * who has just retired and one retired three careers ago. Whatever the record lists in `unknown` is said, not filled in.
 */
import { SKILL_PACKS } from "../../data/skills.js";
import { esc } from "../../core/html.js";
import { skillNameL } from "../../i18n.js";
import { clubCode } from "../../reborn/clubLabel.js";
import { milestoneName } from "../../reborn/milestones.js";
import { CUSTOM_ATTRIBUTES } from "../../reborn/customPlayer.js";
import { ATTRIBUTE_LABEL } from "./customBuilder.js";

const L = (zh, en, lang) => (lang === "en" ? en : zh);
const per = (v, gp) => (gp > 0 ? (v / gp).toFixed(1) : "—");
const nameOf = (rec, lang) => esc((lang === "en" ? rec.identity.nameEn : rec.identity.name) || rec.identity.name || "—");
/** Season year 1997 is the 1996-97 season: "1996–97". */
const seasonLabel = (y) => `${y - 1}–${String(y).slice(-2)}`;
/** "1996–97 → 2009–10", or just "1996–97" for a one-season career. */
const spanOf = (rec) => {
  const first = rec.seasons[0]?.year ?? rec.retiredYear;
  const last = rec.seasons.at(-1)?.year ?? rec.retiredYear;
  return first === last ? seasonLabel(first) : `${seasonLabel(first)} → ${seasonLabel(last)}`;
};

function statTile(value, label) {
  return `<div class="reborn-legacy-stat"><strong>${esc(String(value))}</strong><span>${esc(label)}</span></div>`;
}

function ratingsTable(rec, lang) {
  const retire = rec.cards?.retire?.ratings || {};
  const peak = rec.ovr.peakYear != null && rec.ovr.peakYear !== rec.retiredYear ? rec.cards?.peak?.ratings || null : null;   // same season: one column, not two equal ones
  const head = `<tr><th></th><th>${L("退役", "Retired", lang)}</th>${peak ? `<th>${L("巅峰", "Peak", lang)} ${seasonLabel(rec.ovr.peakYear)}</th>` : ""}</tr>`;
  const rows = CUSTOM_ATTRIBUTES.filter((k) => Number.isFinite(retire[k])).map((k) => {
    const [zh, en] = ATTRIBUTE_LABEL[k];
    return `<tr><th scope="row">${esc(L(zh, en, lang))}</th><td>${retire[k]}</td>${peak ? `<td>${peak[k] ?? "—"}</td>` : ""}</tr>`;
  });
  return `<table class="reborn-legacy-ratings">${head}${rows.join("")}</table>`;
}

function seasonTable(rec, lang) {
  const head = `<tr><th>${L("赛季", "Season", lang)}</th><th>${L("球队", "Team", lang)}</th><th>${L("出场", "GP", lang)}</th><th>${L("得分", "PPG", lang)}</th><th>${L("篮板", "RPG", lang)}</th><th>${L("助攻", "APG", lang)}</th></tr>`;   // peak and final OVR are the tiles above
  const rows = rec.seasons.map((s) => `<tr><td>${seasonLabel(s.year)}</td><td>${s.team ? esc(clubCode(s.team, s.year)) : "—"}</td><td>${s.gp}</td><td>${per(s.pts, s.gp)}</td><td>${per(s.reb, s.gp)}</td><td>${per(s.ast, s.gp)}</td></tr>`);
  return `<table class="reborn-legacy-seasons">${head}${rows.join("")}</table>`;
}

/** The career review of one retired hero. `actions` is the button row the caller wants under it. */
export function retirementHtml({ record, lang = "zh", actions = "" } = {}) {
  if (!record) return "";
  const rec = record;
  const titles = rec.honors.filter((h) => h.type === "champion");
  const finals = rec.honors.filter((h) => h.type === "finalist");
  const span = spanOf(rec);
  const honors = [
    titles.length ? `<li>${L("总冠军", "Champion", lang)} ×${titles.length}: ${titles.map((h) => seasonLabel(h.year)).join(", ")}</li>` : "",
    finals.length ? `<li>${L("总决赛落败", "Finals loss", lang)} ×${finals.length}: ${finals.map((h) => seasonLabel(h.year)).join(", ")}</li>` : "",
    `<li class="reborn-legacy-unknown">${L("个人奖项：未记录（重生模式暂无个人奖项评选）", "Individual awards: not recorded (Reborn has no award voting yet)", lang)}</li>`,
  ].join("");
  const skills = rec.skills.filter((id) => SKILL_PACKS[id]).map((id) => {
    const awakened = rec.awakened.find((a) => a.skillId === id);
    return `<li>${esc(skillNameL(SKILL_PACKS[id].name, lang === "en" ? "en" : "zh"))}${awakened ? ` <small>${L("觉醒", "awakened", lang)}${awakened.season ? ` ${seasonLabel(awakened.season)}` : ""}</small>` : ""}</li>`;
  }).join("");
  const firsts = rec.milestones.filter((m) => m.kind !== "game").map((m) => `<li>${esc(milestoneName(m, lang))}${m.year ? ` <small>${seasonLabel(m.year)}</small>` : ""}</li>`).join("");
  const rivals = rec.rivals.map((r) => `<li>${esc((lang === "en" ? r.nameEn : r.name) || r.name || r.bref || "—")} <small>${r.games} ${L("场交锋", "meetings", lang)}</small></li>`).join("");
  const mentor = rec.mentor ? `<p>${L("导师", "Mentor", lang)}: ${esc((lang === "en" ? rec.mentor.nameEn : rec.mentor.name) || rec.mentor.name)}</p>` : "";
  const unknownOvr = rec.ovr.unknownSeasons.length
    ? `<p class="reborn-legacy-unknown">${L(`早期 ${rec.ovr.unknownSeasons.length} 个赛季的 OVR 没有记录（这个存档早于赛季快照），巅峰 OVR 只在有记录的赛季里比较。`, `The OVR of ${rec.ovr.unknownSeasons.length} early season(s) was not recorded (the save predates season snapshots); the peak compares recorded seasons only.`, lang)}</p>`
    : "";
  return `<section class="reborn-legacy" data-legacy="${esc(rec.id)}">
    <p class="reborn-legacy-kicker">REBORN · CAREER LEGACY</p>
    <h2>${L("一个时代的结束", "The end of an era", lang)}</h2>
    <div class="reborn-legacy-hero">${rec.look ? "<div data-reborn-avatar></div>" : ""}<div>
      <h3>${nameOf(rec, lang)}${rec.sandbox ? ` <span class="reborn-legacy-badge">${L("自由沙盒", "Sandbox", lang)}</span>` : ""}</h3>
      <p>${span} · ${rec.seasonsPlayed} ${L("个赛季", rec.seasonsPlayed === 1 ? "season" : "seasons", lang)}${rec.age != null ? ` · ${L("退役年龄", "retired at", lang)} ${rec.age}` : ""}</p>
      <p>${rec.teams.map((t) => esc(clubCode(t, rec.retiredYear))).join(" → ")}</p>
    </div></div>
    <div class="reborn-legacy-stats">
      ${statTile(rec.totals.pts, L("总得分", "Points", lang))}${statTile(rec.totals.reb, L("总篮板", "Rebounds", lang))}${statTile(rec.totals.ast, L("总助攻", "Assists", lang))}
      ${statTile(rec.totals.games, L("出场", "Games", lang))}${statTile(titles.length, L("总冠军", "Titles", lang))}
      ${statTile(rec.ovr.peak ?? "—", L("巅峰 OVR", "Peak OVR", lang))}${statTile(rec.ovr.retire, L("退役 OVR", "Final OVR", lang))}
    </div>
    ${unknownOvr}
    <h3>${L("职业荣誉", "Honours", lang)}</h3><ul>${honors}</ul>
    <h3>${L("历年数据", "Season by season", lang)}</h3>${seasonTable(rec, lang)}
    <h3>${L("能力快照", "Ratings", lang)}</h3>${ratingsTable(rec, lang)}
    ${skills ? `<h3>${L("技能", "Skills", lang)}</h3><ul>${skills}</ul>` : ""}
    ${firsts ? `<h3>${L("职业里程碑", "Milestones", lang)}</h3><ul>${firsts}</ul>` : ""}
    ${rivals ? `<h3>${L("宿敌", "Rivals", lang)}</h3><ul>${rivals}</ul>` : ""}
    ${mentor}
    <p class="reborn-legacy-note">${L("纪念球员卡仅供收藏，不进入任何竞技模式。", "The memorial card is for the collection only; it does not enter any competitive mode.", lang)}</p>
    ${actions}
  </section>`;
}

/** The collection room on the creation screen: one row per retired hero, newest first. "" when the account has none. */
export function legendsRoomHtml({ legends = [], lang = "zh" } = {}) {
  if (!legends.length) return "";
  const rows = [...legends].reverse().map((r) => `<li><button type="button" class="btn" data-reborn-legend="${esc(r.id)}">${nameOf(r, lang)} · ${spanOf(r)} · ${r.totals.pts} ${L("分", "pts", lang)}${r.honors.some((h) => h.type === "champion") ? " 🏆" : ""}</button></li>`).join("");
  return `<section class="reborn-legends"><h3>${L("退役球员收藏室", "Retired legends", lang)} (${legends.length})</h3><ul>${rows}</ul></section>`;
}
