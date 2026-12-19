/**
 * B197 — full backup and restore of everything the player has earned on this device.
 *
 * One file holds the raw bytes of every PROGRESS key (see backupManifest.js): the account store (cards, gold, training, hosted
 * league, Academy, legends), the root save (Reborn, Career, story, coach), the My Team season, the challenge archive, guest data,
 * network data and the game in progress. Raw strings, not re-encoded objects, so a restore is byte-for-byte.
 *
 * Restoring is the dangerous half, so it is built to fail safe:
 *   inspectBackup()  validates everything BEFORE a byte is written (format, version, checksum, allowed keys, root save, account
 *                    store, ownership) and describes the file; it never touches storage.
 *   restoreBackup()  snapshots what is there, writes, reads every key back, and rolls everything back if any step fails.
 *   isRestoring()    the app's beforeunload hook must not write its in-memory (old) state back over a fresh restore.
 *
 * Storage is injected so all of it is testable without a browser.
 */
import { ACCOUNT_STORE_VERSION } from "./account.js";
import { BACKUP_FORMAT, BACKUP_VERSION, RESTORE_CLEARS, classifyKey, isProgressKey } from "./backupManifest.js";
import { migrateRoot } from "./saveMigration.js";
import { ROOT_SAVE_VERSION, validateRoot } from "./saveRoot.js";

const ACCOUNTS = "cls_accounts_v1";
const ACTIVE = "cls_active_account";
const ROOT = "cls_root_v3";
const OWNERS = "cls_save_owners_v1";

const store = (s) => s ?? globalThis.localStorage;
const isObject = (v) => !!v && typeof v === "object" && !Array.isArray(v);

/** Not a security hash: it catches a truncated or damaged file (cyrb53, 53 bits, sync so it works on plain http too). */
export function checksum(text) {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 2654435761);
    h2 = Math.imul(h2 ^ c, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16).padStart(14, "0");
}

const canonical = (entries) => JSON.stringify(Object.keys(entries).sort().map((k) => [k, entries[k]]));
const tryJson = (raw) => {
  try { return JSON.parse(raw); } catch { return undefined; }
};

/** Every progress key that exists right now → { key: raw string }. */
export function progressEntries(storage) {
  const s = store(storage);
  const out = {};
  for (let i = 0; i < s.length; i++) {
    const key = s.key(i);
    if (isProgressKey(key)) {
      const raw = s.getItem(key);
      if (typeof raw === "string") out[key] = raw;
    }
  }
  return out;
}

const bytesOf = (entries) => Object.entries(entries).reduce((n, [k, v]) => n + k.length + v.length, 0);

export const backupFileName = (now = Date.now(), prefix = "courtside-legends-backup") =>
  `${prefix}-${new Date(now).toISOString().slice(0, 19).replace(/[:T]/g, "-")}.json`;

/** @returns {{ envelope: object, text: string, empty: boolean, summary: object }} */
export function collectBackup(storage, now = Date.now()) {
  const entries = progressEntries(storage);
  const envelope = {
    format: BACKUP_FORMAT,
    formatVersion: BACKUP_VERSION,
    appSchema: { root: ROOT_SAVE_VERSION, accounts: ACCOUNT_STORE_VERSION },
    exportedAt: new Date(now).toISOString(),
    entries,
    checksum: checksum(canonical(entries)),
  };
  return { envelope, text: JSON.stringify(envelope), empty: Object.keys(entries).length === 0, summary: summarize(entries) };
}

