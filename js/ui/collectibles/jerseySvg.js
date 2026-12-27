/**
 * Original 2D jersey art (J2 placeholder): a silhouette FAMILY + colours + number, drawn as SVG. One function renders every
 * jersey in the game, so adding a jersey is data, not another picture. No logos, no wordmarks, no signatures.
 *
 * A template with `number: null` (an exchange jersey: the data states no number) draws none rather than a guessed one.
 * Pure: returns a string, no DOM, no storage.
 */
import { UNIFORM_FAMILIES } from "../../collectibles/jerseyEras.js";
import { esc } from "../../core/html.js";

// Only real CSS hex lengths (3/4/6/8); a 5/7-digit value is not a colour.
const HEX = /^#(?:[0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;
const colour = (c, fallback) => (typeof c === "string" && HEX.test(c) ? c : fallback);
const num = (n) => Math.round(n * 10) / 10;
// Corrupt-input guards (B421): a throwing getter reads as absent, never crashes the art.
const get = (o, k) => { try { return o?.[k]; } catch { return undefined; } };
const str = (v) => (typeof v === "string" ? v : "");

/** The jersey + shorts as a standalone SVG (viewBox 0 0 64 96). */
export function jerseySvg(template, opts = {}) {
  const rawSize = get(opts, "size");
  // A corrupt size (negative/zero/huge) must not fabricate invalid dimensions.
  const size = Number.isFinite(rawSize) && rawSize > 0 && rawSize <= 1024 ? rawSize : 96;
  const label = str(get(opts, "label"));
  const family = get(template, "family");
  const fam = (typeof family === "string" && Object.hasOwn(UNIFORM_FAMILIES, family) ? UNIFORM_FAMILIES[family] : null) || UNIFORM_FAMILIES.oversized_2000s;
  const colors = get(template, "colors");
  const primary = colour(get(colors, "primary"), "#1A3A2A");
  const secondary = colour(get(colors, "secondary"), "#F3EFE4");
  const trim = colour(get(colors, "trim"), "#FFFFFF");

  const hw = 11 + 9 * fam.body; // half chest width
  const sx = hw * 0.62; // strap outer offset
  const strap = 3 + 4 * fam.armhole;
  const body = `M${num(32 - sx)} 6 L${num(32 - sx + strap)} 6 Q32 24 ${num(32 + sx - strap)} 6 L${num(32 + sx)} 6 L${num(32 + hw)} 24 L${num(32 + hw - 1)} 56 L${num(32 - hw + 1)} 56 L${num(32 - hw)} 24 Z`;
  const sw = hw * (0.78 + 0.2 * fam.shorts); // shorts half width
  const len = 12 + 18 * fam.shorts;
  const shorts = `M${num(32 - sw)} 58 H${num(32 + sw)} V${num(58 + len)} H35 V${num(58 + len - 8)} H29 V${num(58 + len)} H${num(32 - sw)} Z`;
  const rawNumber = get(template, "number");
  const text = typeof rawNumber === "string" && /^[0-9]{1,2}$/.test(rawNumber) ? rawNumber
    : Number.isInteger(rawNumber) && rawNumber >= 0 && rawNumber <= 99 ? String(rawNumber) : "";
  const shown = text !== "";
  const name = label || str(get(get(template, "label"), "zh")) || str(get(template, "playerName"));

  return `<svg class="jersey-svg" viewBox="0 0 64 96" width="${size * (2 / 3)}" height="${size}" role="img" aria-label="${esc(name)}">
    <path d="${shorts}" fill="${secondary}" stroke="#1a1a1a" stroke-width="1.2" stroke-linejoin="round"/>
    <path d="${body}" fill="${primary}" stroke="#1a1a1a" stroke-width="1.2" stroke-linejoin="round"/>
    <path d="M${num(32 - sx + strap)} 6 Q32 24 ${num(32 + sx - strap)} 6" fill="none" stroke="${trim}" stroke-width="1.6"/>
    <path d="M${num(32 - sx)} 6 L${num(32 - hw)} 24 M${num(32 + sx)} 6 L${num(32 + hw)} 24" fill="none" stroke="${trim}" stroke-width="1.6"/>
    <path d="M${num(32 - hw + 1)} 56 H${num(32 + hw - 1)}" stroke="${trim}" stroke-width="1.4"/>
    ${shown ? `<text x="32" y="43" text-anchor="middle" font-family="Impact, 'Arial Black', sans-serif" font-size="${text.length > 1 ? 17 : 20}" fill="${trim}" stroke="${secondary}" stroke-width="0.8" paint-order="stroke">${esc(text)}</text>` : ""}
  </svg>`;
}
