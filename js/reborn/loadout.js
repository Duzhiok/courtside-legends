/**
 * Skills M1c: the signature-move LOADOUT. A player may OWN many offensive signature moves (innate, awakened, later trained or
 * inherited) but carries only LOADOUT_SLOTS of them as active moves into a game. Pure rules, no DOM, no dice; one record on the run
 * (`reborn.player.loadout`), next to `awakening`: there is no second skill system, the catalogue stays `data/skills.js` and ownership
 * stays the card's skills.
 *
 * - An EQUIPPED move is fired on purpose (M1b) and no longer procs at random for him. An owned move that is NOT equipped goes back to
 *   its original random proc (`card.activeSignatures` carries only the equipped ones).
 * - The shared budget (2 uses a game) does not depend on how many are equipped.
 * - Changing the loadout is a between-games action (it lives on the career screen, never in a decision prompt), free, no currency.
 * - Old saves have no loadout: every owned move is "new", so the first sync equips them in card order, up to the slots, which is
 *   exactly what M1b did for anyone owning three or fewer.
 * - A move he has never used has NO usage record (unknown, never a fabricated zero); the numbers are the engine's own shot log.
 * - M2: the same record carries proficiency XP per move (`xp`, rules in proficiency.js), settled in the SAME once-per-game call as the
 *   usage counts, so one idempotency ledger (`settled`) guards both.
 */
import { addGameXp, clampXp } from "./proficiency.js";

export const LOADOUT_SLOTS = 3;
/** Bounded memory of settled games so the usage ledger stays idempotent without growing forever. */
const SETTLED_KEEP = 120;

const PROTO_KEYS = new Set(["__proto__", "constructor", "prototype", "toString", "hasOwnProperty", "valueOf"]); // never real move ids; assigning/reading them would touch the prototype
const isRecord = (x) => !!x && typeof x === "object" && !Array.isArray(x);
/** One field of a record, isolated: an array impersonator or a throwing getter reads as absent, never throws through. */
const field = (obj, key) => { try { return isRecord(obj) ? obj[key] : undefined; } catch { return undefined; } };
const isId = (v) => typeof v === "string" && v.length > 0 && !PROTO_KEYS.has(v);
const list = (x) => (Array.isArray(x) ? x.filter(isId) : []);
/** Settled game keys are plain strings (a prototype name in an array is harmless); anything else could never be remembered. */
const keyList = (x) => (Array.isArray(x) ? [...new Set(x.filter((v) => typeof v === "string" && v.length > 0))] : []);
/** Entries of a record map, per-entry isolated; arrays and prototype keys hold no move. */
function entries(map) {
  if (!isRecord(map)) return [];
  let keys;
  try { keys = Object.keys(map); } catch { return []; }
  return keys.filter(isId).map((id) => [id, field(map, id)]);
}
/** A real count record `{ u, m }`: integers, makes never above uses; anything else is no record (unknown, not zero). */
function countsOf(s) {
  const u = field(s, "u");
  const m = field(s, "m");
  if (!Number.isFinite(u) || !Number.isFinite(m)) return null;
  const uses = Math.max(0, Math.floor(u));
  return { u: uses, m: Math.max(0, Math.min(Math.floor(m), uses)) };
}
const statsOf = (map) => Object.fromEntries(entries(map).map(([id, s]) => [id, countsOf(s)]).filter(([, c]) => c));
/** Spread that keeps a legal record's extra fields but cannot be poisoned by a throwing getter. */
function spreadOf(obj) {
  if (!isRecord(obj)) return {};
  try { return { ...obj }; } catch { return {}; }
}

