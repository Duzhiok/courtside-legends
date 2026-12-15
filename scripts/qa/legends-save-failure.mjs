// B237: Legends Cup with a FAILING save, in a real browser. The cup's progress lives in the primary slot (cls_savegame_v1) and is saved by
// autosaveSafe() when a game ends. If that write fails the result screen must say so (#result-save-warning), and the notice must not
// stay on the next game's result once storage works again.
//   node scripts/qa/legends-save-failure.mjs [baseUrl]
import { chromium } from "playwright-core";

const BASE = process.argv[2] || "http://127.0.0.1:5192/";
const EXE = `${process.env.HOME}/Library/Caches/ms-playwright/chromium_headless_shell-1208/chrome-headless-shell-mac-arm64/chrome-headless-shell`;
const browser = await chromium.launch({ executablePath: EXE });
const page = await (await browser.newContext({ viewport: { width: 1280, height: 800 } })).newPage();
page.setDefaultTimeout(60000);
const errors = [];
let dialogs = 0;
page.on("pageerror", (e) => errors.push(String(e)));
page.on("dialog", (d) => { dialogs++; d.accept(); }); // native alert()/confirm(): an automatic save must not raise one
let fails = 0;
const check = (ok, msg) => { console.log(`${ok ? "PASS" : "FAIL"}  ${msg}`); if (!ok) fails++; };

await page.addInitScript(() => localStorage.setItem("cls_guide_first_run_v1", "seen"));
await page.goto(BASE, { waitUntil: "domcontentloaded" });
await page.waitForFunction(() => window.__rosterBootOk === true, null, { timeout: 60000 });
await page.evaluate(() => { const g = localStorage.getItem("cls_guide_first_run_v1"); localStorage.clear(); localStorage.setItem("cls_guide_first_run_v1", g); });
await page.reload({ waitUntil: "domcontentloaded" });
await page.waitForSelector("#screen-home.active");

// every write to the cup's slot (and its tmp/backup siblings) throws like a full disk
const failWrites = (on) => page.evaluate((on) => {
  if (!window.__realSetItem) window.__realSetItem = Storage.prototype.setItem;
  Storage.prototype.setItem = on
    ? function (k, v) { if (String(k).startsWith("cls_savegame")) throw new DOMException("quota", "QuotaExceededError"); return window.__realSetItem.call(this, k, v); }
    : window.__realSetItem;
}, on);
const warning = () => page.evaluate(() => {
  const el = document.querySelector("#result-save-warning");
  return { hidden: el.hidden, text: el.textContent.trim() };
});
const slotChars = () => page.evaluate(() => (localStorage.getItem("cls_savegame_v1") || "").length);
const quickSim = async () => {
  await page.waitForSelector("#screen-game.active", { timeout: 30000 });
  await page.click("#btn-coach-drawer");
  await page.click("#btn-quick-sim");
  await page.click("#app-confirm-accept");
  await page.waitForSelector("#screen-result.active", { timeout: 90000 });
};

await page.evaluate(() => document.querySelector('.mode-card[data-mode="tournament"]').click());
await page.waitForSelector("#legends-body .lc-card");
await page.click('[data-lc-team="2001-LAL"]');
await page.click('[data-lc-size="4"]');
await page.click("[data-lc-start]");
await page.waitForSelector("[data-lc-play]");
const healthySlot = await slotChars();
check(healthySlot > 1000, `the running cup is saved while storage works (${healthySlot.toLocaleString()} chars)`);

// game 1: storage dies once the game is on
await page.click("[data-lc-play]");
await page.waitForSelector("#screen-setup.active");
await page.click("#btn-setup-confirm");
await page.waitForSelector("#screen-game.active", { timeout: 30000 });
await failWrites(true);
await quickSim();
let w = await warning();
check(!w.hidden && /手动保存|Save by hand|not saved|未保存/i.test(w.text), `game 1, save failing: the result screen says the cup is NOT saved ("${w.text.slice(0, 60)}")`);
check(dialogs === 0, `an automatic save raised no native alert/confirm (${dialogs})`);
check((await slotChars()) === healthySlot, "the last good save is untouched by the failed write (still the pre-game one)");

// recover and play on: the notice must be gone on the next result
await failWrites(false);
await page.click("#btn-result-continue");
await page.waitForSelector("#legends-body .lc-card");
await page.click("[data-lc-play]");
await page.waitForSelector("#screen-setup.active");
await page.click("#btn-setup-confirm");
await quickSim();
w = await warning();
check(w.hidden, "game 2, storage back: no stale 'not saved' notice on the result screen");
check((await slotChars()) > 0, "the cup is saved again once storage works");
check(errors.length === 0, `no page errors (${errors.length})${errors.length ? ` ${errors[0]}` : ""}`);

await browser.close();
console.log(fails ? `\n${fails} FAILED` : "\nALL PASS");
process.exit(fails ? 1 : 0);
