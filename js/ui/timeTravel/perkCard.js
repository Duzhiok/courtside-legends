/**
 * C5: the coach's level, XP bar and the four perk lines on career HQ. perkModel() / perkCardHtml()
 * are pure (unit-tested); createPerkCard() runs the "spend a point" click through the screen's commit.
 */
import { COACH_PERK_LINES, COACH_PERK_MAX_LEVEL } from "../../career/balance.js";
import { ensureCoachProfile, spendPerkPoint, xpToNextLevel } from "../../career/coachProfile.js";
import { PERK_LINE_INFO, perkEffectText, perkLevel } from "../../career/coachPerks.js";
import { $ } from "./dom.js";
import { esc } from "./format.js";
import { icon } from "./icons.js";
import { TL } from "../../i18n.js";

const LINE_ICONS = Object.freeze({ tactics: "chart", development: "users", negotiation: "briefcase", media: "chat" });

// B441 corrupt-input guards: valid input renders byte-identically; corrupt
// input falls back to the fresh-coach / empty shape and never fabricates a
// level, XP, perk points, or a spendable line. perkLevel() coerces with
// Number(), so perkModel hands it a sanitized perks map, not the raw save.
const isRecord = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const read = (o, k) => { try { return o?.[k]; } catch { return undefined; } };
const finite = (v) => typeof v === "number" && Number.isFinite(v);
const intAtLeast = (v, min) => (Number.isInteger(v) && v >= min ? v : null);

export function perkModel(root, lang = "zh") {
  let coach;
  try { coach = ensureCoachProfile(root); } catch { coach = ensureCoachProfile(null); }
  const level = intAtLeast(read(coach, "level"), 1) ?? 1;
  const xpValue = read(coach, "xp");
  const xp = finite(xpValue) && xpValue > 0 ? xpValue : 0;
  const points = intAtLeast(read(coach, "perkPoints"), 0) ?? 0;
  const next = xpToNextLevel(level);
  const rawPerks = read(coach, "perks");
  const perks = {};
  for (const id of COACH_PERK_LINES) {
    const v = isRecord(rawPerks) ? read(rawPerks, id) : undefined;
    perks[id] = Number.isInteger(v) && v >= 0 && v <= COACH_PERK_MAX_LEVEL ? v : 0;
  }
  return {
    level,
    xp: Math.floor(xp),
    next,
    progress: Math.min(1, xp / next),
    perkPoints: points,
    lines: COACH_PERK_LINES.map((id) => {
      const lineLevel = perkLevel({ perks }, id);
      return {
        id,
        label: PERK_LINE_INFO[id].label[lang === "en" ? 1 : 0],
        level: lineLevel,
        max: COACH_PERK_MAX_LEVEL,
        now: perkEffectText(id, lineLevel, lang),
        next: lineLevel < COACH_PERK_MAX_LEVEL ? perkEffectText(id, lineLevel + 1, lang) : "",
        canSpend: points > 0 && lineLevel < COACH_PERK_MAX_LEVEL,
      };
    }),
  };
}

function cleanLine(line) {
  if (!isRecord(line)) return null;
  const id = read(line, "id");
  const max = read(line, "max");
  if (typeof id !== "string" || !id || !Number.isInteger(max) || max < 1 || max > 100) return null;
  const text = (k) => (typeof read(line, k) === "string" ? read(line, k) : "");
  return {
    id, max,
    label: text("label"), now: text("now"), next: text("next"),
    level: intAtLeast(read(line, "level"), 0) ?? 0,
    canSpend: read(line, "canSpend") === true,
  };
}

function lineHtml(line, lang) {
  const pips = Array.from({ length: line.max }, (_, i) => `<i${i < line.level ? ' class="on"' : ""}></i>`).join("");
  const now = line.now || TL(lang, "尚未投入", "No points yet");
  const next = line.next ? TL(lang, `下一级：${line.next}`, `Next: ${line.next}`) : TL(lang, "已满级", "Maxed");
  const state = line.level >= line.max ? "owned" : line.canSpend ? "ready" : "locked";
  return `<button type="button" class="tt-asset tt-perk" data-perk="${esc(line.id)}" data-state="${state}"${line.canSpend ? "" : " disabled"}>
    <span class="tt-asset-ico">${icon(Object.hasOwn(LINE_ICONS, line.id) ? LINE_ICONS[line.id] : "star", { size: 20 })}</span>
    <span class="tt-asset-main">
      <strong>${esc(line.label)} <span class="tt-perk-pips" role="img" aria-label="${esc(`Lv.${line.level}/${line.max}`)}">${pips}</span></strong>
      <span>${esc(now)}</span>
      <span class="tt-faint">${esc(next)}</span>
    </span>
    ${line.canSpend ? `<span class="tt-asset-act">+1</span>` : ""}
  </button>`;
}