/** The normalised loadout of a player record (a missing or damaged one is simply empty: owned moves are synced in below). */
export function loadoutOf(player) {
  const l = field(player, "loadout");
  const xp = {};
  for (const [id, v] of entries(field(l, "xp"))) if (clampXp(v) > 0) xp[id] = clampXp(v);
  return {
    version: 1,
    equipped: [...new Set(list(field(l, "equipped")))],
    known: [...new Set(list(field(l, "known")))],
    stats: statsOf(field(l, "stats")),
    xp,
    settled: keyList(field(l, "settled")).slice(-SETTLED_KEEP),
  };
}

/**
 * Bring a loadout in line with what he owns: drop moves he no longer owns, and give a newly owned move a free slot if there is one
 * (a move that arrives while the slots are full waits in the collection until he swaps). Idempotent.
 */
export function syncLoadout(loadout, owned) {
  const ownedList = list(owned); // a corrupt owned list (string/object) owns nothing, never equips per character
  const have = new Set(ownedList);
  const equipped = [...new Set(list(field(loadout, "equipped")).filter((id) => have.has(id)))].slice(0, LOADOUT_SLOTS);
  const known = new Set(list(field(loadout, "known")).filter((id) => have.has(id)));
  for (const id of ownedList) {
    if (known.has(id)) continue;
    known.add(id);
    if (equipped.length < LOADOUT_SLOTS) equipped.push(id);
  }
  return { ...spreadOf(loadout), equipped, known: [...known] };
}

/** The moves he carries into a game, in equip order. */
export const equippedOf = (player, owned) => syncLoadout(loadoutOf(player), owned).equipped;

/** Equip one owned move into a free slot. `ok:false` with a plain reason otherwise (nothing changes). */
export function equipSkill(loadout, owned, id) {
  const synced = syncLoadout(loadout, owned);
  if (!isId(id) || !list(owned).includes(id)) return { ok: false, reason: "not-owned", loadout: synced };
  if (synced.equipped.includes(id)) return { ok: false, reason: "already", loadout: synced };
  if (synced.equipped.length >= LOADOUT_SLOTS) return { ok: false, reason: "full", loadout: synced };
  return { ok: true, reason: null, loadout: { ...synced, equipped: [...synced.equipped, id] } };
}

export function unequipSkill(loadout, owned, id) {
  const synced = syncLoadout(loadout, owned);
  if (!isId(id) || !synced.equipped.includes(id)) return { ok: false, reason: "not-equipped", loadout: synced };
  return { ok: true, reason: null, loadout: { ...synced, equipped: synced.equipped.filter((x) => x !== id) } };
}

/**
 * Add one settled game's engine counts (`zones.sig`: { move: { u, m } }, random procs AND purposeful uses alike) to the ledger.
 * Once per `gameKey`; a report with no log changes nothing. `boost` = `{ skillId, multiplier }`: a week of practice on one move (M3a).
 */
export function recordUsage(loadout, gameKey, sig, boost = null) {
  if (!isRecord(loadout) || typeof gameKey !== "string" || !gameKey) return loadout;
  const settled = keyList(field(loadout, "settled"));
  if (settled.includes(gameKey)) return loadout;
  const stats = statsOf(field(loadout, "stats"));
  const cleanSig = {};
  for (const [id, s] of entries(sig)) {
    const c = countsOf({ u: field(s, "u"), m: Number.isFinite(field(s, "m")) ? field(s, "m") : 0 });
    if (!c || c.u <= 0) continue;
    cleanSig[id] = c;
    const before = stats[id] || { u: 0, m: 0 };
    stats[id] = { u: before.u + c.u, m: before.m + c.m };
  }
  const xp = {};
  for (const [id, v] of entries(field(loadout, "xp"))) xp[id] = v;
  return { ...spreadOf(loadout), stats, xp: addGameXp(xp, cleanSig, boost), settled: [...settled, gameKey].slice(-SETTLED_KEEP) };
}

/** What the engine has counted for one move, or null when it has never been used (unknown, not zero). */
export const usageOf = (loadout, id) => (isId(id) ? countsOf(field(field(loadout, "stats"), id)) : null);
