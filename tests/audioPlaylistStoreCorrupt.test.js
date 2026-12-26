import test from "node:test";
import assert from "node:assert/strict";

// B383: playlistStore metadata/blob corrupt-input guards. A minimal fake
// IndexedDB (like audioPlaylistStoreIdb.test.js) whose get() throws on a
// non-string key the way the real API throws DataError, and whose rows can
// be seeded with corrupt records a hand-edited/legacy database might hold.
const rows = new Map();
const calls = { get: 0, delete: 0 };
let allOverride;
const store = {
  getAll: () => ({ result: allOverride !== undefined ? allOverride : [...rows.values()] }),
  get: (id) => { calls.get++; if (typeof id !== "string") throw new Error("DataError"); return { result: rows.get(id) }; },
  put: (rec) => { rows.set(rec.id, rec); return { result: rec.id }; },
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
const f = (name, size = 10, type = "audio/mpeg") => ({ name, size, type });

test("B383 anchor: valid add/list/get/remove shapes and oldest-first order unchanged", async () => {
  rows.set("seed-b", { id: "seed-b", profile: "anchor", name: "Bee", size: 20, addedAt: 200, blob: { n: 2 } });
  rows.set("seed-a", { id: "seed-a", profile: "anchor", name: "Aye", size: 10, addedAt: 100, blob: { n: 1 } });
  const r = await library.addFiles("anchor", [f("My Song.mp3", 30)]);
  assert.deepEqual(r.rejected, []);
  assert.equal(r.added[0].name, "My Song");
  assert.equal(r.added[0].size, 30);
  const list = await library.listTracks("anchor");
  assert.deepEqual(list.slice(0, 2), [
    { id: "seed-a", name: "Aye", size: 10, addedAt: 100 },
    { id: "seed-b", name: "Bee", size: 20, addedAt: 200 },
  ]);
  assert.deepEqual(await library.getBlob("anchor", "seed-a"), { n: 1 });
  await library.removeTrack("anchor", "seed-a");
  assert.deepEqual((await library.listTracks("anchor")).map((t) => t.id).includes("seed-a"), false);
});

test("B383 listTracks: corrupt rows filtered/sanitised, never throw or fabricate order", async () => {
  rows.set("c-null", null);
  rows.set("c-str", "junk");
  rows.set("c-arr", ["x"]);
  rows.set("c-noid", { profile: "corrupt", name: { toString: () => "Forged" }, size: "10", addedAt: "1", blob: {} });
  rows.set("c-forged", { id: "c-forged", profile: "corrupt", name: 42, size: NaN, addedAt: NaN, blob: {} });
  rows.set("c-dated", { id: "c-dated", profile: "corrupt", name: "Dated", size: 5, addedAt: 50, blob: {} });
  rows.set("c-other", { id: "c-other", profile: "someone-else", name: "Theirs", size: 5, addedAt: 1, blob: {} });
  try {
    const list = await library.listTracks("corrupt");
    assert.deepEqual(list, [
      { id: "c-dated", name: "Dated", size: 5, addedAt: 50 },
      { id: "c-forged", name: "Untitled", size: 0, addedAt: 0 },
    ], "id-less/non-record rows dropped, forged fields fall back, unknown addedAt sorts last");
    allOverride = "junk";
    assert.deepEqual(await library.listTracks("corrupt"), [], "non-array getAll result reads as empty, not a throw");
  } finally {
    allOverride = undefined;
    for (const k of ["c-null", "c-str", "c-arr", "c-noid", "c-forged", "c-dated", "c-other"]) rows.delete(k);
  }
});

test("B383 getBlob/removeTrack: primitive blobs and corrupt ids never reach the player or poison persistence", async () => {
  rows.set("b-str", { id: "b-str", profile: "blobs", name: "S", size: 1, addedAt: 1, blob: "stringblob" });
  rows.set("b-num", { id: "b-num", profile: "blobs", name: "N", size: 1, addedAt: 2, blob: 42 });
  rows.set("b-arr", { id: "b-arr", profile: "blobs", name: "A", size: 1, addedAt: 3, blob: [] });
  assert.equal(await library.getBlob("blobs", "b-str"), null);
  assert.equal(await library.getBlob("blobs", "b-num"), null);
  assert.equal(await library.getBlob("blobs", "b-arr"), null);
  const getsBefore = calls.get;
  for (const badId of [{}, null, undefined, 42, ""]) {
    assert.equal(await library.getBlob("blobs", badId), null);
    await library.removeTrack("blobs", badId);
  }
  assert.equal(calls.get, getsBefore, "corrupt ids are refused before IndexedDB (a DataError there flipped persistent off)");
  assert.equal(library.isPersistent(), true, "the stored library stays visible after corrupt-id calls");
  assert.equal((await library.listTracks("blobs")).length, 3);
});

test("B383 addFiles: corrupt sizes are rejected, Infinity keeps the too-big shape", async () => {
  const r = await library.addFiles("sizes", [
    f("a.mp3", "10"), f("b.mp3", NaN), f("c.mp3", -5), f("d.mp3", true),
    { name: "e.mp3", type: "audio/mpeg" }, f("f.mp3", Infinity), f("g.mp3", 10),
  ]);
  assert.deepEqual(r.added.map((t) => [t.name, t.size]), [["g", 10]]);
  assert.deepEqual(r.rejected.map((x) => x.reason),
    ["not-audio", "not-audio", "not-audio", "not-audio", "not-audio", "too-big"]);
  assert.deepEqual((await library.listTracks("sizes")).map((t) => t.name), ["g"], "no corrupt-size track is stored");
});

test("B383 addFiles: forged name/type coercion fabricates no track or title", async () => {
  const arrFile = ["x"];
  arrFile.name = "arr.mp3"; arrFile.size = 10; arrFile.type = "audio/mpeg";
  const r = await library.addFiles("forged", [
    { name: { toString: () => "Forged.mp3" }, size: 10, type: "text/plain" },
    { name: ["Arr.mp3"], size: 10, type: "" },
    { name: "x.txt", size: 10, type: { toString: () => "audio/mpeg" } },
    { name: "y.txt", size: 10, type: ["audio/mpeg"] },
    { name: { toString: () => { throw new Error("boom"); } }, size: 10, type: "" },
    arrFile,
    { name: 123, size: 10, type: "audio/mpeg" },
  ]);
  assert.deepEqual(r.added.map((t) => t.name), ["Untitled"], "only the real audio file is kept, under the existing default title");
  assert.deepEqual(r.rejected.map((x) => x.reason), Array(6).fill("not-audio"));
  assert.deepEqual(r.rejected.map((x) => x.name), [undefined, undefined, "x.txt", "y.txt", undefined, "arr.mp3"],
    "rejected names are strings or the B354 undefined shape, never coerced objects");
});

test("B383 addFiles: a non-list files argument fabricates no rejections", async () => {
  for (const bad of ["a.mp3", 42, null, undefined, true]) {
    assert.deepEqual(await library.addFiles("nonlist", bad), { added: [], rejected: [] });
  }
});
