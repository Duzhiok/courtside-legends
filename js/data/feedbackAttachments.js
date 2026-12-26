/**
 * Player Voice attachment DRAFT (up to 3 screenshots + 1 video), per owner, on this device only. Media lives in IndexedDB (a few MB of screenshots
 * would blow the localStorage quota that saves share). Nothing here uploads anything; the screen hands the blobs to
 * the injected submit function, and only a confirmed success clears the draft.
 * The backend is injectable: tests use memoryBackend(); the browser uses IndexedDB, or null when it is unavailable.
 *
 * Corrupt-input guards (B446): whatever storage hands back is re-validated
 * row by row — throwing getters, coerced strings ("99999" width), non-finite
 * blob sizes (NaN/Infinity) and duplicate ids fabricate no attachment, and
 * the scan is capped. A corrupt owner/backend falls back to the existing
 * guest/empty/refused shapes. Valid inputs are unchanged.
 */
import { FEEDBACK_IMAGE_MAX, FEEDBACK_IMAGE_TYPES } from "./feedbackImages.js";
import { FEEDBACK_VIDEO_BYTES, FEEDBACK_VIDEO_MAX, FEEDBACK_VIDEO_TYPES } from "./feedbackVideo.js";

const DB = "cls_feedback_files";
const STORE = "drafts";
const keyOf = (owner) => `attach_v1:${typeof owner === "string" && owner ? owner : "guest"}`;

export function memoryBackend() {
  const m = new Map();
  return { get: async (k) => m.get(k), set: async (k, v) => { m.set(k, v); }, del: async (k) => { m.delete(k); } };
}

/** IndexedDB backend, or null when the browser has none / blocks it (private mode, disabled storage). */
function idbBackend(factory = globalThis.indexedDB) {
  if (!factory || (typeof factory !== "object" && typeof factory !== "function") || typeof factory.open !== "function") return null;
  const open = () => new Promise((resolve, reject) => {
    const req = factory.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
    req.onblocked = () => reject(new Error("blocked"));
  });
  const run = async (mode, fn) => {
    const db = await open();
    try {
      return await new Promise((resolve, reject) => {
        const tx = db.transaction(STORE, mode);
        const out = fn(tx.objectStore(STORE));
        tx.oncomplete = () => resolve(out?.result);
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error || new Error("aborted"));
      });
    } finally {
      try {
        db.close();
      } catch {
        // a broken close never replaces the read/write result
      }
    }
  };
  return {
    get: (k) => run("readonly", (s) => s.get(k)),
    set: (k, v) => run("readwrite", (s) => s.put(v, k)),
    del: (k) => run("readwrite", (s) => s.delete(k)),
  };
}

const isBlob = (b) => !!b && typeof b === "object" && typeof b.size === "number" && Number.isFinite(b.size) && typeof b.slice === "function";

const kindOf = (type) => (FEEDBACK_IMAGE_TYPES.includes(type) ? "image" : FEEDBACK_VIDEO_TYPES.includes(type) ? "video" : null);

const dimension = (v) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : 0);

/** Whatever storage hands back is coerced into valid attachments (<= 3 images, <= 1 video); anything malformed is dropped. */
export function normalizeAttachments(raw) {
  if (!Array.isArray(raw)) return [];
  const room = { image: FEEDBACK_IMAGE_MAX, video: FEEDBACK_VIDEO_MAX };
  const seen = new Set();
  const out = [];
  const scan = Math.min(raw.length, 1024);
  for (let i = 0; i < scan; i += 1) {
    try {
      const a = raw[i];
      const kind = a && typeof a === "object" && !Array.isArray(a) ? kindOf(a.type) : null;
      if (!kind || typeof a.id !== "string" || !a.id || seen.has(a.id) || !isBlob(a.blob) || a.blob.size <= 0) continue;
      if (kind === "video" && a.blob.size > FEEDBACK_VIDEO_BYTES) continue;
      if (room[kind] <= 0) continue;
      room[kind] -= 1;
      seen.add(a.id);
      const name = typeof a.name === "string" && a.name ? a.name : kind;
      out.push({ id: a.id, kind, name: name.slice(0, 60), type: a.type, size: a.blob.size, width: dimension(a.width), height: dimension(a.height), blob: a.blob });
    } catch {
      // one corrupt stored row never blocks the rest of the draft
    }
  }
  return out;
}

const usableBackend = (backend, method) =>
  !!backend && (typeof backend === "object" || typeof backend === "function") && typeof backend[method] === "function";

export async function readAttachments(owner, backend = idbBackend()) {
  try {
    return usableBackend(backend, "get") ? normalizeAttachments(await backend.get(keyOf(owner))) : [];
  } catch {
    return [];
  }
}

/** An empty list removes the entry. Returns false when the browser refused (the screen says so; nothing throws). */
export async function writeAttachments(owner, list, backend = idbBackend()) {
  try {
    const clean = normalizeAttachments(list);
    if (clean.length) {
      if (!usableBackend(backend, "set")) return false;
      await backend.set(keyOf(owner), clean);
    } else {
      if (!usableBackend(backend, "del")) return false;
      await backend.del(keyOf(owner));
    }
    return true;
  } catch {
    return false;
  }
}

export const clearAttachments = (owner, backend) => writeAttachments(owner, [], backend);
