// A mid-game autosave that cannot write used to say nothing (B162 leftover: a 2.3 MB challenge save sits near the ~5 MB localStorage quota). Real browser:
//   node scripts/qa/autosave-failure-notice.mjs <baseUrl>
import { chromium } from "playwright-core";

const BASE = process.argv[2] || "http://127.0.0.1:5173/";
const EXE = `${process.env.HOME}/Library/Caches/ms-playwright/chromium_headless_shell-1208/chrome-headless-shell-mac-arm64/chrome-headless-shell`;
const NOTICE = /自动保存失败|Autosave failed/;
let pass = 0, fail = 0;
const check = (ok, msg) => { ok ? pass++ : fail++; console.log(`${ok ? "PASS" : "FAIL"}  ${msg}`); };

const browser = await chromium.launch({ executablePath: EXE });
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
const errors = [], dialogs = [];
page.on("pageerror", (e) => errors.push(e.message));
page.on("dialog", (d) => { dialogs.push(d.message()); d.dismiss(); });
// Quick play is the shortest way to a live game (#screen-game with a running sim); the first-run guide would cover the page, so mark it seen first.
await page.addInitScript(() => { try { localStorage.setItem("cls_guide_first_run_v1", "seen"); } catch {} });
await page.goto(BASE, { waitUntil: "domcontentloaded" });
await page.waitForFunction(() => window.__rosterBootOk === true, null, { timeout: 120000 });
await page.click("#btn-play-now");
await page.waitForSelector("#screen-game.active", { timeout: 60000 });
await page.waitForTimeout(1500);
// On unload only a PAUSED live game (or the long career) is autosaved; a running one is deliberately left alone (flowGuard.unloadAction).
await page.click("#btn-pause-sim");
await page.waitForTimeout(500);

const notices = () => page.evaluate((src) => [...document.querySelectorAll("#play-feed .event, #play-feed > *")].filter((el) => new RegExp(src).test(el.textContent)).length, NOTICE.source);
const unload = () => page.evaluate(() => window.dispatchEvent(new Event("beforeunload")));
const failWrites = (on) => page.evaluate((on) => {
  if (!window.__realSetItem) window.__realSetItem = Storage.prototype.setItem;
  Storage.prototype.setItem = on
    ? function (k, v) { if (k === "cls_savegame_v1") throw new DOMException("quota", "QuotaExceededError"); return window.__realSetItem.call(this, k, v); }
    : window.__realSetItem;
}, on);

await unload();
check((await notices()) === 0, "1. storage works: no failure notice");

await failWrites(true);
await unload();
check((await notices()) === 1, "2. the write fails: one notice in the match feed");
const txt = await page.evaluate(() => document.querySelector("#play-feed").textContent.replace(/\s+/g, " "));
check(/手动保存|Save by hand/.test(txt), "   ... and it says what to do (save by hand / free space)");

await unload(); await unload();
check((await notices()) === 1, "3. it keeps failing: still one notice (no flooding)");

await failWrites(false);
await unload();
check((await notices()) === 1, "4. storage recovers: nothing new is said");

await failWrites(true);
await unload();
check((await notices()) === 2, "5. it fails again later: the notice comes back (a success re-armed it)");

check(dialogs.length === 0, `no alert() for an automatic save (${dialogs.length})`);
check(errors.length === 0, `no page errors (${errors.length}) ${errors[0] || ""}`);
await browser.close();
console.log(fail ? `\n${fail} FAILED, ${pass} passed` : `\nALL PASS (${pass})`);
process.exit(fail ? 1 : 0);
