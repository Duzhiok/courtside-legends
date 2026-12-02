// B77 follow-up (2026-12-02): the roster load chain used to have no timeouts —
// a hung IndexedDB open (versionchange blocked by another tab) or a stalled
// fetch stalled boot forever, and the only remedy was the watchdog's
// cache-bypassing reload. Every step now fails into the next fallback.
// These tests stub the browser globals (indexedDB / caches / fetch /
// localStorage) — rosterCache.js only touches them inside functions, so the
// module imports cleanly in node.
import test from "node:test";
import assert from "node:assert/strict";
import {
  ROSTER_CACHE_TIMEOUTS,
  fetchRosterJson,
  loadCachedPlayers,
  loadCachedPlayersFast,
  rosterCacheKey,
  setRosterCacheTimeouts,
  withTimeout,
} from "../js/data/rosterCache.js";

const META = { version: 1, generated: "2026-10-15d", count: 23452 };
const LS_KEY = "courtside-roster-cache-key";

// Guard so a regression that hangs fails the test instead of the suite.
const guard = (p, ms = 5000) => withTimeout(p, ms, "test guard");

// Minimal fake IndexedDB: a Map-backed store with the async request pattern
// the production code uses. mode: "ok" | "hang-open" | "blocked" | "error-open".
class FakeRequest {
  constructor() {
    this.result = undefined;
    this.error = null;
    this.onsuccess = null;
    this.onerror = null;
    this.onblocked = null;
    this.onupgradeneeded = null;
  }
  _fire(which, result) {
    this.result = result;
    if (typeof this[which] === "function") this[which]();
  }
}

function makeFakeIDB({ mode = "ok", store = new Map() } = {}) {
  const db = {
    objectStoreNames: { contains: () => true },
    transaction() {
      const tx = { oncomplete: null, onerror: null, _pending: 0 };
      const finish = () => {
        tx._pending -= 1;
        if (tx._pending === 0) setTimeout(() => tx.oncomplete?.(), 0);
      };
      return {
        objectStore: () => ({
          get: (key) => {
            const req = new FakeRequest();
            tx._pending += 1;
            setTimeout(() => {
              req._fire("onsuccess", store.has(key) ? store.get(key) : null);
              finish();
            }, 0);
            return req;
          },
          put: (value, key) => {
            const req = new FakeRequest();
            tx._pending += 1;
            setTimeout(() => {
              store.set(key, value);
              req._fire("onsuccess", undefined);
              finish();
            }, 0);
            return req;
          },
          delete: (key) => {
            const req = new FakeRequest();
            tx._pending += 1;
            setTimeout(() => {
              store.delete(key);
              req._fire("onsuccess", undefined);
              finish();
            }, 0);
            return req;
          },
          clear: () => {
            const req = new FakeRequest();
            tx._pending += 1;
            setTimeout(() => {
              store.clear();
              req._fire("onsuccess", undefined);
              finish();
            }, 0);
            return req;
          },
          getAllKeys: () => {
            const req = new FakeRequest();
            tx._pending += 1;
            setTimeout(() => {
              req._fire("onsuccess", [...store.keys()]);
              finish();
            }, 0);
            return req;
          },
        }),
      };
    },
  };
  return {
    open: () => {
      const req = new FakeRequest();
      if (mode === "hang-open") return req; // never settles
      setTimeout(() => {
        if (mode === "blocked") req._fire("onblocked");
        else if (mode === "error-open") req._fire("onerror");
        else req._fire("onsuccess", db);
      }, 0);
      return req;
    },
    __store: store,
  };
}

function makeLocalStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
    __map: map,
  };
}

function makeFetch({ meta = META, roster = null, hangUrls = [] } = {}) {
  const calls = [];
  const fetch = async (url) => {
    calls.push(String(url));
    if (hangUrls.some((u) => String(url).includes(u))) return new Promise(() => {});
    const data = String(url).includes("roster.meta.json") ? meta : roster;
    const res = { ok: true, status: 200, json: async () => data, clone: () => res };
    return res;
  };
  fetch.__calls = calls;
  return fetch;
}

