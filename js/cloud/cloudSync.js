/**
 * Cloud save sync for the long-career root save (DB Phase 1, docs/implementation/DB-PHASE0-AUDIT.md).
 * NO network and NO credentials here: the server is an injected `transport`
 *   get({ slot })                                          -> { revision, schemaVersion, data } | null
 *   put({ slot, expectedRevision, schemaVersion, data, idempotencyKey }) -> { revision } | { conflict: true, revision }
 * so every rule below is unit-testable against an in-memory fake, and a real Supabase project is just one more transport.
 *
 * Rules (audit "Consequences for the design"):
 *   - compare-and-swap on `revision`; a stale write is a CONFLICT the player resolves, never last-writer-wins;
 *   - the idempotency key is derived from (slot, expected revision, content), so a retried or lost-response upload
 *     is applied once;
 *   - cloud data is validated through importRootSave (same checks + migration as a file import) before anything local
 *     is touched; the local save is backed up first, and writeRootSave keeps its own save-ownership guard;
 *   - nothing is ever overwritten silently: sync() only ever UPLOADS when the cloud has not moved; everything else is
 *     reported (`cloud-newer`, `conflict`) and waits for restore() / keepLocal();
 *   - one browser can serve several people: the sync bookkeeping is kept PER CLOUD USER, and a local save is only ever
 *     uploaded to the cloud user it is linked to (`linkedAccountId` = the local account that user signed in as).
 *     A guest save (no account) never leaves the device. Without this, B signing in on A's browser would upload A's career.
 *
 * A transport reports why a call failed by throwing an Error with `.kind`: "offline" (default), "auth" (not signed in /
 * session expired), "rejected" (the server refused the data), "too-large". They surface as the statuses `offline`,
 * `auth-required`, `rejected`, `too-large`, so the UI never calls a signed-out player "offline".
 */
import { ROOT_SAVE_VERSION, exportRootSave, importRootSave, readRootSave, writeRootSave } from "../data/saveRoot.js";

export const SYNC_STATE_KEY = "cls_cloud_sync_v1";
export const SYNC_BACKUP_KEY = "cls_cloud_backup_v1";
export const CAREER_SLOT = "career";

/** FNV-1a 32-bit as hex: a stable content fingerprint. */
function fnv(text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16).padStart(8, "0");
}

/** Fingerprint of what the player did, not of when it was written (savedAt moves on every save). */
export function contentHash(root) {
  // savedAt moves on every save; profile.accountId is per-DEVICE ownership (local account ids are random per device),
  // not something the player did. Neither makes two saves "different".
  const { savedAt: _ignored, profile, ...rest } = root;
  return fnv(JSON.stringify({ ...rest, profile: profile ? { ...profile, accountId: null } : profile }));
}

/** Does the cloud row hold the same content as this root? (An unreadable row counts as "no".) */
function cloudHolds(remote, root) {
  try {
    return contentHash(importRootSave(remote.data)) === contentHash(root);
  } catch {
    return false;
  }
}

const FAILURE_STATUS = { offline: "offline", auth: "auth-required", rejected: "rejected", "too-large": "too-large" };

/** A transport error as a result object (never thrown at the caller). */
function failure(error) {
  return { status: FAILURE_STATUS[error?.kind] || "offline", error: error?.message };
}

