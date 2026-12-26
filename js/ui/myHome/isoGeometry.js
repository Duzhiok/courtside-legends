/**
 * Isometric geometry for the My Home room (pure strings, no DOM). Floor cell (x, y) maps to the screen with
 * the back corner at the top; the left wall runs along y (x = 0), the right wall along x (y = 0). z is height in px.
 * Faces that point at the viewer are the one at y + d (lower left) and the one at x + w (lower right).
 */
export const TILE = 40; // half-width of one floor tile on screen
export const WALL_H = 170;
export const GRID = 6;
const OX = GRID * TILE + 10;
const OY = WALL_H + 14;
export const VIEW_W = GRID * TILE * 2 + 20;
export const VIEW_H = OY + GRID * TILE + 16;

const r1 = (n) => Math.round(n * 10) / 10;
// Corrupt-input guards (B433): only real finite numbers are geometry — a coerced string/boolean/array
// must not fabricate a position, and Symbol/BigInt/throwing shapes must not throw. Fills are a closed
// colour vocabulary (hex / none / transparent / rgb(a) with numeric channels) so a corrupt fill can
// never break out of its attribute; `extra` stays the caller's raw attribute string by design.
const fin = (v) => typeof v === "number" && Number.isFinite(v);
const HEX6 = /^#[0-9a-fA-F]{6}$/;
const FILL = /^(?:#[0-9a-fA-F]{3,8}|none|transparent|rgba?\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}\s*(?:,\s*(?:0|1|0?\.\d+)\s*)?\))$/;
const isFill = (v) => typeof v === "string" && FILL.test(v);
const extraStr = (v) => (typeof v === "string" ? v : "");
const get = (o, k) => { try { return o?.[k]; } catch { return undefined; } };
export const proj = (x, y, z = 0) => (fin(x) && fin(y) && fin(z) ? [OX + (x - y) * TILE, OY + ((x + y) * TILE) / 2 - z] : [NaN, NaN]);
const pts = (list) => {
  try {
    if (!Array.isArray(list) || !list.length || list.length > 256) return null;
    const out = [];
    for (const pt of list) {
      if (!Array.isArray(pt) || !fin(pt[0]) || !fin(pt[1]) || !(pt[2] === undefined || fin(pt[2]))) return null;
      out.push(proj(pt[0], pt[1], pt[2] || 0).map(r1).join(","));
    }
    return out.join(" ");
  } catch { return null; }
};

export function shade(hex, f) {
  if (typeof hex !== "string" || !HEX6.test(hex) || !fin(f) || f < 0) return "none";
  const n = parseInt(hex.slice(1), 16);
  const c = (v) => Math.max(0, Math.min(255, Math.round(v * f)));
  return `#${[(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => c(v).toString(16).padStart(2, "0")).join("")}`;
}

export const poly = (list, fill, extra = "") => {
  const points = isFill(fill) ? pts(list) : null;
  return points === null ? "" : `<polygon points="${points}" fill="${fill}" ${extraStr(extra)}/>`;
};

/** Plane y = const, spanning x0..x1 and z0..z1. */
export const faceL = (x0, x1, y, z0, z1, fill, extra = "") => poly([[x0, y, z0], [x1, y, z0], [x1, y, z1], [x0, y, z1]], fill, extra);
/** Plane x = const, spanning y0..y1 and z0..z1. */
export const faceR = (y0, y1, x, z0, z1, fill, extra = "") => poly([[x, y0, z0], [x, y1, z0], [x, y1, z1], [x, y0, z1]], fill, extra);

/** A solid box: top, lower-left face, lower-right face. `color` is the top colour. */
export function box(x, y, w, d, h, color, opts = {}) {
  if (![x, y, w, d, h].every(fin) || w < 0 || d < 0 || h < 0 || typeof color !== "string" || !HEX6.test(color)) return "";
  const o = opts && typeof opts === "object" && !Array.isArray(opts) ? opts : {};
  const z0 = fin(get(o, "z0")) ? get(o, "z0") : 0;
  const stroke = isFill(get(o, "stroke")) ? get(o, "stroke") : "#1b1b1b";
  const opacity = get(o, "opacity");
  const st = `stroke="${stroke}" stroke-width="1" stroke-linejoin="round"${fin(opacity) && opacity >= 0 && opacity < 1 ? ` opacity="${opacity}"` : ""}`;
  return [
    faceL(x, x + w, y + d, z0, z0 + h, shade(color, 0.8), st),
    faceR(y, y + d, x + w, z0, z0 + h, shade(color, 0.62), st),
    poly([[x, y, z0 + h], [x + w, y, z0 + h], [x + w, y + d, z0 + h], [x, y + d, z0 + h]], color, st),
  ].join("");
}

export const circleAt = (x, y, z, r, fill, extra = "") => {
  if (!fin(r) || r < 0 || !isFill(fill)) return "";
  const [sx, sy] = proj(x, y, z);
  return Number.isFinite(sx) ? `<circle cx="${r1(sx)}" cy="${r1(sy)}" r="${r}" fill="${fill}" ${extraStr(extra)}/>` : "";
};

/** A small gold trophy cup centred at a screen point. */
export const cupAt = (sx, sy, s = 1) => (fin(sx) && fin(sy) && fin(s) && s > 0
  ? `<g transform="translate(${r1(sx)} ${r1(sy)}) scale(${s})"><path d="M-6 -11h12v6q0 7-6 9-6-2-6-9z" fill="#e9c46a" stroke="#8a6a1f" stroke-width="1"/><path d="M-6 -9H-10q0 6 4 7M6 -9H10q0 6-4 7" fill="none" stroke="#8a6a1f" stroke-width="1.2"/><rect x="-1.5" y="4" width="3" height="4" fill="#c9a24a"/><rect x="-5" y="8" width="10" height="3" rx="1" fill="#8a5a24"/></g>` : "");

/** Wall-local drawing space: x runs along the wall in px, y runs down from the wall top. */
export function wallGroup(side, inner, cls = "") {
  if ((side !== "left" && side !== "right") || typeof inner !== "string") return "";
  const t = side === "left" ? `matrix(1 -0.5 0 1 ${r1(OX - TILE * GRID)} ${r1(OY + (TILE / 2) * GRID - WALL_H)})` : `matrix(1 0.5 0 1 ${r1(OX)} ${r1(OY - WALL_H)})`;
  const safeCls = typeof cls === "string" && /^[\w-]+(?: [\w-]+)*$/.test(cls) ? cls : "";
  return `<g transform="${t}"${safeCls ? ` class="${safeCls}"` : ""}>${inner}</g>`;
}

/** Local x of a wall position u (in tile units): the left wall is mirrored so the picture reads left-to-right. */
export const wallX = (side, u) => (!fin(u) || (side !== "left" && side !== "right") ? NaN : side === "left" ? (GRID - u) * TILE : u * TILE);
/** Local rect of a slot: { x, w } in px. */
export const slotRect = (slot) => {
  const side = get(slot, "side"), u = get(slot, "u"), w = get(slot, "w");
  if (!fin(u) || !fin(w)) return { x: 0, w: 0 };
  const a = wallX(side, u);
  const b = wallX(side, u + w);
  return Number.isFinite(a) && Number.isFinite(b) ? { x: Math.min(a, b), w: Math.abs(b - a) } : { x: 0, w: 0 };
};

/** Diamond outline of a floor footprint. */
export const footprintPoly = (x, y, w, d, fill, extra = "") =>
  [x, y, w, d].every(fin) && w >= 0 && d >= 0 ? poly([[x, y, 0.4], [x + w, y, 0.4], [x + w, y + d, 0.4], [x, y + d, 0.4]], fill, extra) : "";