function makeCaches({ matchResult = null, matchHang = false } = {}) {
  const calls = [];
  return {
    open: async () => ({
      match: async (url) => {
        calls.push(["match", String(url)]);
        if (matchHang) return new Promise(() => {});
        return matchResult;
      },
      put: async (url) => {
        calls.push(["put", String(url)]);
      },
      delete: async (name) => {
        calls.push(["delete", String(name)]);
        return true;
      },
    }),
    __calls: calls,
  };
}

const savedTimeouts = { ...ROSTER_CACHE_TIMEOUTS };
function tinyTimeouts() {
  setRosterCacheTimeouts({ openDbMs: 10, metaMs: 10, cacheMatchMs: 10, rosterFetchMs: 10, loadChunksMs: 50 });
}
function restoreTimeouts() {
  setRosterCacheTimeouts(savedTimeouts);
}

const originals = {
  indexedDB: globalThis.indexedDB,
  caches: globalThis.caches,
  fetch: globalThis.fetch,
  localStorage: globalThis.localStorage,
};
function restoreGlobals() {
  globalThis.indexedDB = originals.indexedDB;
  globalThis.caches = originals.caches;
  globalThis.fetch = originals.fetch;
  globalThis.localStorage = originals.localStorage;
}

function storeWithCards(meta = META) {
  const key = rosterCacheKey(meta);
  const store = new Map();
  store.set(`${key}::manifest`, { key, meta, schema: 73, count: 3, chunks: 1, chunkSize: 1500, savedAt: 1 });
  store.set(`${key}::c0`, { i: 0, players: [{ id: "a" }, { id: "b" }, { id: "c" }] });
  return { store, key };
}

test("withTimeout: resolves with the value for a fast promise", async () => {
  assert.equal(await withTimeout(Promise.resolve(42), 50, "fast"), 42);
});

test("withTimeout: rejects a never-settling promise after the timeout", async () => {
  await assert.rejects(withTimeout(new Promise(() => {}), 10, "hung step"), /hung step timed out after 10ms/);
});

test("withTimeout: a late resolve after the timeout is dropped, not delivered", async () => {
  const late = new Promise((resolve) => setTimeout(() => resolve("too late"), 30));
  await assert.rejects(withTimeout(late, 10, "late"), /late timed out after 10ms/);
  assert.equal(await late, "too late", "the underlying promise still resolves on its own time");
});

test("fast path happy path: remembered key loads the chunked cards without fetching", async () => {
  const { store, key } = storeWithCards();
  globalThis.indexedDB = makeFakeIDB({ store });
  globalThis.caches = makeCaches();
  const fetch = makeFetch();
  globalThis.fetch = fetch;
  globalThis.localStorage = makeLocalStorage({ [LS_KEY]: key });
  try {
    const hit = await guard(loadCachedPlayersFast());
    assert.deepEqual(hit, [{ id: "a" }, { id: "b" }, { id: "c" }]);
    assert.ok(
      fetch.__calls.every((u) => u.includes("roster.meta.json")),
      "the only fetch on a remembered-key hit is the background meta revalidation — the cards themselves must come from IndexedDB",
    );
  } finally {
    restoreGlobals();
  }
});

test("fast path falls back to the meta-derived key when nothing is remembered", async () => {
  const { store, key } = storeWithCards();
  globalThis.indexedDB = makeFakeIDB({ store });
  globalThis.caches = makeCaches();
  const fetch = makeFetch();
  globalThis.fetch = fetch;
  globalThis.localStorage = makeLocalStorage();
  try {
    const hit = await guard(loadCachedPlayersFast());
    assert.deepEqual(hit, [{ id: "a" }, { id: "b" }, { id: "c" }]);
    assert.ok(fetch.__calls.some((u) => u.includes("roster.meta.json")), "must fetch the meta to derive the key");
    assert.equal(globalThis.localStorage.getItem(LS_KEY), key, "a hit remembers the key for the next load");
  } finally {
    restoreGlobals();
  }
});

