import { icon } from "./icons.js";
import { teamNameL, TL } from "../../i18n.js";
import { crestHtml } from "./hq.js";
import { esc } from "./format.js";
import { stintSpan } from "../../career/stints.js";

/** Every value careerContract.js can write as an employment/stint reason (plus the status names). */
const REASON = {
  fired: ["被解雇", "Fired"],
  "trust-collapsed": ["信任破产被解雇", "Fired: trust collapsed"],
  "missed-goals": ["目标落空被解雇", "Fired: missed goals"],
  "two-bad-seasons": ["战绩低迷被解雇", "Fired: losing seasons"],
  departed: ["主动离队", "Walked away"],
  poached: ["被挖角", "Poached away"],
  retired: ["已退休", "Retired"],
};
for (const row of Object.values(REASON)) Object.freeze(row);
Object.freeze(REASON);

const read = (obj, key) => { try { return obj?.[key]; } catch { return undefined; } };
const isRecord = (v) => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v) => (typeof v === "string" ? v : "");
const count = (v) => (Number.isInteger(v) && v >= 0 ? v : 0);
const HEX6 = /^#[0-9a-fA-F]{6}$/;
/** Never leak a raw id to the player: unknown reasons fall back to a neutral "left the team". */
export const reasonLabel = (reason, lang) => {
  // B424: own-key real strings only -- ["fired"] / a toString object used to
  // coerce into a real label, a throwing toString threw.
  const row = typeof reason === "string" && Object.hasOwn(REASON, reason) ? REASON[reason] : null;
  return TL(lang, row?.[0] ?? "已离任", row?.[1] ?? "Left the team");
};

/** stint + { teamName, colors } -> one card in the career-so-far strip */
export function stintCardHtml(stint, ctx, lang = "zh") {
  // B424: a corrupt stint renders no card; corrupt fields fall back per-field
  // (championships used to interpolate unescaped -- raw HTML injection -- and
  // string/boolean stats fabricated a record, title pill and season count).
  if (!isRecord(stint)) return "";
  const wins = count(read(stint, "wins"));
  const losses = count(read(stint, "losses"));
  const championships = count(read(stint, "championships"));
  const seasonsIn = read(stint, "seasons");
  const seasons = Number.isInteger(seasonsIn) && seasonsIn >= 1 ? seasonsIn : 1;
  const reason = read(stint, "reason");
  const teamId = str(read(stint, "teamId"));
  const teamName = isRecord(ctx) ? str(read(ctx, "teamName")) : "";
  const colorsIn = isRecord(ctx) ? read(ctx, "colors") : null;
  // Only real hex colours reach crestHtml's style interpolation (hq.js).
  const colors = {};
  if (isRecord(colorsIn)) for (const k of ["primary", "secondary"]) { const v = read(colorsIn, k); if (typeof v === "string" && HEX6.test(v)) colors[k] = v; }
  const record = `${wins}-${losses}`;
  const titles = championships
    ? `<span class="tt-pill tt-pill-gold">${icon("trophy", { size: 13 })}×${championships}</span>`
    : "";
  return `<li class="tt-stint" data-reason="${esc(["departed", "poached", "retired"].includes(reason) ? reason : "fired")}">
    ${crestHtml(teamId, colors)}
    <span class="tt-stint-main">
      <strong>${esc(teamNameL(teamName || teamId, lang))}</strong>
      <span class="tt-stint-years">${esc(stintSpan({ startYear: read(stint, "startYear"), seasons }))} · ${esc(TL(lang, `${seasons} 个赛季`, `${seasons} seasons`))}</span>
    </span>
    <span class="tt-stint-stats"><b>${esc(record)}</b>${titles}<span class="tt-stint-reason">${esc(reasonLabel(reason, lang))}</span></span>
  </li>`;
}

/**
 * The "how it ended" banner. vm: { tierLabel, endingLabel, note?, tone, status }. `note` (retirement:
 * the age and whether it was your choice) replaces the usual sub-line.
 */
export function verdictHtml(vm, lang = "zh") {
  // B424: a corrupt vm renders no banner rather than fabricating an ending;
  // labels/note/status must be real strings, tone is whitelisted.
  if (!isRecord(vm)) return "";
  const tierLabel = str(read(vm, "tierLabel"));
  const endingLabel = str(read(vm, "endingLabel"));
  const note = str(read(vm, "note"));
  const status = str(read(vm, "status"));
  const toneIn = read(vm, "tone");
  const tone = ["success", "hard", "neutral"].includes(toneIn) ? toneIn : "neutral";
  const headline = tierLabel || endingLabel || TL(lang, "这一段执教结束了", "This chapter is over");
  const sub = note || (tierLabel && endingLabel ? endingLabel : "");
  return `<div class="tt-verdict" data-tone="${esc(tone)}" data-status="${esc(status)}">
    <span class="tt-verdict-ico">${icon(status === "fired" ? "briefcase" : status === "retired" && tone === "success" ? "trophy" : "flag", { size: 26 })}</span>
    <div>
      <p class="tt-kicker">${esc(reasonLabel(status, lang))}</p>
      <h3>${esc(headline)}</h3>
      ${sub ? `<p class="tt-verdict-sub">${esc(sub)}</p>` : ""}
    </div>
  </div>`;
}
