/**
 * 时空对决 (free sandbox): any cards, any seasons, duplicates allowed —
 * five 1991 Jordans vs five 2006 Kobes is a valid matchup.
 * Only this mode lifts the one-person-per-roster rule.
 */
import { clonePlayer } from "../data/players.js";
import { applyEraParity, buildEraParityModel } from "../engine/eraParity.js";

export const SANDBOX_MIN = 5;
export const SANDBOX_MAX = 12;

let parityModel = null;
let parityModelPool = null;

// B317: key the cache on pool identity, not length — a same-length different pool used to
// silently reuse the stale model. Same array in, same cached model out; valid calls unchanged.
function parityModelFor(pool) {
  if (parityModelPool !== pool) {
    parityModel = buildEraParityModel(pool.filter((c) => c && typeof c === "object"));
    parityModelPool = pool;
  }
  return parityModel;
}

/** Sim and box score key by id, so every duplicate needs its own. */
function sandboxCopy(card, slot) {
  const copy = clonePlayer(card);
  copy.id = `${card.id}~sbx${slot}`;
  copy.sandboxSourceId = card.id;
  return copy;
}

/**
 * `max` / `unique` let other free modes reuse the picker (3v3 half-court: exactly 3, one copy of a
 * player per side). Defaults are the sandbox's own rules, unchanged.
 */
export function addToSide(side, card, opts = {}) {
  // B317: corrupt opts/side/card/max fall back to defaults or the module's existing throw —
  // NaN max used to disable the roster cap entirely.
  const { max: rawMax = SANDBOX_MAX, unique = false } = opts && typeof opts === "object" ? opts : {};
  const max = Number.isFinite(rawMax) ? rawMax : SANDBOX_MAX;
  const base = Array.isArray(side) ? side : [];
  if (!card || typeof card !== "object") throw new Error("缺少球员");
  if (base.length >= max) throw new Error(`每队最多 ${max} 人`);
  if (unique && base.some((c) => c?.id === card.id)) throw new Error("同一名球员每队只能选一次");
  return [...base, card];
}

export function removeFromSide(side, index) {
  return side.filter((_, i) => i !== index);
}

/** Fill a side with N copies of one card ("五个乔丹"). */
export function fillWithCopies(card, count = SANDBOX_MIN) {
  // B317: NaN/negative count used to yield an empty side, Infinity a full 12 — corrupt counts
  // fall back to the existing default instead of fabricating a roster size.
  if (!card || typeof card !== "object") throw new Error("缺少球员");
  const n = Number.isFinite(count) && count > 0 ? Math.min(SANDBOX_MAX, count) : SANDBOX_MIN;
  return Array.from({ length: n }, () => card);
}

/**
 * Match-ready team. `eraParity` fills stats the old eras never recorded
 * (blocks/steals before 1974, threes before 1980) on the match copies only.
 */
export function buildSandboxTeam(name, cards, opts = {}) {
  // B317: null opts/cards used to throw on destructuring/length, NaN min/max bypassed both
  // size checks (a 1-player team was buildable), NaN slotOffset collapsed every copy id to
  // ~sbxNaN. Corrupt values fall back to the sandbox defaults; null entries are dropped.
  const o = opts && typeof opts === "object" ? opts : {};
  const eraParity = o.eraParity ?? false;
  const pool = Array.isArray(o.pool) ? o.pool : [];
  const slotOffset = Number.isFinite(o.slotOffset) ? o.slotOffset : 0;
  const min = Number.isFinite(o.min) ? o.min : SANDBOX_MIN;
  const max = Number.isFinite(o.max) ? o.max : SANDBOX_MAX;
  const roster = (Array.isArray(cards) ? cards : []).filter((c) => c && typeof c === "object");
  if (roster.length < min) throw new Error(`每队至少 ${min} 人`);
  if (roster.length > max) throw new Error(`每队最多 ${max} 人`);
  // esc audit batch 1: the hand-typed side name flows into live team names, so strip
  // markup brackets at entry (a filter, not a reject — this is typed live, not a save).
  const safeName = String(name ?? "").replace(/[<>]/g, "");
  const model = eraParity && pool.length ? parityModelFor(pool) : null;
  const players = roster.map((card, i) => {
    const copy = sandboxCopy(card, slotOffset + i);
    return model ? applyEraParity(copy, model) : copy;
  });
  return { name: safeName, players, tacticId: "balanced", gold: 0, isCpu: false };
}
