/**
 * B230 A2 — the safe, recoverable move of the old single mid-session slot (`cls_savegame_v1`) into one slot per mode.
 *
 * The rule from the owner: NEW data is confirmed on disk before OLD data is removed. So the move is
 *   1. refuse unless the extra copies fit (never start a move that can die halfway on the quota),
 *   2. write a recovery copy of the old bytes and read it back,
 *   3. write the mode slot and read it back,
 *   4. only then remove the old key.
 * Any failure removes what this call wrote and leaves the old key exactly as it was. The recovery copy stays until the first
 * verified save into the new slot (`releaseLegacyBackup`), the same idea as the root save's `_backup`.
 *
 * Nothing in the app calls this yet: the readers/writers still use the old key until A3 (one slot per mode) switches them,
 * and the migration must not run before they can read the new keys.
 *
 * `storage` is injected (localStorage in the browser, a fake in tests).
 */

export const LEGACY_SLOT_KEY = "cls_savegame_v1";
export const SLOT_PREFIX = "cls_savegame_v1:";
export const LEGACY_BACKUP_KEY = "cls_savegame_v1_premigrate";
/** The conservative budget (5 MiB in UTF-16 chars): real quotas differ per browser (Chromium measured 10 MiB). */
export const SLOT_BUDGET = 5 * 1024 * 1024;

/** gold = the gold ladder incl. its historical tiers and the budget draft; cup = Legends Cup; knockout = the multiplayer cup; other = a quick game / draft / duel / setup. */
export const SLOT_MODES = Object.freeze(["gold", "cup", "knockout", "other"]);

export const slotKey = (mode) => `${SLOT_PREFIX}${mode}`;

/** Bilingual display name per slot mode (B230 A4 home picker, A5 My Games — one mapping, shared). */
export const SLOT_MODE_NAME = Object.freeze({
  gold: ["金币晋级赛", "Gold ladder"],
  cup: ["传奇杯", "Legends Cup"],
  knockout: ["多人淘汰赛", "Knockout cup"],
  other: ["其他模式", "Other mode"],
});
export const slotModeName = (mode, lang = "zh") => (SLOT_MODE_NAME[mode] || SLOT_MODE_NAME.other)[lang === "en" ? 1 : 0];

/** Which mode a saved payload (the object `writeSave` stores) belongs to. */
export function modeOfPayload(data) {
  const app = data?.app;
  if (app?.career) return "gold";
  if (app?.tournament) return app.tournament.kind === "legends" ? "cup" : "knockout";
  return "other";
}

/** Chars the quota counts for everything in `storage` (key + value, UTF-16 units). */
export function storageUsed(storage) {
  let n = 0;
  for (let i = 0; i < storage.length; i++) {
    const k = storage.key(i);
    n += k.length + (storage.getItem(k) || "").length;
  }
  return n;
}

const remove = (storage, key) => { try { storage.removeItem(key); } catch { /* nothing more can be done */ } };

/**
 * @returns {{status: "none"|"unreadable"|"conflict"|"refused"|"failed"|"migrated", mode?: string, reason?: string}}
 *   none: nothing to move · unreadable: the old key is not a valid save, left alone · conflict: the mode slot already holds a save, left alone
 *   refused: the extra copies would not fit · failed: a write or read-back failed, rolled back · migrated: done, recovery copy kept
 */
export function migrateLegacySlot(storage, { budget = SLOT_BUDGET } = {}) {
  const raw = storage.getItem(LEGACY_SLOT_KEY);
  if (raw == null || raw === "") return { status: "none" };
  let data;
  try { data = JSON.parse(raw); } catch { return { status: "unreadable", reason: "not JSON" }; }
  if (!data || data.v !== 1) return { status: "unreadable", reason: "not a v1 save" };

  const mode = modeOfPayload(data);
  const target = slotKey(mode);
  if (storage.getItem(target)) return { status: "conflict", mode };

  // the move adds two copies (recovery + slot) before the old key goes
  const need = 2 * raw.length + LEGACY_BACKUP_KEY.length + target.length;
  if (storageUsed(storage) + need > budget) return { status: "refused", mode, reason: "not enough room for the recovery copy and the new slot" };

  // a recovery copy that is already there is only reusable if it IS this save; a different one is somebody's only way back: leave it all alone
  const existing = storage.getItem(LEGACY_BACKUP_KEY);
  if (existing != null && existing !== raw) return { status: "conflict", mode, reason: "a different recovery copy is already stored" };
  const wroteBackup = existing == null;
  try {
    if (wroteBackup) {
      storage.setItem(LEGACY_BACKUP_KEY, raw);
      if (storage.getItem(LEGACY_BACKUP_KEY) !== raw) throw new Error("recovery copy did not read back");
    }
    storage.setItem(target, raw);
    if (storage.getItem(target) !== raw) throw new Error("the new slot did not read back");
  } catch (err) {
    remove(storage, target);
    if (wroteBackup) remove(storage, LEGACY_BACKUP_KEY);
    return { status: "failed", mode, reason: String(err?.message || err) };
  }
  remove(storage, LEGACY_SLOT_KEY);
  return { status: "migrated", mode };
}

/** Call after the first verified save into a mode slot: the recovery copy has done its job. */
export function releaseLegacyBackup(storage) {
  remove(storage, LEGACY_BACKUP_KEY);
}