test("fast path does not hang when IndexedDB open never settles: it falls through to null", async () => {
  globalThis.indexedDB = makeFakeIDB({ mode: "hang-open" });
  globalThis.caches = makeCaches();
  globalThis.fetch = makeFetch();
  globalThis.localStorage = makeLocalStorage();
  tinyTimeouts();
  try {
    const started = Date.now();
    const hit = await guard(loadCachedPlayersFast());
    assert.equal(hit, null);
    assert.ok(Date.now() - started < 2000, "must fail fast, not hang for the 5 s production timeout");
  } finally {
    restoreTimeouts();
    restoreGlobals();
  }
});

test("fast path does not hang when IndexedDB open is blocked by another tab", async () => {
  globalThis.indexedDB = makeFakeIDB({ mode: "blocked" });
  globalThis.caches = makeCaches();
  globalThis.fetch = makeFetch();
  globalThis.localStorage = makeLocalStorage();
  tinyTimeouts();
  try {
    const hit = await guard(loadCachedPlayersFast());
    assert.equal(hit, null, "a blocked open must reject into the fallback, not hang");
  } finally {
    restoreTimeouts();
    restoreGlobals();
  }
});

test("fast path returns null (not a hang) when the meta fetch never settles", async () => {
  globalThis.indexedDB = makeFakeIDB();
  globalThis.caches = makeCaches();
  globalThis.fetch = makeFetch({ hangUrls: ["roster.meta.json"] });
  globalThis.localStorage = makeLocalStorage();
  tinyTimeouts();
  try {
    const hit = await guard(loadCachedPlayersFast());
    assert.equal(hit, null);
  } finally {
    restoreTimeouts();
    restoreGlobals();
  }
});

test("loadCachedPlayers (secondary path) reads the chunks for the meta key", async () => {
  // The secondary path requires players.length === meta.count (a partial
  // cache must not load), so the fake meta and the fake store must agree.
  const smallMeta = { ...META, count: 3 };
  const { store } = storeWithCards(smallMeta);
  globalThis.indexedDB = makeFakeIDB({ store });
  globalThis.localStorage = makeLocalStorage();
  try {
    const hit = await guard(loadCachedPlayers(smallMeta));
    assert.deepEqual(hit, [{ id: "a" }, { id: "b" }, { id: "c" }]);
  } finally {
    restoreGlobals();
  }
});

test("fetchRosterJson: a hanging Cache Storage match falls back to the network fetch", async () => {
  const roster = { version: 1, generated: "2026-10-15d", count: 1, players: [{ id: "x" }] };
  globalThis.caches = makeCaches({ matchHang: true });
  globalThis.fetch = makeFetch({ roster });
  tinyTimeouts();
  try {
    const { data, fromCache } = await guard(fetchRosterJson("./js/data/roster.json"));
    assert.deepEqual(data, roster);
    assert.equal(fromCache, false);
  } finally {
    restoreTimeouts();
    restoreGlobals();
  }
});

test("fetchRosterJson: a current Cache Storage copy is still used (no regression)", async () => {
  const roster = { version: 1, generated: "2026-10-15d", count: 1, players: [{ id: "x" }] };
  const hit = { json: async () => roster };
  globalThis.caches = makeCaches({ matchResult: hit });
  const fetch = makeFetch({ roster });
  globalThis.fetch = fetch;
  try {
    const { data, fromCache } = await guard(fetchRosterJson("./js/data/roster.json"));
    assert.deepEqual(data, roster);
    assert.equal(fromCache, true);
    assert.ok(fetch.__calls.some((u) => u.includes("roster.meta.json")), "the cached copy is revalidated against the meta");
  } finally {
    restoreGlobals();
  }
});

test("fetchRosterJson: a hanging network fetch rejects with a timeout instead of hanging boot", async () => {
  globalThis.caches = undefined;
  globalThis.fetch = makeFetch({ hangUrls: ["roster.json"] });
  tinyTimeouts();
  try {
    await assert.rejects(guard(fetchRosterJson("./js/data/roster.json")), /roster\.json fetch timed out/);
  } finally {
    restoreTimeouts();
    restoreGlobals();
  }
});
