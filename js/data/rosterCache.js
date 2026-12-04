/**
 * Local cache for the full roster:
 * 1) IndexedDB — processed season cards in chunks (skip seasonToCard rebuild)
 * 2) Cache Storage — raw roster.json (skip network on rebuild)
 * 3) roster.meta.json — tiny file to validate cache without parsing 6MB JSON
 *
 * Cards are stored in CHUNKS so reading/writing does not freeze the tab for minutes.
 * Bump SCHEMA when card fields / intangibles logic change so old caches invalidate.
 */
// tests/cardSchema.test.js fails when the cards this app builds change without a bump here.
export const ROSTER_SCHEMA = 74; // bump: 2026-12-04 the three block skills (rim_protector / not_in_my_house / block_artist) lose their minSpeed gate: centres' derived card speed is 37-49, it shut out Duncan/Mutombo/Eaton/Olajuwon/Robinson/Wallace. Earlier: 2026-11-26 Westbrook gains poster_slam + keeps motor_engine (age drop removed); Brooks 2018 anchor gains defense 54 (was formula 49); cards change
// stopped overriding his `three` rating with a flat 66-80 regardless of season -- real NBA2K
// data rated his jumper in the high 70s EVERY year even in his worst shooting seasons (28.5%
// in 2019, 27.0% in 2021) and only matched the box-score formula in his genuinely good
// shooting years (2016 at 38.8%, 2024 at 39.5%). Dropped the anchor override for `three` on
// seasons with real box-score data (2015-2025) so it now swings 46-77 with his actual accuracy
// instead of sitting in the high-70s no matter how he actually shot that year.
// (schema 49 was: Isiah Thomas (thomais01, 活塞坏小子队长) gets a signature
// kit (场上指挥家/传球魔术/杀手时刻/劲爆第一步) instead of no skills at all -- distinct from the
// other Isaiah Thomas (thomais02) one letter off in the name.
// schema 48 was: Isaiah Thomas (thomais02, 微笑刺客) gets a signature kit (杀手时刻/抛投大师/
// 无解单打/节奏大师) instead of no skills at all.
// schema 47 was: Wikipedia auto-discovery tier (photos.wiki.js) adds ~2,560 credited real
// photos covering ~2,630 people who previously had no portrait beyond the bbref hotlink/
// generated avatar -- see scripts/photos/discover-wiki.mjs.
// schema 46 was: Matt Barnes gets 场上恶汉 (enforcer); Paul George drops 三分雨/中投大师
// for 运球节奏大师, keeps 中投刺客. schema 45 was: fixed PF-era players stuck at SF --
// Garnett/Malone/Barkley/Rodman/McHale/Oakley/Willis/Kemp/etc. -- Rondo stuck at SF, Rondo/Butler
// given signature skill kits, hiddenTier no longer requires ppg alone, Middleton height fixed)
const DB_NAME = "courtside-legends";
const STORE = "roster";
const DB_VERSION = 2;
const CACHE_NAME = "courtside-roster-raw";
const META_URL = "./js/data/roster.meta.json";
const LS_KEY = "courtside-roster-cache-key";
const CHUNK = 1500;

/**
 * Fail-fast timeouts for the roster load chain (B77 follow-up, 2026-12-02).
 * A hung IndexedDB open (e.g. a versionchange blocked by another tab) or a
 * stalled fetch used to stall boot forever: nothing in the chain had a
 * timeout, so the 15 s watchdog was the only thing that noticed — and its
 * remedy (location.reload(true)) re-downloaded everything. Every step below
 * now fails into the next fallback instead of hanging. The values are
 * generous on purpose: a healthy load legitimately takes 9–28 s on a slow
 * link (B77 measurements), so these only fire when a step is genuinely
 * wedged, never on a healthy slow load.
 */
export const ROSTER_CACHE_TIMEOUTS = {
  openDbMs: 5000,
  metaMs: 5000,
  cacheMatchMs: 5000,
  rosterFetchMs: 60000,
  loadChunksMs: 10000,
};

// Test hook (cf. firstRunTip.resetTipSession): tests shrink the timeouts so a
// hung fake fails fast. Production never calls this.
export function setRosterCacheTimeouts(partial) {
  Object.assign(ROSTER_CACHE_TIMEOUTS, partial || {});
}