export function perkCardHtml(model, lang = "zh") {
  const m = isRecord(model) ? model : perkModel(null, lang);
  const level = intAtLeast(read(m, "level"), 1) ?? 1;
  const xpValue = read(m, "xp");
  const xp = finite(xpValue) && xpValue > 0 ? Math.floor(xpValue) : 0;
  const nextValue = read(m, "next");
  const next = finite(nextValue) && nextValue > 0 ? Math.floor(nextValue) : 0;
  const progressValue = read(m, "progress");
  const progress = finite(progressValue) ? Math.min(1, Math.max(0, progressValue)) : 0;
  const perkPoints = intAtLeast(read(m, "perkPoints"), 0) ?? 0;
  const rawLines = read(m, "lines");
  let lines = [];
  if (Array.isArray(rawLines)) {
    try { lines = rawLines.slice(0, 16).map(cleanLine).filter(Boolean); } catch { lines = []; }
  }
  const pct = Math.round(progress * 100);
  const points = perkPoints
    ? `<span class="tt-pill tt-pill-gold">${esc(TL(lang, `${perkPoints} 点天赋点可分配`, `${perkPoints} perk point${perkPoints === 1 ? "" : "s"} to spend`))}</span>`
    : "";
  return `<p class="tt-perk-level"><strong>Lv.${level}</strong> <span class="tt-faint">${esc(`${xp} / ${next} XP`)}</span> ${points}</p>
    <span class="tt-fund tt-perk-bar" role="img" aria-label="${esc(`XP ${pct}%`)}"><i style="width:${pct}%"></i></span>
    <p class="tt-faint">${esc(TL(lang, "每场比赛都给教练经验：赢球更多，爆冷再加，季后赛翻倍。每升一级得 1 点天赋点。", "Every game earns coach XP: more for a win, extra for an upset, double in the playoffs. Each level is one perk point."))}</p>
    <div class="tt-assets">${lines.map((line) => lineHtml(line, lang)).join("")}</div>`;
}

export function createPerkCard(opts) {
  const lang = read(opts, "lang");
  const commit = read(opts, "commit");
  const currentRootState = read(opts, "currentRootState");
  const onChangeValue = read(opts, "onChange");
  if (typeof lang !== "function" || typeof commit !== "function" || typeof currentRootState !== "function") {
    return { render() {}, wire() {} }; // corrupt deps: inert, never a half-wired card
  }
  const onChange = typeof onChangeValue === "function" ? onChangeValue : () => {};
  const safeLang = () => { try { return lang(); } catch { return "zh"; } };
  const el = (selector) => { try { return $(selector); } catch { return null; } };

  function render(root) {
    const l = safeLang();
    const title = el("#tt-perks-title");
    if (title) { try { title.innerHTML = `${icon("star", { size: 18 })}<h3>${esc(TL(l, "教练天赋", "Coach perks"))}</h3>`; } catch { /* missing/broken DOM: skip */ } }
    const body = el("#tt-perks-body");
    if (body) { try { body.innerHTML = perkCardHtml(perkModel(root, l), l); } catch { /* missing/broken DOM: skip */ } }
  }

  function wire() {
    const body = el("#tt-perks-body");
    if (!body || typeof read(body, "addEventListener") !== "function") return;
    body.addEventListener("click", (event) => {
      let line;
      try { line = event?.target?.closest?.("[data-perk]")?.dataset?.perk; } catch { return; }
      if (typeof line !== "string" || !Object.hasOwn(LINE_ICONS, line)) return;
      try {
        const root = currentRootState();
        commit({ ...root, coach: spendPerkPoint(ensureCoachProfile(root), line) }, TL(safeLang(), "无法分配天赋点", "Couldn't spend the perk point"), { full: false });
        render(currentRootState());
        onChange();
      } catch (error) {
        const message = typeof error?.message === "string" && error.message ? error.message : TL(safeLang(), "无法分配天赋点", "Couldn't spend the perk point");
        if (typeof alert === "function") alert(message);
      }
    });
  }

  return { render, wire };
}
