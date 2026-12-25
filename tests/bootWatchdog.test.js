// B77 follow-up (2026-12-02): the old watchdog fired one 15 s timer and
// declared the boot stuck no matter what — but a healthy load legitimately
// takes 9–28 s on a slow link, so it cried "stuck" on healthy slow loads,
// and its remedy (location.reload(true)) re-downloaded everything.
// The watchdog is a classic script, so it runs here in a vm context with a
// fake DOM, a fake clock, and fake storage — no browser needed.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const script = readFileSync(new URL("../js/bootWatchdog.js", import.meta.url), "utf8");
const cacheSrc = readFileSync(new URL("../js/data/rosterCache.js", import.meta.url), "utf8");
const appSrc = readFileSync(new URL("../js/app.js", import.meta.url), "utf8");

function makeHarness({ idbMode = "absent" } = {}) {
  let now = 0;
  const timers = [];
  let nextTimerId = 1;
  const elements = {};
  function el(id) {
    if (!elements[id]) elements[id] = { id, hidden: false, innerHTML: "", textContent: "", style: {}, onclick: null };
    return elements[id];
  }
  el("load-status").textContent = "启动脚本中…若长时间停在这里，请强制刷新（Cmd+Shift+R）";
  el("load-bar").style.width = "0%";
  el("load-watchdog").hidden = true;
  const listeners = {};
  const localStore = new Map();
  const reloadCalls = [];
  const cleared = { caches: [], idb: [] };

  let indexedDB;
  if (idbMode !== "absent") {
    indexedDB = {
      open: () => {
        const req = { result: undefined, onsuccess: null, onerror: null, onblocked: null, onupgradeneeded: null };
        if (idbMode === "hang") return req; // never settles
        setTimeout(() => {
          if (idbMode === "blocked") {
            req.onblocked?.();
            return;
          }
          req.result = {
            transaction: () => {
              const tx = {};
              tx.objectStore = () => ({
                clear: () => {
                  cleared.idb.push("roster");
                  const r = { onsuccess: null, onerror: null };
                  setTimeout(() => {
                    r.onsuccess?.();
                    tx.oncomplete?.();
                  }, 0);
                  return r;
                },
              });
              return tx;
            },
          };
          req.onsuccess?.();
        }, 0);
        return req;
      },
    };
  }

  const sandbox = {
    Date: { now: () => now },
    setTimeout: (fn, ms) => {
      const id = nextTimerId++;
      timers.push({ id, fireAt: now + (ms || 0), fn });
      return id;
    },
    clearTimeout: (id) => {
      const i = timers.findIndex((t) => t.id === id);
      if (i >= 0) timers.splice(i, 1);
    },
    document: { getElementById: (id) => el(id) },
    window: {
      __rosterBootOk: false,
      addEventListener: (type, fn) => {
        (listeners[type] ??= []).push(fn);
      },
    },
    localStorage: {
      getItem: (k) => (localStore.has(k) ? localStore.get(k) : null),
      setItem: (k, v) => localStore.set(k, String(v)),
      removeItem: (k) => localStore.delete(k),
    },
    location: { reload: (...args) => reloadCalls.push(args) },
    indexedDB,
    caches: {
      delete: async (name) => {
        cleared.caches.push(name);
        return true;
      },
    },
  };
  vm.createContext(sandbox);
  vm.runInContext(script, sandbox);

  function advance(ms) {
    const target = now + ms;
    for (;;) {
      timers.sort((a, b) => a.fireAt - b.fireAt);
      const next = timers.find((t) => t.fireAt <= target);
      if (!next) break;
      timers.splice(timers.indexOf(next), 1);
      now = next.fireAt;
      next.fn();
    }
    now = target;
  }
  return { el, advance, listeners, localStore, reloadCalls, cleared, windowObj: sandbox.window, get now() { return now; } };
}

async function waitFor(cond, { timeoutMs = 2000, stepMs = 10 } = {}) {
  const started = Date.now();
  for (;;) {
    if (cond()) return;
    if (Date.now() - started > timeoutMs) throw new Error("waitFor timed out");
    await new Promise((r) => setTimeout(r, stepMs));
  }
}

test("progress happening: no stuck UI even past 20 s", () => {
  const h = makeHarness();
  for (let i = 0; i < 6; i++) {
    h.advance(4999);
    h.el("load-status").textContent = `phase ${i}`;
    h.advance(1);
    assert.equal(h.el("load-watchdog").hidden, true, `must not cry stuck while loading reports progress (t=${h.now}ms)`);
  }
  assert.equal(h.now, 30000);
});

test("silence: no stuck UI at 15 s, stuck UI at 20 s", () => {
  const h = makeHarness();
  h.advance(15000);
  assert.equal(h.el("load-watchdog").hidden, true, "15 s of silence is still within the grace period");
  h.advance(5000);
  assert.equal(h.el("load-watchdog").hidden, false, "20 s with zero progress is stuck");
  assert.match(h.el("load-watchdog").innerHTML, /已等待 20 秒/);
  assert.equal(typeof h.el("btn-force-reload").onclick, "function", "the stuck UI must offer the force refresh");
});

