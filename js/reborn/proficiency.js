/**
 * Skills M2: signature-move PROFICIENCY. Five levels per move, earned only by real use in real games (the engine's own per-game counts),
 * settled once per game, capped per game, with a hard top level. Pure rules, no DOM, no dice.
 *
 * - XP per game per move = 2 per fired use + 1 per make, capped at XP_GAME_CAP (= the most one game can honestly produce: 2 uses and
 *   2 makes under the shared budget). Refused attempts never count (the engine did not fire them).
 * - Thresholds come from measured pace (scripts/measure/proficiency-pace.mjs, 16 real seasons): a regular who carries ONE move uses it
 *   ~1.84 times and makes ~1.12 a game, ~390 XP a season: Lv2 in ~21 games, Lv3 in ~0.75 season, Lv4 in ~1.8, Lv5 in ~3.8. Spread over
 *   three moves the shared budget makes each one ~3x slower: specialising is the choice.
 * - A level changes ONE thing, and only slightly: the move's make boost, +PROFICIENCY_BOOST_PER_LEVEL per level above 1 (Lv5 = +0.04 on a
 *   move that already adds +0.22..0.30). It never changes the budget (still 2 a game), the stamina, or the rest of the engine.
 * - No retroactive XP: an existing run starts every move at Lv1 / 0 XP.
 */
import { PROFICIENCY_BOOST_PER_LEVEL } from "../data/skills.js";

export { PROFICIENCY_BOOST_PER_LEVEL };

// Rows frozen too (B393): progressOf hands a row to the screen, and a
// rewritten threshold would corrupt every later level lookup.
export const PROFICIENCY_LEVELS = Object.freeze([
  { level: 1, xp: 0, zh: "初学", en: "Novice" },
  { level: 2, xp: 100, zh: "熟练", en: "Proficient" },
  { level: 3, xp: 300, zh: "精通", en: "Expert" },
  { level: 4, xp: 700, zh: "大师", en: "Master" },
  { level: 5, xp: 1500, zh: "传奇", en: "Legend" },
].map((row) => Object.freeze(row)));
export const MAX_LEVEL = PROFICIENCY_LEVELS.length;
export const MAX_XP = PROFICIENCY_LEVELS[MAX_LEVEL - 1].xp;
export const XP_PER_USE = 2;
export const XP_PER_MAKE = 1;
export const XP_GAME_CAP = 6;

// B393: a throwing getter is corrupt data, not a crash — read each field
// in isolation so one bad field loses only itself.
const read = (obj, key) => { try { return obj?.[key]; } catch { return undefined; } };
const isRecord = (v) => Boolean(v) && typeof v === "object" && !Array.isArray(v);

/** XP one game gives one move from the engine's counts `{ u, m }`: bounded, makes never above uses, garbage in -> 0. */
export function gameXp(counts) {
  const rawU = read(counts, "u");
  const rawM = read(counts, "m");
  const u = Number.isFinite(rawU) ? Math.max(0, Math.floor(rawU)) : 0;
  const m = Number.isFinite(rawM) ? Math.max(0, Math.min(Math.floor(rawM), u)) : 0;
  return Math.min(XP_GAME_CAP, XP_PER_USE * u + XP_PER_MAKE * m);
}

export const clampXp = (xp) => (Number.isFinite(xp) ? Math.max(0, Math.min(MAX_XP, Math.floor(xp))) : 0);

/** The level (1..5) a total XP is worth. */
export function levelOf(xp) {
  const x = clampXp(xp);
  let level = 1;
  for (const row of PROFICIENCY_LEVELS) if (x >= row.xp) level = row.level;
  return level;
}

/** Everything the screen needs about one move's proficiency. `next` is null at the top level. */
export function progressOf(xp) {
  const x = clampXp(xp);
  const level = levelOf(x);
  const row = PROFICIENCY_LEVELS[level - 1];
  const next = level < MAX_LEVEL ? PROFICIENCY_LEVELS[level] : null;
  return { level, xp: x, name: row, next, toNext: next ? next.xp - x : 0, maxed: !next, boost: boostOf(level) };
}