/** Race a promise against a timer; a late rejection is swallowed so it never surfaces as unhandled. */
export function withTimeout(promise, ms, label) {
  let timer = null;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${label || "operation"} timed out after ${ms}ms`)), ms);
  });
  promise.then(undefined, () => {});
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

function openDb() {
  return withTimeout(
    new Promise((resolve, reject) => {
      if (typeof indexedDB === "undefined") {
        reject(new Error("no indexedDB"));
        return;
      }
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE);
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error("idb open failed"));
      // A versionchange blocked by another tab never settles onsuccess —
      // fail into the next fallback instead of hanging boot forever.
      req.onblocked = () => reject(new Error("idb open blocked by another tab"));
    }),
    ROSTER_CACHE_TIMEOUTS.openDbMs,
    "indexedDB open",
  );
}

function idbGet(key) {
  return openDb().then(
    (db) =>
      new Promise((resolve, reject) => {
        const tx = db.transaction(STORE, "readonly");
        const req = tx.objectStore(STORE).get(key);
        req.onsuccess = () => resolve(req.result ?? null);
        req.onerror = () => reject(req.error);
      })
  );
}

function idbPut(key, value) {
  return openDb().then(
    (db) =>
      new Promise((resolve, reject) => {
        const tx = db.transaction(STORE, "readwrite");
        tx.objectStore(STORE).put(value, key);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      })
  );
}

function idbDelete(key) {
  return openDb().then(
    (db) =>
      new Promise((resolve, reject) => {
        const tx = db.transaction(STORE, "readwrite");
        tx.objectStore(STORE).delete(key);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      })
  );
}

function idbKeys() {
  return openDb().then(
    (db) =>
      new Promise((resolve, reject) => {
        const tx = db.transaction(STORE, "readonly");
        const req = tx.objectStore(STORE).getAllKeys();
        req.onsuccess = () => resolve(req.result || []);
        req.onerror = () => reject(req.error);
      })
  );
}

/**
 * Delete every stored entry that does not belong to `keepKey` (old schemas / old roster builds). Each rebuild used to
 * add a full ~23k-card copy and never removed the previous one, so IndexedDB grew by tens of MB per deploy.
 */
async function dropStaleEntries(keepKey) {
  const keys = await idbKeys();
  let n = 0;
  for (const k of keys) {
    if (typeof k === "string" && (k === keepKey || k.startsWith(`${keepKey}::`))) continue;
    await idbDelete(k);
    n += 1;
  }
  return n;
}

function yieldPaint() {
  return new Promise((r) => setTimeout(r, 0));
}

/**
 * A remembered key from an older ROSTER_SCHEMA must never be loaded. The fast path used to
 * trust whatever key localStorage remembered, so a bump only took effect one reload later —
 * and cards built by old code (with old skills) survived code changes.
 */
export function isCurrentSchemaKey(key) {
  return typeof key === "string" && key.startsWith(`v${ROSTER_SCHEMA}|`);
}

export function rosterCacheKey(meta) {
  return `v${ROSTER_SCHEMA}|${meta.version ?? "?"}|${meta.generated ?? "?"}|${meta.count ?? 0}`;
}

function rememberKey(meta, key) {
  try {
    localStorage.setItem(LS_KEY, key);
  } catch (_) {
    /* private mode / quota */
  }
}

function rememberedKey() {
  try {
    return localStorage.getItem(LS_KEY) || null;
  } catch (_) {
    return null;
  }
}

function chunkKey(base, i) {
  return `${base}::c${i}`;
}

function manifestKey(base) {
  return `${base}::manifest`;
}

/** True when a cached roster.json is the build the server's meta names (or the meta can't be read: offline keeps the copy). */
async function rawCopyIsCurrent(data) {
  try {
    const meta = await fetchRosterMeta();
    return (data?.generated ?? null) === (meta?.generated ?? null) && (data?.version ?? null) === (meta?.version ?? null);
  } catch (_) {
    return true;
  }
}

/** Tiny metadata fetch (~100 bytes). */
async function fetchRosterMeta() {
  const res = await withTimeout(fetch(META_URL, { cache: "no-cache" }), ROSTER_CACHE_TIMEOUTS.metaMs, "roster.meta.json fetch");
  if (!res.ok) throw new Error(`roster.meta.json HTTP ${res.status}`);
  return res.json();
}

/** Load chunked players for a cache key; yields between chunks for UI. */
async function loadChunks(baseKey, onProgress) {
  const man = await idbGet(manifestKey(baseKey));
  if (!man?.chunks || !man.count) {
    // Legacy single-blob format (schema ≤4)
    const legacy = await idbGet(baseKey);
    if (legacy?.players?.length) return legacy.players;
    return null;
  }
  const out = new Array(man.count);
  let filled = 0;
  for (let i = 0; i < man.chunks; i++) {
    const part = await idbGet(chunkKey(baseKey, i));
    const arr = part?.players;
    if (!arr?.length) return null;
    for (let j = 0; j < arr.length; j++) out[filled++] = arr[j];
    onProgress?.(0.1 + 0.75 * ((i + 1) / man.chunks), "cache");
    await yieldPaint();
  }
  if (filled !== man.count) return null;
  return out;
}

/**
 * Fast path: IndexedDB processed cards without parsing roster.json.
 */
export async function loadCachedPlayersFast(onProgress) {
  onProgress?.(0.04, "cache");
  await yieldPaint();

  try {
    const tryLoad = async (key) => {
      if (!key) return null;
      onProgress?.(0.08, "cache");
      await yieldPaint();
      return withTimeout(loadChunks(key, onProgress), ROSTER_CACHE_TIMEOUTS.loadChunksMs, "IndexedDB chunk read");
    };

    const remembered = rememberedKey();
    const hit = isCurrentSchemaKey(remembered) ? await tryLoad(remembered) : null;
    if (hit?.length) {
      revalidateMetaInBackground(remembered);
      onProgress?.(0.92, "cache");
      return hit;
    }

    onProgress?.(0.1, "cache");
    const meta = await fetchRosterMeta();
    const key = rosterCacheKey(meta);
    const hit2 = await tryLoad(key);
    if (hit2?.length) {
      rememberKey(meta, key);
      onProgress?.(0.92, "cache");
      return hit2;
    }
  } catch (e) {
    console.warn("[rosterCache] fast path failed", e);
  }
  return null;
}

function revalidateMetaInBackground(cachedKey) {
  if (!cachedKey) return;
  fetchRosterMeta()
    .then((meta) => {
      const next = rosterCacheKey(meta);
      if (next !== cachedKey) {
        console.info("[rosterCache] meta changed — next reload will rebuild", { cachedKey, next });
        try {
          localStorage.removeItem(LS_KEY);
        } catch (_) {
          /* ignore */
        }
      }
    })
    .catch(() => {});
}

export async function loadCachedPlayers(meta) {
  try {
    const key = rosterCacheKey(meta);
    const players = await withTimeout(loadChunks(key, null), ROSTER_CACHE_TIMEOUTS.loadChunksMs, "IndexedDB chunk read");
    if (players?.length && players.length === (meta.count || players.length)) {
      rememberKey(meta, key);
      return players;
    }
  } catch (e) {
    console.warn("[rosterCache] read failed", e);
  }
  return null;
}

/** Persist processed cards in chunks (background OK). */
export async function saveCachedPlayers(meta, players) {
  const key = rosterCacheKey(meta);
  try {
    const chunks = Math.ceil(players.length / CHUNK);
    await idbPut(manifestKey(key), {
      key,
      meta,
      schema: ROSTER_SCHEMA,
      count: players.length,
      chunks,
      chunkSize: CHUNK,
      savedAt: Date.now(),
    });
    for (let i = 0; i < chunks; i++) {
      const slice = players.slice(i * CHUNK, (i + 1) * CHUNK);
      await idbPut(chunkKey(key, i), { i, players: slice });
      await yieldPaint();
    }
    // Drop legacy blob if present
    try {
      await idbDelete(key);
    } catch (_) {
      /* ignore */
    }
    rememberKey(meta, key);
    try {
      const dropped = await dropStaleEntries(key);
      if (dropped) console.info(`[rosterCache] removed ${dropped} stale entries`);
    } catch (_) {
      /* best effort */
    }
    console.info(`[rosterCache] saved ${players.length} cards in ${chunks} chunks → ${key}`);
  } catch (e) {
    console.warn("[rosterCache] write failed (quota?). Rebuild will run every visit until this works.", e);
    try {
      localStorage.removeItem(LS_KEY);
    } catch (_) {
      /* ignore */
    }
  }
}

/** Fetch roster.json via Cache Storage when possible. */
export async function fetchRosterJson(url = "./js/data/roster.json", onProgress) {
  onProgress?.(0.05, "download");
  if (typeof caches !== "undefined") {
    try {
      const cache = await caches.open(CACHE_NAME);
      const hit = await withTimeout(cache.match(url), ROSTER_CACHE_TIMEOUTS.cacheMatchMs, "Cache Storage match");
      if (hit) {
        onProgress?.(0.1, "cache");
        await yieldPaint();
        const data = await hit.json();
        // The raw copy was trusted forever: after a deploy the cards were rebuilt from the OLD roster.json and stored
        // under the NEW meta key. Use it only while it is still the build roster.meta.json names.
        if (await rawCopyIsCurrent(data)) {
          onProgress?.(0.2, "download");
          return { data, fromCache: true };
        }
        await cache.delete(url);
      }
    } catch (e) {
      console.warn("[rosterCache] cache read", e);
    }
  }

  onProgress?.(0.08, "download");
  const res = await withTimeout(fetch(url), ROSTER_CACHE_TIMEOUTS.rosterFetchMs, "roster.json fetch");
  if (!res.ok) throw new Error(`roster.json HTTP ${res.status}`);
  if (typeof caches !== "undefined") {
    // Fire-and-forget: the data is parsed from `res` below, so a hung put
    // must not stall the load. A put that never lands just means the next
    // load downloads again (Cache Storage puts are atomic, so no partial
    // entry is ever served).
    try {
      const cache = await caches.open(CACHE_NAME);
      cache.put(url, res.clone()).catch(() => {});
    } catch (e) {
      console.warn("[rosterCache] cache write", e);
    }
  }
  onProgress?.(0.12, "download");
  await yieldPaint();
  const data = await res.json();
  onProgress?.(0.2, "download");
  return { data, fromCache: false };
}

export async function clearRosterCache() {
  try {
    localStorage.removeItem(LS_KEY);
  } catch (_) {
    /* ignore */
  }
  try {
    if (typeof caches !== "undefined") await caches.delete(CACHE_NAME);
  } catch (_) {
    /* ignore */
  }
  try {
    const db = await openDb();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, "readwrite");
      tx.objectStore(STORE).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch (_) {
    /* ignore */
  }
}
