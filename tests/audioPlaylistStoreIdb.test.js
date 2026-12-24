import test from "node:test";
import assert from "node:assert/strict";

// B283: playlistStore's IndexedDB path (the memory fallback is covered by
// audioMusic.test.js). A minimal fake IndexedDB: one object store keyed by
// `id`, requests resolve synchronously-computed results on transaction
// complete, like the real API's ordering for this module's usage.
const rows = new Map();
const calls = { getAll: 0, get: 0, put: 0, delete: 0 };
const store = {
  getAll: () => { calls.getAll++; return { result: [...rows.values()] }; },
  get: (id) => { calls.get++; return { result: rows.get(id) }; },
  put: (rec) => { calls.put++; rows.set(rec.id, rec); return { result: rec.id }; },
  delete: (id) => { calls.delete++; rows.delete(id); return { result: undefined }; },
};
const db = {
  createObjectStore: () => store,
  transaction: () => {
    const t = { objectStore: () => store };
    queueMicrotask(() => t.oncomplete?.());
    return t;
  },
  close: () => {},
};
globalThis.indexedDB = {
  open: () => {
    const req = { result: db };
    queueMicrotask(() => { req.onupgradeneeded?.(); req.onsuccess?.(); });
    return req;
  },
};

const library = await import("../js/audio/playlistStore.js");
const f = (name) => ({ name, size: 10, type: "audio/mpeg" });

test("idb: removeTrack only deletes the owning profile's track", async () => {
  const r = await library.addFiles("p1", [f("a.mp3")]);
  const id = r.added[0].id;
  await library.removeTrack("p2", id); // another profile must not delete p1's song
  assert.equal((await library.listTracks("p1")).length, 1, "cross-profile remove is a no-op");
  await library.removeTrack("p1", id);
  assert.equal((await library.listTracks("p1")).length, 0, "the owner can still remove it");
});

test("idb: getBlob reads one record, not every stored blob", async () => {
  const r = await library.addFiles("p1", [f("b.mp3"), f("c.mp3")]);
  const before = calls.getAll;
  assert.ok(await library.getBlob("p1", r.added[0].id));
  assert.equal(calls.getAll, before, "playing one song must not load the whole library's blobs");
  assert.equal(await library.getBlob("p2", r.added[0].id), null, "another profile gets nothing");
  assert.equal(await library.getBlob("p1", "no-such-id"), null);
});