/** The make-boost a level adds to the move (0 at Lv1). The ONLY thing a level changes. */
export const boostOf = (level) => Math.round(PROFICIENCY_BOOST_PER_LEVEL * ((Number.isFinite(level) ? Math.max(1, Math.min(MAX_LEVEL, Math.floor(level) || 1)) : 1) - 1) * 1000) / 1000;

// B339: own-key reads/writes, so a move id like "constructor"/"__proto__"
// keeps its XP instead of reading (or vanishing into) the prototype.
// B393: the stored value is clamped on read, so corrupt negative XP can
// never eat a real gain. A throwing getter propagates to the caller, which
// isolates it per entry — it must not read as 0 and fabricate a level-up.
const ownXp = (map, id) => (Object.hasOwn(map, id) && Number.isFinite(map[id]) ? clampXp(map[id]) : 0);
const setOwn = (map, id, value) => Object.defineProperty(map, id, { value, writable: true, enumerable: true, configurable: true });

/**
 * Add one settled game to an `xp` map. Returns a new map; moves that did nothing keep their entry untouched.
 * `boost` (Skills M3a, a week of practice): `{ skillId, multiplier }` scales that ONE move's XP for the game, the per-game cap included.
 */
export function addGameXp(xp, sig, boost = null) {
  // Per-entry copy (B393): one throwing getter drops only its own entry
  // instead of crashing the whole settle. Enumerable own keys, as spread did.
  const out = {};
  if (isRecord(xp)) {
    for (const key of Reflect.ownKeys(xp)) {
      try {
        if (Object.getOwnPropertyDescriptor(xp, key)?.enumerable) setOwn(out, key, xp[key]);
      } catch { /* corrupt entry: dropped, the rest of the map survives */ }
    }
  }
  const boostId = read(boost, "skillId");
  const boostMult = read(boost, "multiplier");
  for (const id of Object.keys(isRecord(sig) ? sig : {})) {
    let counts;
    try { counts = sig[id]; } catch { continue; }
    // A corrupt multiplier is no boost, never a wipe and never a windfall:
    // Infinity used to clamp back to 0 and erase the move's XP, and a huge
    // finite value (1e100) fabricated a maxed move in one game. The only
    // legal boost is study's x1.5, so anything past x2 is corrupt.
    const factor = boostId === id && Number.isFinite(boostMult) && boostMult > 1 && boostMult <= 2 ? boostMult : 1;
    const gained = Math.round(gameXp(counts) * factor);
    if (gained > 0) setOwn(out, id, clampXp(ownXp(out, id) + gained));
  }
  return out;
}

/** The moves that gained a level between two `xp` maps: `[{ skillId, from, to }]` (the moment the screen has to announce). */
export function levelUps(before, after) {
  const prev = isRecord(before) ? before : {};
  const next = isRecord(after) ? after : {};
  const rows = [];
  for (const skillId of Object.keys(next)) {
    try {
      const row = { skillId, from: levelOf(ownXp(prev, skillId)), to: levelOf(ownXp(next, skillId)) };
      if (row.to > row.from) rows.push(row);
    } catch { /* unreadable entry: no announcement is fabricated for it */ }
  }
  return rows;
}

/** `{ move: level }` for the moves above Lv1 (what the engine reads from his card; empty when nothing has leveled). */
export function levelsMap(xp, owned) {
  const out = {};
  const map = isRecord(xp) ? xp : {};
  const list = Array.isArray(owned) ? owned : [];
  for (let i = 0; i < list.length; i++) {
    let id;
    try { id = list[i]; } catch { continue; }
    if (typeof id !== "string") continue;
    let level;
    try { level = levelOf(ownXp(map, id)); } catch { continue; }
    if (level > 1) setOwn(out, id, level);
  }
  return out;
}
