/** Small shared helpers for the time-travel views: language pick, escaping, tones, effect chips. */
import { esc } from "../../core/html.js";
import { TL } from "../../i18n.js";
export { esc };


// Corrupt-input guards (B435): clampPct keeps its pinned Number-coercion semantics (clampDedupe),
// but a throwing/Symbol value reads as the existing 0 default and corrupt bounds fall back to 0-100
// instead of printing NaN. Everywhere else only real finite numbers count; nothing fabricates a
// tone, tier, or chip from a string/boolean/Infinity.
const numOr = (value, fallback) => {
  try {
    const n = Number(value);
    return Number.isFinite(n) ? n : fallback;
  } catch {
    return fallback;
  }
};
const finite = (value) => (typeof value === "number" && Number.isFinite(value) ? value : null);

export const clampPct = (value, lo = 0, hi = 100) => {
  let n = 0;
  try { n = Number(value) || 0; } catch { n = 0; }
  return Math.max(numOr(lo, 0), Math.min(numOr(hi, 100), n));
};

/** "good" | "mid" | "bad" for a 0-100 gauge. `higherIsBetter=false` flips it (media pressure). */
export function gaugeTone(value, higherIsBetter = true) {
  const goodness = higherIsBetter === false ? 100 - clampPct(value) : clampPct(value);
  if (goodness >= 65) return "good";
  if (goodness >= 35) return "mid";
  return "bad";
}

/** Black or white text for a team-colour background (WCAG relative luminance). */
export function readableInk(hex) {
  const match = /^#?([0-9a-f]{6})$/i.exec(typeof hex === "string" ? hex : "");
  if (!match) return "#ffffff";
  const channels = [0, 2, 4].map((offset) => {
    const c = parseInt(match[1].slice(offset, offset + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  const luminance = 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
  return luminance > 0.42 ? "#0b1610" : "#ffffff";
}

/**
 * Consequence chips for a choice: direction + rough size, never the exact number (that would turn
 * a dilemma into arithmetic). Only the three meters the player can see are shown -- relationships
 * stay hidden on purpose, they are a slower, subtler consequence.
 *   tone: does this move help (good), hurt (bad), or just change (violet) the career?
 */
const EFFECT_ROWS = Object.freeze([
  { key: "trust", zh: "信任", en: "Trust", tone: (v) => (v > 0 ? "good" : "bad") },
  { key: "mediaPressure", alt: "pressure", zh: "压力", en: "Pressure", tone: (v) => (v > 0 ? "bad" : "good") },
  { key: "divergence", zh: "时间线", en: "Timeline", tone: () => "violet" },
  { key: "knowledge", zh: "未来知识", en: "Foresight", tone: (v) => (v > 0 ? "good" : "warn") },
].map((row) => Object.freeze(row)));

export function magnitudeTier(value) {
  const size = Math.abs(finite(value) ?? 0);
  if (size === 0) return 0;
  if (size <= 2) return 1;
  if (size <= 5) return 2;
  return 3;
}

export function effectChipsHtml(effects, lang = "zh") {
  if (!effects || typeof effects !== "object" || Array.isArray(effects)) return "";
  const words = TL(lang, ["", "小幅", "明显", "大幅"], ["", "slightly", "clearly", "sharply"]);
  const chips = [];
  for (const row of EFFECT_ROWS) {
    let raw = null;
    try { raw = finite(effects[row.key]) ?? (row.alt ? finite(effects[row.alt]) : null); } catch { raw = null; }
    if (raw === null) continue;
    const tier = magnitudeTier(raw);
    if (!tier) continue;
    const up = raw > 0;
    const arrows = (up ? "▲" : "▼").repeat(tier);
    const name = TL(lang, row.zh, row.en);
    const spoken = `${name} ${words[tier]}${TL(lang, up ? "上升" : "下降", up ? " up" : " down")}`;
    chips.push(
      `<span class="tt-eff tt-eff-${row.tone(raw)}" title="${esc(spoken)}"><span class="tt-eff-name">${esc(name)}</span><span class="tt-eff-arrows" aria-hidden="true">${arrows}</span><span class="tt-sr">${esc(spoken)}</span></span>`,
    );
  }
  return chips.length ? `<span class="tt-effects">${chips.join("")}</span>` : "";
}
