/**
 * Courtside Radio library: the player's own imported audio, kept in this browser (IndexedDB) and nowhere else.
 * Nothing is uploaded, synced or committed. If IndexedDB is unavailable the list lives in memory for the session.
 * Scoped by profile, so an account's songs are not offered to the guest or to another account.
 */

export const MAX_TRACKS = 30;
export const MAX_BYTES = 30 * 1024 * 1024;
const DB = "cls-radio-v1";
const STORE = "tracks";
const AUDIO_EXT = /\.(mp3|m4a|aac|ogg|oga|opus|wav|flac|webm)$/i;

let memory = []; // used when IndexedDB is missing/blocked, and by tests
let persistent = true;

const openDb = () =>
  new Promise((resolve, reject) => {
    if (!globalThis.indexedDB) return reject(new Error("no-indexeddb"));
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: "id" });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });

const tx = async (mode, fn) => {
  const db = await openDb();
  try {
    return await new Promise((resolve, reject) => {
      const t = db.transaction(STORE, mode);
      const out = fn(t.objectStore(STORE));
      t.oncomplete = () => resolve(out?.result ?? out);
      t.onerror = () => reject(t.error);
      t.onabort = () => reject(t.error);
    });
  } finally {
    db.close();
  }
};

const idb = {
  all: () => tx("readonly", (s) => s.getAll()),
  get: (id) => tx("readonly", (s) => s.get(id)),
  put: (rec) => tx("readwrite", (s) => s.put(rec)),
  del: (id) => tx("readwrite", (s) => s.delete(id)),
};

async function viaIdb(op, ...args) {
  if (!persistent) return null;
  try { return await idb[op](...args); } catch { persistent = false; return null; }
}

export const isPersistent = () => persistent;
export const _resetForTests = () => { memory = []; persistent = false; };

// Corrupt-input guards (B383): a stored record or an imported "file" is only
// trusted field by field. String()/regex coercion of a non-string name/type
// would fabricate a track or title (and a throwing toString would throw), so
// only real strings count; likewise only finite numbers are metadata.
const isRecord = (v) => !!v && typeof v === "object" && !Array.isArray(v);
const isAudioFile = (f) => isRecord(f) && ((typeof f.type === "string" && f.type.startsWith("audio/")) || (typeof f.name === "string" && AUDIO_EXT.test(f.name)));
const titleOf = (name) => (typeof name === "string" ? name.replace(/\.[a-z0-9]+$/i, "").slice(0, 80) : "") || "Untitled";
const isValidId = (id) => typeof id === "string" && id.length > 0;

/** Tracks of one profile, oldest first. The returned list carries no blobs (getAll still reads them; B283). */
export async function listTracks(profile) {
  const rows = (await viaIdb("all")) || memory;
  if (!Array.isArray(rows)) return [];
  // Drop non-record/id-less rows (unplayable, unremovable); sanitise the rest
  // so a corrupt row cannot crash the panel or fabricate a title/size/order.
  // An unknown addedAt sorts after every dated track rather than coercing.
  const at = (r) => (Number.isFinite(r.addedAt) ? r.addedAt : Infinity);
  return rows
    .filter((r) => isRecord(r) && r.profile === profile && isValidId(r.id))
    .sort((a, b) => (at(a) === at(b) ? 0 : at(a) - at(b)))
    .map(({ id, name, size, addedAt }) => ({
      id,
      name: typeof name === "string" && name ? name : "Untitled",
      size: Number.isFinite(size) && size >= 0 ? size : 0,
      addedAt: Number.isFinite(addedAt) ? addedAt : 0,
    }));
}

export async function getBlob(profile, id) {
  // A corrupt id must not reach IndexedDB: get() throws DataError on a
  // non-string key, and viaIdb would read that as "IndexedDB is gone" and
  // hide the whole stored library for the session (B383).
  if (!isValidId(id)) return null;
  // One record by key: getAll would pull every stored song's blob into memory
  // (up to MAX_TRACKS x MAX_BYTES) just to play one of them (B283). A missing
  // key resolves to the request object via tx(), which has no profile/blob.
  const rec = (await viaIdb("get", id)) || memory.find((r) => r.id === id);
  // Only an object can be a Blob/File; a primitive stored blob would throw
  // in the player's URL.createObjectURL instead of reading as unavailable.
  return isRecord(rec) && rec.profile === profile && isRecord(rec.blob) ? rec.blob : null;
}

/** Add files; returns what was kept and what was refused (with a reason) so the UI can say so. */
export async function addFiles(profile, files) {
  const added = [];
  const rejected = [];
  let count = (await listTracks(profile)).length;
  // Only a list (Array/FileList/array-like) is iterated: Array.from("a.mp3")
  // would fabricate one rejection per character (B383).
  for (const f of Array.isArray(files) || isRecord(files) ? Array.from(files) : []) {
    const name = typeof f?.name === "string" ? f.name : undefined;
    if (!isAudioFile(f)) { rejected.push({ name, reason: "not-audio" }); continue; }
    // A real File always carries a finite, non-negative size; anything else
    // ("10"/NaN/-5/true/missing) is not a file and must not be stored as
    // track metadata. Infinity keeps the existing too-big shape below.
    if (typeof f.size !== "number" || Number.isNaN(f.size) || f.size < 0) { rejected.push({ name, reason: "not-audio" }); continue; }
    if (f.size > MAX_BYTES) { rejected.push({ name, reason: "too-big" }); continue; }
    if (count >= MAX_TRACKS) { rejected.push({ name, reason: "full" }); continue; }
    const rec = { id: `u${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`, profile, name: titleOf(f.name), size: f.size, addedAt: Date.now(), blob: f };
    if ((await viaIdb("put", rec)) === null) memory.push(rec);
    added.push({ id: rec.id, name: rec.name, size: rec.size, addedAt: rec.addedAt });
    count++;
  }
  return { added, rejected };
}

export async function removeTrack(profile, id) {
  if (!isValidId(id)) return; // corrupt id: no-op, and no DataError poisoning persistence (B383)
  memory = memory.filter((r) => !(r.id === id && r.profile === profile));
  // The IndexedDB delete is by key alone, so check ownership first: one
  // profile must not be able to delete another profile's song (B283; the
  // memory path above already scoped by profile).
  const rec = await viaIdb("get", id);
  if (isRecord(rec) && rec.profile === profile) await viaIdb("del", id);
}
