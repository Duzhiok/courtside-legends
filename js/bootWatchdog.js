/**
 * Boot watchdog (S-P2-5 step 1: moved out of index.html so the page has no inline
 * <script> left). Classic script, loaded before the app.js module: catches module
 * failures / frozen boots and offers a force-reload. No imports, no exports.
 *
 * B77 follow-up (2026-12-02): the old version fired a single 15 s timer and
 * declared the boot stuck no matter what — but a healthy load legitimately
 * takes 9–28 s on a slow link (B77 measurements; the startup JS graph alone
 * is now ~2 MB gz), so it cried "stuck" on healthy slow loads. Worse, its
 * remedy was location.reload(true): a cache-bypassing reload that re-downloaded
 * the whole ~2 MB module graph plus roster.json, while only removing the roster
 * marker — maximum re-download, minimum cache clearing. Every retry then took
 * another 15–30 s, which is exactly the "stuck on every load" the user saw.
 *
 * Now the watchdog polls and only declares stuck when NO progress has been
 * made for a while (load bar / status text unchanged), never before 20 s, and
 * it hides itself again if progress resumes. The refresh button clears the
 * roster caches for real (marker + Cache Storage + IndexedDB) and does a
 * NORMAL reload, so the JS/CSS stay in the HTTP cache.
 *
 * The stuck UI deliberately touches only the tip element, never the status
 * text or the bar: those two are the progress signal, and the watchdog
 * rewriting them would count as progress and clear its own alarm.
 */
(function () {
  var status = document.getElementById("load-status");
  var bar = document.getElementById("load-bar");
  var tip = document.getElementById("load-watchdog");
  var started = Date.now();
  window.__rosterBootOk = false;

  // Polling, not a single timer: a healthy slow load keeps reporting progress
  // (the bar moves, the status text changes phase), so it must never be
  // called stuck. Only silence counts.
  var POLL_MS = 5000;
  var STUCK_AFTER_MS = 20000;
  var NO_PROGRESS_MS = 15000;

  function progressSignature() {
    return (bar ? String(bar.style.width || "") : "") + "|" + (status ? String(status.textContent || "") : "");
  }
  var lastSig = progressSignature();
  var lastProgressAt = Date.now();
  var stuckShown = false;

  function clearRosterCachesThenReload() {
    // Clear the roster caches for real, then a NORMAL reload: the JS/CSS
    // stay in the HTTP cache (they are versioned with ?v=), so a retry is
    // cheap. Never location.reload(true) — a cache-bypassing reload
    // re-downloads the whole module graph and makes a slow load slower.
    // Every step is best-effort with a 2 s cap: a wedged IndexedDB must
    // never block the reload itself.
    var done = false;
    var go = function () {
      if (done) return;
      done = true;
      try {
        location.reload();
      } catch (e) {}
    };
    try {
      localStorage.removeItem("courtside-roster-cache-key");
    } catch (e) {}
    try {
      if (typeof caches !== "undefined") caches.delete("courtside-roster-raw").catch(function () {});
    } catch (e) {}
    var cleared = false;
    try {
      if (typeof indexedDB === "undefined") {
        cleared = true;
      } else {
        var req = indexedDB.open("courtside-legends", 2);
        req.onsuccess = function () {
          try {
            var db = req.result;
            var tx = db.transaction("roster", "readwrite");
            tx.objectStore("roster").clear();
            tx.oncomplete = function () {
              cleared = true;
              go();
            };
            tx.onerror = function () {
              go();
            };
          } catch (e) {
            go();
          }
        };
        req.onerror = function () {
          go();
        };
        req.onblocked = function () {
          go();
        };
      }
    } catch (e) {
      go();
    }
    if (cleared) {
      go();
      return;
    }
    setTimeout(go, 2000);
  }

  function showTipWithReload(html) {
    if (!tip) return;
    tip.hidden = false;
    tip.innerHTML =
      html + '<br/><button type="button" class="btn small" id="btn-force-reload">强制刷新并清缓存标记</button>';
    var btn = document.getElementById("btn-force-reload");
    if (btn) btn.onclick = clearRosterCachesThenReload;
  }

  function showStuck() {
    if (stuckShown) return;
    stuckShown = true;
    showTipWithReload(
      "已等待 " + Math.round((Date.now() - started) / 1000) + " 秒仍未进入主界面。",
    );
  }

  function hideStuck() {
    if (!stuckShown) return;
    stuckShown = false;
    if (tip) tip.hidden = true;
  }

  window.addEventListener("error", function (e) {
    if (window.__rosterBootOk) return;
    if (status) status.textContent = "脚本错误：" + (e.message || "unknown");
    showTipWithReload("请点下方强制刷新重试（会清除名册缓存，页面脚本缓存保留）。若仍失败，打开控制台查看报错。");
  });
  window.addEventListener("unhandledrejection", function (e) {
    if (window.__rosterBootOk) return;
    var msg = (e.reason && (e.reason.message || e.reason)) || "promise rejected";
    if (status) status.textContent = "加载失败：" + msg;
  });

  function poll() {
    if (window.__rosterBootOk) return;
    var now = Date.now();
    var sig = progressSignature();
    if (sig !== lastSig) {
      lastSig = sig;
      lastProgressAt = now;
      hideStuck(); // a false alarm clears itself the moment loading moves again
    }
    if (now - started >= STUCK_AFTER_MS && now - lastProgressAt >= NO_PROGRESS_MS) {
      showStuck();
    }
    setTimeout(poll, POLL_MS);
  }
  setTimeout(poll, POLL_MS);
})();