/** What a player would recognise in a backup. Never throws on odd data: an unreadable part is simply absent. */
export function summarize(entries) {
  const groups = {};
  for (const [key, raw] of Object.entries(entries)) {
    const g = classifyKey(key)?.group;
    if (!g) continue;
    groups[g] ??= { keys: 0, bytes: 0 };
    groups[g].keys += 1;
    groups[g].bytes += key.length + raw.length;
  }
  const accountsRaw = tryJson(entries[ACCOUNTS] ?? "null");
  const accounts = Array.isArray(accountsRaw?.accounts)
    ? accountsRaw.accounts.filter(isObject).map((a) => ({
        id: String(a.id ?? ""),
        name: String(a.name ?? ""),
        gold: Number.isFinite(a.gold) ? a.gold : 0,
        cards: Array.isArray(a.playerIds) ? a.playerIds.length : 0,
        coaches: Array.isArray(a.coachIds) ? a.coachIds.length : 0,
      }))
    : [];
  const root = tryJson(entries[ROOT] ?? "null");
  const reborn = isObject(root?.reborn)
    ? {
        name: root.reborn.identity?.nameEn ?? root.reborn.identity?.name ?? null,
        games: Array.isArray(root.reborn.player?.seasonLog) ? root.reborn.player.seasonLog.length : 0,
        year: root.reborn.player?.seasonLog?.at?.(-1)?.year ?? root.reborn.startYear ?? null,
        retired: !!root.reborn.retired,
      }
    : null;
  const lc = isObject(root?.leagueCareer) ? root.leagueCareer : null;
  const career = lc
    ? { team: lc.season?.teams?.[lc.season?.userTeamId]?.name ?? null, year: lc.season?.year ?? null, role: lc.role ?? null }
    : null;
  return {
    bytes: bytesOf(entries),
    keys: Object.keys(entries).length,
    groups,
    accounts,
    activeAccount: entries[ACTIVE] ?? null,
    reborn,
    career,
    // B243: per-mode slots (cls_savegame_v1:<mode>, B230) are live games too — classify by group, not the exact legacy key,
    // or the summary/loss warning would claim no game in progress while a parked slot is about to be replaced.
    liveGame: !!root?.liveGame || Object.keys(entries).some((k) => classifyKey(k)?.group === "live"),
    mySeason: "cls_myteam_season_v1" in entries,
    challengeArchive: "cls_challenge_archive_v1" in entries,
    guest: Object.keys(entries).some((k) => classifyKey(k)?.group === "guest"),
    network: Object.keys(entries).filter((k) => classifyKey(k)?.group === "network").length,
  };
}

/** What importing would cost: the things that exist now and would be gone afterwards. Pure. */
export function lossesOf(current, incoming) {
  const keep = new Set(incoming.accounts.map((a) => a.id));
  const accounts = current.accounts.filter((a) => !keep.has(a.id));
  const reborn = !!current.reborn && (current.reborn.name !== incoming.reborn?.name || current.reborn.games !== incoming.reborn?.games);
  const career = !!current.career && (current.career.team !== incoming.career?.team || current.career.year !== incoming.career?.year);
  const liveGame = current.liveGame && !incoming.liveGame;
  return { accounts, reborn, career, liveGame, any: accounts.length > 0 || reborn || career || liveGame };
}

const err = (code, detail) => ({ code, ...(detail !== undefined ? { detail } : {}) });

/**
 * Validate a backup file's text. `ok` only when nothing blocks the restore; `warnings` are shown but do not block.
 * @returns {{ ok: boolean, errors: object[], warnings: object[], envelope: object|null, summary: object|null }}
 */
export function inspectBackup(text) {
  const errors = [];
  const warnings = [];
  const fail = () => ({ ok: false, errors, warnings, envelope: null, summary: null });
  const env = typeof text === "string" ? tryJson(text) : undefined;
  if (env === undefined) { errors.push(err("not-json")); return fail(); }
  if (!isObject(env) || env.format !== BACKUP_FORMAT || !isObject(env.entries) || typeof env.exportedAt !== "string") {
    errors.push(err("wrong-format")); return fail();
  }
  if (!Number.isInteger(env.formatVersion) || env.formatVersion > BACKUP_VERSION) { errors.push(err("newer-version")); return fail(); }

  const entries = env.entries;
  const keys = Object.keys(entries);
  if (!keys.length) { errors.push(err("empty")); return fail(); }
  if (env.checksum !== checksum(canonical(entries))) { errors.push(err("bad-checksum")); return fail(); }
  // A file may only write keys the game classifies as progress: never a cloud token, a preference or a key we have never heard of.
  const forbidden = keys.filter((k) => !isProgressKey(k));
  if (forbidden.length) errors.push(err("forbidden-keys", forbidden));
  const notText = keys.filter((k) => typeof entries[k] !== "string");
  if (notText.length) errors.push(err("bad-entry", notText));
  if (errors.length) return fail();

  const accountsRaw = ACCOUNTS in entries ? tryJson(entries[ACCOUNTS]) : null;
  if (ACCOUNTS in entries) {
    if (!isObject(accountsRaw) || !Array.isArray(accountsRaw.accounts)) errors.push(err("accounts-invalid"));
    else if (Number.isInteger(accountsRaw.version) && accountsRaw.version > ACCOUNT_STORE_VERSION) errors.push(err("newer-version", "accounts"));
    else {
      const ids = accountsRaw.accounts.map((a) => a?.id);
      if (ids.some((id) => typeof id !== "string" || !id)) errors.push(err("accounts-invalid"));
      else if (new Set(ids).size !== ids.length) errors.push(err("accounts-invalid", "duplicate"));
    }
  }
  let root = null;
  if (ROOT in entries) {
    try {
      const parsed = tryJson(entries[ROOT]);
      if (parsed === undefined) throw new Error("invalid root save");
      root = validateRoot(migrateRoot(structuredClone(parsed)));
    } catch (e) {
      errors.push(err(/newer game version/.test(e?.message) ? "newer-version" : "root-invalid", "root"));
    }
  }
  if (OWNERS in entries && !isObject(tryJson(entries[OWNERS]))) errors.push(err("owners-invalid"));
  if (errors.length) return fail();

  // Ownership: not blocking (a deleted account legitimately leaves an unassociated save), but the player should know.
  const ids = new Set((accountsRaw?.accounts ?? []).map((a) => a.id));
  const rootOwner = root?.profile?.accountId;
  if (rootOwner && !ids.has(rootOwner)) warnings.push(err("root-owner-missing", rootOwner));
  const active = entries[ACTIVE];
  if (active && !ids.has(active)) warnings.push(err("active-account-missing", active));
  const owners = tryJson(entries[OWNERS] ?? "{}") ?? {};
  const orphaned = Object.values(owners).filter((o) => isObject(o) && o.owner && o.owner !== "guest" && !ids.has(o.owner)).length;
  if (orphaned) warnings.push(err("orphaned-saves", orphaned));
  if (Number.isInteger(env.appSchema?.root) && env.appSchema.root < ROOT_SAVE_VERSION) warnings.push(err("older-save-format", env.appSchema.root));

  return { ok: true, errors, warnings, envelope: env, summary: summarize(entries) };
}