export function createCloudSync({ storage, transport, userId, linkedAccountId = null, slot = CAREER_SLOT, now = Date.now, isCurrent = () => true }) {
  if (!userId) throw new Error("createCloudSync needs the signed-in cloud userId: sync state is kept per user");
  const readAll = () => {
    try {
      const all = JSON.parse(storage.getItem(SYNC_STATE_KEY) || "{}");
      return all && typeof all === "object" ? all : {};
    } catch {
      return {};
    }
  };
  const readState = () => readAll()[userId]?.[slot] || { revision: 0, hash: null };
  const remember = (entry) => {
    const all = readAll();
    storage.setItem(SYNC_STATE_KEY, JSON.stringify({ ...all, [userId]: { ...(all[userId] || {}), [slot]: entry } }));
  };
  /** Why this local save may not go to THIS cloud user's account ("guest" | "not-linked"), or null when it may. */
  const notUploadable = (root) => {
    if (!root) return null;
    const owner = root.profile?.accountId ?? null;
    if (owner === null) return "guest";
    return owner === linkedAccountId ? null : "not-linked";
  };

  async function upload(root, expectedRevision) {
    const hash = contentHash(root);
    let res;
    try {
      res = await transport.put({
        slot,
        expectedRevision,
        schemaVersion: ROOT_SAVE_VERSION,
        data: exportRootSave(root),
        idempotencyKey: `${slot}:${expectedRevision}:${hash}`,
      });
    } catch (error) {
      return failure(error);
    }
    if (res.conflict) return { status: "conflict", cloudRevision: res.revision };
    remember({ revision: res.revision, hash, at: now() });
    return { status: "uploaded", revision: res.revision };
  }

  /** Look at both sides and upload only when that is provably safe. */
  async function sync() {
    const root = readRootSave(storage);
    const blocked = notUploadable(root);
    if (blocked) return { status: blocked }; // decided before any network call: nothing of this save leaves the device
    let remote;
    try {
      remote = await transport.get({ slot });
    } catch (error) {
      return failure(error);
    }
    // Same stale guard as restore(): if the signed-in user / device account changed while the request was out, this
    // answer belongs to the previous user. Uploading now would fetch the NEW session's token at put() time and send
    // the previous user's career into the next user's cloud.
    if (!isCurrent()) return { status: "stale" };
    const known = readState();
    const localChanged = !!root && contentHash(root) !== known.hash;
    if (!remote) return root ? upload(root, 0) : { status: "empty" };
    if (remote.revision === known.revision) return localChanged ? upload(root, remote.revision) : { status: "up-to-date", revision: remote.revision };
    // The cloud moved. If it already holds exactly what this device has (a lost-response retry, or the same career
    // opened on two devices), adopt its revision instead of calling it a conflict.
    if (localChanged && cloudHolds(remote, root)) {
      remember({ revision: remote.revision, hash: contentHash(root), at: now() });
      return { status: "up-to-date", revision: remote.revision };
    }
    return localChanged ? { status: "conflict", cloudRevision: remote.revision } : { status: "cloud-newer", cloudRevision: remote.revision };
  }

  /** The player chose the cloud copy. Validates first, backs the local save up, never writes an invalid or foreign save. */
  async function restore() {
    let remote;
    try {
      remote = await transport.get({ slot });
    } catch (error) {
      return failure(error);
    }
    // The response of a request that began for ANOTHER user / device account (signed out and in again meanwhile) must never
    // touch this device's save: the server only ever answers with the caller's rows, but the caller may no longer be current.
    if (!isCurrent()) return { status: "stale" };
    if (!remote) return { status: "empty" };
    let incoming;
    try {
      incoming = importRootSave(remote.data);
    } catch (error) {
      return { status: "invalid-cloud", error: error.message };
    }
    // The save came from another device, whose local account id is a different random string. The player confirmed that
    // THIS device's linked account is that cloud user, so the restored career becomes this account's (never someone else's).
    if (linkedAccountId && incoming.profile) incoming = { ...incoming, profile: { ...incoming.profile, accountId: linkedAccountId } };
    const current = readRootSave(storage);
    // The backup is a single slot: capture what it holds now, so a failed restore can put it back byte-for-byte
    // instead of destroying the previous backup while the current save stays untouched.
    const previousBackup = current ? storage.getItem(SYNC_BACKUP_KEY) : null;
    if (current) {
      try {
        storage.setItem(SYNC_BACKUP_KEY, exportRootSave(current));
      } catch (error) {
        // No backup, no restore: proceeding would overwrite the local save with nothing to fall back to.
        return { status: "blocked", error: error.message };
      }
    }
    try {
      writeRootSave(incoming, storage);
    } catch (error) {
      if (current) {
        try {
          if (previousBackup === null) storage.removeItem(SYNC_BACKUP_KEY);
          else storage.setItem(SYNC_BACKUP_KEY, previousBackup);
        } catch { /* best effort: the restore is already blocked */ }
      }
      return { status: "blocked", error: error.message };
    }
    remember({ revision: remote.revision, hash: contentHash(incoming), at: now() });
    return { status: "restored", revision: remote.revision, backedUp: !!current };
  }

  /** The player chose this device's copy: an explicit, informed overwrite of the cloud (still compare-and-swap). */
  async function keepLocal() {
    const root = readRootSave(storage);
    if (!root) return { status: "empty" };
    const blocked = notUploadable(root);
    if (blocked) return { status: blocked };
    let remote;
    try {
      remote = await transport.get({ slot });
    } catch (error) {
      return failure(error);
    }
    if (!isCurrent()) return { status: "stale" }; // user changed mid-request: never upload under the next session (see sync)
    return upload(root, remote ? remote.revision : 0);
  }

  return { sync, restore, keepLocal, state: readState };
}
