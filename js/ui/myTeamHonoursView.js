/**
 * Honours Room (pure HTML). ONE chronological list: each season appears exactly once, newest first. A champion row opens
 * to show the five who started that season — but only when the record actually holds that lineup. Older seasons
 * (saved before lineups were recorded) show just their real result; nothing is rebuilt from today's collection.
 */
import { photoImg } from "../data/photo.js";
import { SLOT_ORDER } from "../myteam/courtSlots.js";
import { recordLineup, seasonRecordSummary } from "../myteam/seasonRecord.js";
import { myTeamSeasonLine } from "./myWorldView.js";
import { esc, displayName } from "./myTeamViewKit.js";
import { TL } from "../i18n.js";

// Corrupt-input guards (B422, B438): a throwing getter reads as missing, counts are
// real finite numbers only (they interpolate unescaped into the note line, so
// a string count was HTML injection), and a damaged season/lineup renders the
// existing empty/plain shape instead of throwing or fabricating a result.
const read = (fn, fallback) => {
  try {
    return fn();
  } catch {
    return fallback;
  }
};
const countOf = (fn) => {
  const v = read(fn, null);
  return Number.isFinite(v) ? Math.max(0, Math.floor(v)) : 0;
};

/** The recorded five in court order, each as a player-like object for photoImg (it only needs bref/season/team/name). */
function lineupFigures(record, lang) {
  const byPos = new Map(recordLineup(record).map((e) => [e.pos, e]));
  const entries = SLOT_ORDER.map((pos) => byPos.get(pos)).filter(Boolean);
  const ordered = entries.length === SLOT_ORDER.length ? entries : recordLineup(record); // two on one position: keep recorded order
  if (!ordered.length) return "";
  const figs = ordered.map((e) => `<li class="mtc-five-card" data-card="${esc(e.id)}">
      <span class="mtc-five-photo">${photoImg({ id: e.id, bref: e.bref, name: e.name, season: e.season, team: e.team }, "headshot")}</span>
      <span class="mtc-five-name">${esc(displayName(e, lang))}</span>
      <span class="mtc-five-meta">${esc(e.pos)} · OVR ${esc(e.ovr)}</span>
    </li>`).join("");
  return `<ul class="mtc-five" aria-label="${TL(lang, "当年首发五虎", "Starting five that season")}">${figs}</ul>`;
}

function seasonRow(r, lang) {
  // Only a real timestamp is a date: "junk" rendered "Invalid Date" and `true`
  // rendered 1970. Only a real `true` is a champion: "yes"/1 fabricated a cup.
  const at = r.finishedAt;
  const when = Number.isFinite(at) && at > 0 ? new Date(at) : null;
  const date = when && !Number.isNaN(when.getTime()) ? when.toLocaleDateString(lang === "en" ? "en-US" : "zh-CN") : "";
  const line = `${date ? `${esc(date)} · ` : ""}${myTeamSeasonLine(r, lang)}`;
  if (r.champion !== true) return `<li class="mtc-season">${line}</li>`;
  const five = read(() => lineupFigures(r, lang), "");
  return five
    ? `<li class="mtc-season is-champion"><details><summary><span class="mtc-cup" aria-hidden="true">🏆</span><span class="mtc-season-line">${line}</span><span class="mtc-more">${TL(lang, "当年首发", "Starting five")}</span></summary>${five}</details></li>`
    : `<li class="mtc-season is-champion"><span class="mtc-cup" aria-hidden="true">🏆</span> ${line}</li>`;
}

export function honoursHtml(s, lang) {
  // Only a record state holds honours (an array carrying seasons/counts is not
  // one), and the seasons scan is bounded and trap-safe: a huge list renders
  // at most 1000 rows, a Proxy list reads as the existing empty state.
  const state = s && typeof s === "object" && !Array.isArray(s) ? s : null;
  const raw = state ? read(() => state.seasons, null) : null;
  const bounded = read(() => (Array.isArray(raw) ? raw.slice(0, 1000) : []), []);
  const seasons = bounded.filter((r) => r && typeof r === "object" && !Array.isArray(r));
  if (!seasons.length) {
    return `<section class="mtc-card"><h3>${TL(lang, "王朝荣誉", "Dynasty Honours")}</h3>
      <p class="mtc-empty">${TL(lang, "还没有赛季记录。打完一个我的赛季，战绩与冠军会出现在这里。", "No season records yet. Finish a My Team season and your results and titles will show up here.")}</p></section>`;
  }
  const formats = read(() => ["quick", "full"].filter((v) => seasons.some((r) => r?.variant === v)).map((v) => esc(seasonRecordSummary(seasons, v, lang))).join(" · "), "");
  const playoffs = countOf(() => state.playoffs);
  const finals = countOf(() => state.finals);
  const played = countOf(() => state.played);
  return `<section class="mtc-card"><h3>${TL(lang, "王朝荣誉", "Dynasty Honours")}</h3>
    <ul class="mtc-honours-list">${seasons.map((r) => read(() => seasonRow(r, lang), "")).join("")}</ul>
    <p class="mtc-note">${TL(lang, `季后赛 ${playoffs} 次 · 总决赛 ${finals} 次 · 共打了 ${played} 个赛季`, `${playoffs} playoff runs · ${finals} Finals · ${played} seasons played`)}</p>
    ${formats ? `<p class="mtc-note">${formats}</p>` : ""}
  </section>`;
}