let restoring = false;
/** True once a restore succeeded in this page: the page is about to reload and must not save its stale in-memory state. */
export const isRestoring = () => restoring;
/** Test hook. */
export const resetRestoringForTests = () => { restoring = false; };

/**
 * Replace the player's progress with a backup. All or nothing.
 * @returns {{ ok: true, written: number, removed: number } | { ok: false, stage: string, rolledBack: boolean, error: string }}
 */
export function restoreBackup(storage, envelope) {
  const s = store(storage);
  const incoming = envelope.entries;
  const before = progressEntries(s);
  for (const k of RESTORE_CLEARS) { const raw = s.getItem(k); if (raw !== null) before[k] = raw; }
  const touched = new Set([...Object.keys(before), ...Object.keys(incoming)]);

  // B256: write shrink-first in both directions. Growing one key before shrinking another peaks
  // above BOTH the before and after totals, so a backup that fits the quota could still fail
  // mid-write — and, worse, the rollback could quota-fail re-adding a cleared key while a grown
  // key still held its incoming bytes, stranding a half-restored mix. Ordered by size delta,
  // the running total never exceeds max(before, incoming), so if both fit, neither direction
  // can quota-fail on ordering alone.
  const shrinkFirst = (target, currentLen) =>
    Object.entries(target)
      .map(([k, raw]) => [k, raw, raw.length - currentLen(k)])
      .sort((a, b) => a[2] - b[2]);

  const rollback = () => {
    let ok = true;
    for (const k of touched) if (!(k in before)) { try { s.removeItem(k); } catch { ok = false; } }
    for (const [k, raw] of shrinkFirst(before, (key) => s.getItem(key)?.length ?? 0)) {
      try { s.setItem(k, raw); } catch { ok = false; }
    }
    return ok;
  };
  let stage = "clear";
  try {
    let removed = 0;
    // Clearing first frees room, and nothing a restore could leave behind may be stale: old keys the file lacks are removed.
    for (const k of Object.keys(before)) if (!(k in incoming)) { s.removeItem(k); removed += 1; }
    stage = "write";
    for (const [k, raw] of shrinkFirst(incoming, (key) => before[key]?.length ?? 0)) s.setItem(k, raw);
    stage = "verify";
    for (const [k, raw] of Object.entries(incoming)) if (s.getItem(k) !== raw) throw new Error(`read-back mismatch: ${k}`);
    // A removal that silently did not happen would mix a stale key into the restored state.
    for (const k of Object.keys(before)) if (!(k in incoming) && s.getItem(k) !== null) throw new Error(`read-back mismatch: ${k} not removed`);
    restoring = true;
    return { ok: true, written: Object.keys(incoming).length, removed };
  } catch (e) {
    return { ok: false, stage, rolledBack: rollback(), error: String(e?.name || e?.message || e) };
  }
}
