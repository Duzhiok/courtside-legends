/**
 * Player Cards v2 (Workstream A, Visual Quality Standard §4–5): ONE premium reusable
 * player-card template. Pure HTML builders, no DOM — tested in isolation.
 *
 * Layered structure (background / portrait / lighting-gradient overlay / rarity frame /
 * identity info / optional effect):
 *   .player-card.card-v2[.rarity-<tier>][.legend-season][.selected][.view-only]
 *     .card-face (aspect 3/4 — the portrait dominates the card face)
 *       .photo-wrap > img.card-portrait (photoImg, same source as everywhere — swappable)
 *       .card-face-shade (bottom gradient so the info stays readable)
 *       .card-ovr (OVR badge, top-right)
 *       .card-info (name + rarity tag + season · team · pos)
 *     .card-foot? (caller-supplied management UI: chips, buttons — collection only)
 *
 * Visuals only: OVR / skills / draw odds are never changed here — the helper only
 * receives an already-computed `ovr` and displays it. The rarity tag's identity tiers
 * come from the existing playerLegacyBadge (same tiers the old template used).
 * Shine is CSS-only and limited to myth + legend frames (one-time sweep, same as the
 * existing legend-season treatment); every other tier gets a distinct static frame.
 * The card-foot is NOT part of the face: onboarding cards render face-only, the
 * collection wall adds its management strip below the face.
 */
import { photoImg } from "../data/photo.js";
import { playerLegacyBadge } from "../data/playerLegacy.js";
import { esc } from "./myTeamViewKit.js";
import { TL } from "../i18n.js";

// Corrupt-input guards (B444): only real strings/numbers/true are read, so a
// corrupt card renders plain instead of coercing text, tiers or flags.
const isRecord = (v) => !!v && typeof v === "object" && !Array.isArray(v);
const field = (o, k) => { try { return isRecord(o) ? o[k] : undefined; } catch { return undefined; } };
const str = (v) => (typeof v === "string" && v ? v : "");

/** Rarity tier -> card frame class. "" = no tier (plain base frame). */
export function rarityFrameClass(badge) {
  const cls = str(field(badge, "cls"));
  return /^[a-z][a-z0-9-]*$/.test(cls) ? `rarity-${cls}` : "";
}

/** The badge's display label in the requested language. */
export function rarityLabel(badge, lang) {
  const label = str(field(badge, "label"));
  if (!label) return "";
  return lang === "en" ? str(field(badge, "labelEn")) || label : label;
}

/**
 * Career-phase labels (js/data/careerArc.js PHASE_LABEL) are Chinese-only data;
 * the card template localises them so the English UI has no Chinese residue.
 * Unknown labels pass through unchanged.
 */
const PHASE_LABEL_EN = Object.freeze({
  "新秀成长期": "Rising prospect",
  "上升期": "Ascending",
  "巅峰期": "Prime",
  "老将期": "Veteran",
  "生涯末期": "Late career",
});
export function careerPhaseLabelL(label, lang) {
  if (typeof label !== "string" || !label) return "";
  return lang === "en" && Object.prototype.hasOwnProperty.call(PHASE_LABEL_EN, label) ? PHASE_LABEL_EN[label] : label;
}

/** The card fields the badge/photo/meta may read, type-checked once. */
function cleanPlayer(p) {
  const season = field(p, "season");
  return {
    bref: str(field(p, "bref")) || undefined,
    name: str(field(p, "name")),
    season: Number.isFinite(season) ? season : str(season) || undefined,
    team: str(field(p, "team")),
    teamLabel: str(field(p, "teamLabel")),
    pos: str(field(p, "pos")),
    hiddenTier: str(field(p, "hiddenTier")) || undefined,
    twilight: field(p, "twilight") === true,
    breakthroughSkill: field(p, "breakthroughSkill") === true,
  };
}
const cleanOvr = (ovr) => (typeof ovr === "number" && Number.isFinite(ovr) ? ovr : undefined);

/**
 * The card face: portrait-first, identity overlaid on the bottom gradient.
 * `p` is a card-player record (same shape the old template used); `ovr` is the
 * already-computed OVR to display — it is never recomputed here.
 */
export function playerCardFaceHtml(p, opts = {}) {
  const o = isRecord(opts) ? opts : {};
  const ovr = cleanOvr(field(o, "ovr"));
  const lang = str(field(o, "lang")) || "zh";
  const card = cleanPlayer(p);
  const badge = playerLegacyBadge(card, ovr);
  const label = rarityLabel(badge, lang);
  const tag = label ? ` <span class="rarity-tag ${rarityFrameClass(badge).slice(7)}">${esc(label)}</span>` : "";
  const twilight = card.twilight
    ? ` <span class="tag-twilight">${TL(lang, "生涯末期", "Late career")}</span>`
    : "";
  const meta = [card.season, card.teamLabel || card.team || "", card.pos].filter(Boolean).join(" · ");
  return `<div class="card-face">${photoImg(card, "card-portrait")}<div class="card-face-shade" aria-hidden="true"></div><div class="card-ovr"><span>OVR</span><strong>${esc(ovr ?? "")}</strong></div><div class="card-info"><div class="name">${esc(card.name)}${tag}${twilight}</div><div class="meta">${esc(meta)}</div></div></div>`;
}

/**
 * The full card. `tag` is "div" (collection) or "button" (onboarding pick);
 * `attrs` is raw attribute markup the caller is responsible for escaping
 * (e.g. `type="button" data-pick="..."`); `extra` is the optional .card-foot
 * content (collection management strip). No foot is rendered when `extra` is "".
 */
export function playerCardHtml(p, opts = {}) {
  const o = isRecord(opts) ? opts : {};
  const ovr = cleanOvr(field(o, "ovr"));
  const lang = str(field(o, "lang")) || "zh";
  const tag = field(o, "tag") === "button" ? "button" : "div";
  const attrs = str(field(o, "attrs"));
  const extra = str(field(o, "extra"));
  const card = cleanPlayer(p);
  const badge = playerLegacyBadge(card, ovr);
  const cardStyle = str(field(badge, "cardStyle"));
  const safeStyle = /^[a-zA-Z0-9 :;.,#()%_-]+$/.test(cardStyle) ? cardStyle : "";
  const classes = [
    "player-card", "card-v2", rarityFrameClass(badge),
    safeStyle ? "legend-season" : "",
    card.breakthroughSkill ? "breakthrough-card" : "",
    field(o, "selected") === true ? "selected" : "", field(o, "viewOnly") === true ? "view-only" : "",
  ].filter(Boolean).join(" ");
  const styleAttr = safeStyle ? ` style="${safeStyle}"` : "";
  const foot = extra ? `<div class="card-foot">${extra}</div>` : "";
  return `<${tag} class="${classes}"${styleAttr}${attrs ? ` ${attrs}` : ""}>${playerCardFaceHtml(card, { ovr, lang })}${foot}</${tag}>`;
}