test("stuck clears itself the moment loading moves again", () => {
  const h = makeHarness();
  h.advance(20000);
  assert.equal(h.el("load-watchdog").hidden, false);
  h.el("load-status").textContent = "正在加载名册…";
  h.advance(5000);
  assert.equal(h.el("load-watchdog").hidden, true, "a false alarm must clear itself on resumed progress");
});

test("boot ok: never stuck, polling stops", () => {
  const h = makeHarness();
  h.windowObj.__rosterBootOk = true;
  h.advance(60000);
  assert.equal(h.el("load-watchdog").hidden, true);
});

test("script error: shows the fixed reload button, which reloads normally", () => {
  const h = makeHarness();
  h.localStore.set("courtside-roster-cache-key", "v73|1|2026-10-15d|23452");
  h.listeners.error[0]({ message: "boom" });
  // B348: the message lives in the tip — status is the progress signal and
  // writing it made poll() hide the refresh remedy as "progress resumed".
  assert.match(h.el("load-watchdog").innerHTML, /脚本错误：boom/);
  assert.doesNotMatch(h.el("load-status").textContent, /脚本错误/);
  assert.equal(h.el("load-watchdog").hidden, false);
  h.el("btn-force-reload").onclick();
  assert.equal(h.localStore.has("courtside-roster-cache-key"), false, "the marker must be cleared");
  assert.equal(h.reloadCalls.length, 1);
  assert.equal(h.reloadCalls[0].length, 0, "reload must be called with no arguments — never reload(true)");
});

test("force refresh clears the roster caches for real and reloads normally", async () => {
  const h = makeHarness({ idbMode: "ok" });
  h.localStore.set("courtside-roster-cache-key", "v73|1|2026-10-15d|23452");
  h.advance(20000);
  assert.equal(h.el("load-watchdog").hidden, false);
  h.el("btn-force-reload").onclick();
  // The fake IDB clear completes on real timers; poll instead of a fixed
  // sleep so a loaded machine cannot flake the test.
  await waitFor(() => h.reloadCalls.length === 1);
  assert.equal(h.localStore.has("courtside-roster-cache-key"), false);
  assert.deepEqual(h.cleared.caches, ["courtside-roster-raw"]);
  assert.deepEqual(h.cleared.idb, ["roster"]);
  assert.equal(h.reloadCalls.length, 1, "exactly one reload");
  assert.equal(h.reloadCalls[0].length, 0, "a normal reload — the JS/CSS stay in the HTTP cache");
});

test("wedged IndexedDB still reloads via the 2 s cap", () => {
  const h = makeHarness({ idbMode: "hang" });
  h.advance(20000);
  h.el("btn-force-reload").onclick();
  assert.equal(h.reloadCalls.length, 0, "must not reload synchronously while the clear is pending");
  h.advance(2000);
  assert.equal(h.reloadCalls.length, 1);
  assert.equal(h.reloadCalls[0].length, 0);
});

test("blocked IndexedDB open still reloads (no waiting on another tab)", () => {
  const h = makeHarness({ idbMode: "blocked" });
  h.advance(20000);
  h.el("btn-force-reload").onclick();
  h.advance(2000);
  assert.equal(h.reloadCalls.length, 1);
  assert.equal(h.reloadCalls[0].length, 0);
});

const stripComments = (src) =>
  src
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|\s)\/\/.*$/gm, "$1");

test("source pins: no cache-bypassing reload in the watchdog, and its cache names match rosterCache.js", () => {
  const code = stripComments(script);
  assert.ok(!code.includes("reload(true)"), "the watchdog must never call location.reload(true)");
  assert.ok(code.includes("location.reload()"), "the refresh must be a normal reload");
  for (const [label, pattern] of [
    ["LS key", /const LS_KEY = "([^"]+)"/],
    ["DB name", /const DB_NAME = "([^"]+)"/],
    ["store", /const STORE = "([^"]+)"/],
    ["Cache Storage name", /const CACHE_NAME = "([^"]+)"/],
  ]) {
    const value = cacheSrc.match(pattern)?.[1];
    assert.ok(value, `rosterCache.js ${label} not found`);
    assert.ok(script.includes(`"${value}"`), `bootWatchdog.js must use the same ${label} (${value}) as rosterCache.js`);
  }
});

test("source pin: the boot-error tip in app.js offers the same clear-and-restart button", () => {
  assert.ok(!appSrc.includes("location.reload(true)"), "app.js must not do a cache-bypassing reload");
  assert.ok(appSrc.includes("名册加载失败，可清理缓存后重启"), "the boot-error tip must offer clear-and-restart from the loading screen");
});
