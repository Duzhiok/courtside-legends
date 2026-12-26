/**
 * Starting-five court (pure HTML). Each starter stands on the spot of his own position (courtSlots.js: looked up by
 * name, not by array index). The cards are big on purpose: the five players ARE the picture; the court is only
 * the stage behind them. Heights are fixed per breakpoint in myTeamClubhouse.css so cards never overlap or clip.
 */
import { overall } from "../data/players.js";
import { photoImg } from "../data/photo.js";
import { playerSlotPos } from "../engine/gameplan.js";
import { SLOT_ORDER, COURT_SLOTS, assignCourtSlots } from "../myteam/courtSlots.js";
import { esc, displayName } from "./myTeamViewKit.js";
import { TL } from "../i18n.js";

// B413 corrupt-input guards: only real typed fields reach the court. A corrupt summary/entry
// falls back to the existing empty-court / open-slot / no-bench shapes; coerced ratings,
// positions and names never fabricate an OVR, a spot or a label. Valid cards pass through
// byte-identical (the sanitized copy carries the same values).
const isRecord = (v) => typeof v === "object" && v !== null && !Array.isArray(v);
const read = (fn) => { try { return fn(); } catch { return undefined; } };
const RATING_KEYS = ["three", "mid", "paint", "scoring", "pass", "iq", "defense", "steal", "block", "rebound", "speed", "strength", "stamina", "clutch", "ovr2k"];
const TEXT_KEYS = ["name", "nameEn", "team", "pos", "playPos", "ratingSource", "bref", "photo"];

/** A card the court can stand: a record with a real non-empty string id, else null. */
function cleanCard(card) {
  if (!isRecord(card)) return null;
  const id = read(() => card.id);
  if (typeof id !== "string" || !id) return null;
  // Copy so corrupt-typed fields can be dropped without touching the caller's card; a
  // throwing getter anywhere degrades to the fields that read cleanly, one by one.
  let copy = read(() => ({ ...card }));
  if (!isRecord(copy)) {
    copy = {};
    for (const key of ["id", ...TEXT_KEYS, ...RATING_KEYS, "bref", "photo"]) {
      const value = read(() => card[key]);
      if (value !== undefined) copy[key] = value;
    }
  }
  copy.id = id;
  for (const key of RATING_KEYS) if (!Number.isFinite(copy[key])) delete copy[key];
  for (const key of TEXT_KEYS) if (typeof copy[key] !== "string") delete copy[key];
  // season is a numeric year on real cards (a string year also occurs): keep either real
  // type for the photo tooltip/decade, drop coerced objects/booleans.
  if (typeof copy.season !== "string" && !Number.isFinite(copy.season)) delete copy.season;
  return copy;
}

/** Unique clean cards from a corruptible list; corrupt/duplicate entries stand nowhere. */
function cleanCards(list, exclude = new Set()) {
  if (!Array.isArray(list)) return [];
  const seen = new Set(exclude);
  const out = [];
  for (const entry of list) {
    const card = cleanCard(entry);
    if (card && !seen.has(card.id)) { seen.add(card.id); out.push(card); }
  }
  return out;
}

function starterCard(card, pos, lang) {
  return `<div class="mtc-court-card" data-card="${esc(card.id)}" data-pos="${pos}">
    <span class="mtc-court-photo">${photoImg(card, "headshot")}</span>
    <span class="mtc-court-name">${esc(displayName(card, lang))}</span>
    <span class="mtc-court-meta"><b>${pos}</b> · OVR ${overall(card)}</span>
    <button type="button" class="btn small ghost mtc-swap-btn" data-act="swap" data-card="${esc(card.id)}">${TL(lang, "换人", "Swap")}</button>
  </div>`;
}

export function courtHtml(s, lang) {
  const summary = isRecord(s) ? s : {};
  const starters = cleanCards(read(() => summary.starters));
  const bench = cleanCards(read(() => summary.bench), new Set(starters.map((c) => c.id)));
  const placed = assignCourtSlots(starters, playerSlotPos, overall);
  const slots = SLOT_ORDER.map((pos) => {
    const { left, top } = COURT_SLOTS[pos];
    const card = placed[pos];
    const inner = card ? starterCard(card, pos, lang) : `<span class="mtc-court-empty">${pos} · ${TL(lang, "空缺", "Open")}</span>`;
    return `<div class="mtc-court-slot" data-slot="${pos}" style="left:${left}%;top:${top}%">${inner}</div>`;
  }).join("");
  const benchNote = bench.length
    ? TL(lang, `替补 ${bench.length} 人 · 点「换人」用替补换下首发`, `${bench.length} on the bench · tap Swap to bring one in`)
    : TL(lang, "没有替补可换 — 先在收藏里抽卡扩充名单", "No bench players to swap in — draw more cards to grow the roster");
  return `<section class="mtc-card mtc-court-sec">
    <div class="mtc-sec-head">
      <h3>${TL(lang, "我的首发五虎", "My Starting Five")}</h3>
      <button type="button" class="mtc-link" data-act="edit-lineup">${TL(lang, "调整阵容", "Edit lineup")}</button>
    </div>
    <div class="mtc-court" role="img" aria-label="${TL(lang, "首发五虎站位图", "Starting five court diagram")}">
      <div class="mtc-court-paint"></div><div class="mtc-court-arc"></div><div class="mtc-court-hoop"></div>
      ${slots}
    </div>
    <p class="tiny mtc-note">${benchNote}</p>
  </section>`;
}