/** Put the old single slot back from the recovery copy (only if the old key is empty). */
export function restoreLegacySlot(storage) {
  const backup = storage.getItem(LEGACY_BACKUP_KEY);
  if (!backup || storage.getItem(LEGACY_SLOT_KEY)) return false;
  try {
    storage.setItem(LEGACY_SLOT_KEY, backup);
    return storage.getItem(LEGACY_SLOT_KEY) === backup;
  } catch {
    return false;
  }
}

/* ---------------------------------------------------------------------------------------------------------------------------
 * B230 A3 — parking. The primary key (`cls_savegame_v1`) stays "the save you are playing / will Continue", exactly as before, so
 * ownership, resume, flow guard and the home bar need no change. What changes: starting a flow of ANOTHER mode no longer
 * overwrites an unfinished save of this one; that save is PARKED in its own mode slot (`cls_savegame_v1:<mode>`) and comes back
 * when the primary is finished or discarded. At most one save per mode exists (primary + parked never share a mode).
 * ------------------------------------------------------------------------------------------------------------------------- */

/** Copy `raw` into the parked slot of `mode` and read it back. Never overwrites: a taken slot is refused. */
export function parkRaw(storage, raw, mode) {
  const key = slotKey(mode);
  if (storage.getItem(key) != null) return { ok: false, reason: "taken" };
  try {
    storage.setItem(key, raw);
    if (storage.getItem(key) !== raw) throw new Error("the parked slot did not read back");
  } catch (err) {
    remove(storage, key);
    return { ok: false, reason: String(err?.message || err) };
  }
  return { ok: true };
}

/** Every valid parked save, newest first: [{ mode, raw, savedAt }]. Unreadable slots are skipped, never deleted. */
export function listParkedRaw(storage) {
  const out = [];
  for (const mode of SLOT_MODES) {
    const raw = storage.getItem(slotKey(mode));
    if (raw == null) continue;
    try {
      const d = JSON.parse(raw);
      if (d && d.v === 1 && modeOfPayload(d) === mode) out.push({ mode, raw, savedAt: Number(d.savedAt) || 0 });
    } catch { /* an unreadable parked save stays where it is */ }
  }
  return out.sort((a, b) => b.savedAt - a.savedAt);
}

/** Move one parked save into the (empty) primary key: written and read back first, the parked copy removed last. */
export function promoteParked(storage, mode, primaryKey = LEGACY_SLOT_KEY) {
  if (storage.getItem(primaryKey) != null) return { ok: false, reason: "primary is not empty" };
  const key = slotKey(mode);
  const raw = storage.getItem(key);
  if (raw == null) return { ok: false, reason: "nothing parked" };
  try {
    storage.setItem(primaryKey, raw);
    if (storage.getItem(primaryKey) !== raw) throw new Error("the primary slot did not read back");
  } catch (err) {
    remove(storage, primaryKey);
    return { ok: false, reason: String(err?.message || err) };
  }
  remove(storage, key);
  return { ok: true };
}

/**
 * B230 A4 — promote a CHOSEN parked save to primary, parking the current primary first when it is an
 * unfinished save of another mode. Same safety dance as A3: the primary is copied to its mode slot and
 * read back before the primary key is touched; the chosen save is written to primary and read back
 * before its parked copy is removed. Any failure rolls back to the exact starting state; a taken slot
 * (incl. the same-mode case, where primary and parked share a mode) or an unreadable save is refused,
 * never overwritten. Returns { ok, parkedMode? , reason? }.
 */
export function swapParked(storage, mode, primaryKey = LEGACY_SLOT_KEY) {
  const chosenKey = slotKey(mode);
  const chosenRaw = storage.getItem(chosenKey);
  if (chosenRaw == null) return { ok: false, reason: "nothing parked" };
  let chosen;
  try { chosen = JSON.parse(chosenRaw); } catch { return { ok: false, reason: "parked save is unreadable" }; }
  if (!chosen || chosen.v !== 1 || modeOfPayload(chosen) !== mode) return { ok: false, reason: "parked save is unreadable" };

  const primaryRaw = storage.getItem(primaryKey);
  if (primaryRaw == null) {
    const r = promoteParked(storage, mode, primaryKey);
    return r.ok ? { ok: true, parkedMode: null } : r;
  }
  let primary;
  try { primary = JSON.parse(primaryRaw); } catch { return { ok: false, reason: "primary save is unreadable" }; }
  if (!primary || primary.v !== 1) return { ok: false, reason: "primary save is unreadable" };
  const primaryMode = modeOfPayload(primary);
  if (primaryMode === mode) return { ok: false, reason: "same mode already in primary" };

  const parked = parkRaw(storage, primaryRaw, primaryMode);
  if (!parked.ok) return { ok: false, reason: parked.reason === "taken" ? "no room: that mode already has a parked save" : parked.reason };
  try {
    storage.setItem(primaryKey, chosenRaw);
    if (storage.getItem(primaryKey) !== chosenRaw) throw new Error("the primary slot did not read back");
  } catch (err) {
    // restore the primary exactly as it was, then undo the parked copy
    try { storage.setItem(primaryKey, primaryRaw); } catch { /* the parked copy below is then the surviving one: keep it */ return { ok: false, reason: String(err?.message || err) }; }
    if (storage.getItem(primaryKey) === primaryRaw) remove(storage, slotKey(primaryMode));
    return { ok: false, reason: String(err?.message || err) };
  }
  remove(storage, chosenKey);
  return { ok: true, parkedMode: primaryMode };
}
